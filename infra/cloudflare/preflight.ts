// Read-only check before deploying to Cloudflare: the token works, it is the intended
// account and zone, Workers and R2 are reachable, and the hostname is in the state the
// chosen mode expects. Changes nothing.
//
//   node --experimental-strip-types infra/cloudflare/preflight.ts   (reads infra/cloudflare/.env)
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

export const ZONE = "bxtn.dev";
export const HOST = "mealpicker.bxtn.dev";
/** Workers created by this SST app and stage start with this. */
export const OUR_WORKERS = "mealpicker-cloudflare-prod-";

export type PreflightOptions = {
  token: string | undefined;
  account: string | undefined;
  /** `mealpicker.bxtn.dev` to claim the hostname; unset for the workers.dev preview. */
  domain: string | undefined;
  fetcher?: typeof fetch;
};

type Zone = { id: string; name: string; account: { id: string } };
type WorkerDomain = { hostname: string; service: string };
type DnsRecord = { type: string; name: string; content: string };

export function loadLocalEnvironment(path = fileURLToPath(new URL("./.env", import.meta.url))) {
  if (!existsSync(path)) return;
  const local = parseEnv(readFileSync(path, "utf8"));
  for (const name of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_DEFAULT_ACCOUNT_ID", "HOUSEHOLD_USER", "MEALPICKER_DOMAIN"]) {
    if (local[name]) process.env[name] = local[name];
  }
}

/** Resolves a one-line summary, or throws an `Error` whose message says what to fix. */
export async function preflight({ token, account, domain, fetcher = fetch }: PreflightOptions) {
  if (!token || !account) throw new Error("Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_DEFAULT_ACCOUNT_ID. See infra/cloudflare/.env.example.");
  if (domain !== undefined && domain !== HOST) throw new Error(`MEALPICKER_DOMAIN must be ${HOST} or unset.`);

  async function request<T>(path: string): Promise<T> {
    const response = await fetcher(`https://api.cloudflare.com/client/v4${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await response.json().catch(() => ({}))) as { success?: boolean; result?: T; errors?: { code: number }[] };
    if (!response.ok || !data.success) {
      const codes = (data.errors ?? []).map((error) => error.code);
      if (codes.includes(10042)) throw new Error("Enable R2 in the selected Cloudflare account, then retry.");
      // Never print the token, request headers, or the provider's response body.
      const where = path.split("?")[0].replace(/[0-9a-f]{32}/g, "…");
      throw new Error(`Cloudflare preflight failed at ${where}: HTTP ${response.status}${codes.length ? `, code ${codes.join(", ")}` : ""}. Check the token scopes in infra/cloudflare/.env.example.`);
    }
    return data.result as T;
  }

  const verification = await request<{ status: string }>("/user/tokens/verify");
  if (verification.status !== "active") throw new Error("The Cloudflare token is not active.");

  const zones = await request<Zone[]>(`/zones?name=${ZONE}&status=active`);
  const zone = zones.find((item) => item.name === ZONE && item.account.id === account);
  if (!zone) throw new Error(`${ZONE} must be active in the selected Cloudflare account.`);

  await request(`/accounts/${account}/workers/scripts`);
  await request(`/accounts/${account}/r2/buckets`);
  const domains = await request<WorkerDomain[]>(`/accounts/${account}/workers/domains`);
  const records = await request<DnsRecord[]>(`/zones/${zone.id}/dns_records?name=${HOST}`);

  const claimed = domains.find((item) => item.hostname === HOST);
  const ours = claimed?.service.startsWith(OUR_WORKERS) ?? false;
  const destination = records.find((record) => ["A", "AAAA", "CNAME"].includes(record.type));
  const base = "Cloudflare preflight passed: active token, intended zone and account, Workers and R2 reachable";

  if (domain === undefined) {
    // A preview must leave the live hostname exactly as it is.
    if (ours) throw new Error(`${HOST} already belongs to this app's Worker. Deploying without MEALPICKER_DOMAIN would take it offline. Set MEALPICKER_DOMAIN=${HOST}.`);
    return `${base}. Preview mode: ${HOST} will not be touched.`;
  }
  if (claimed && !ours) throw new Error(`${HOST} belongs to a different Worker (${claimed.service}). Deployment stopped without changing it.`);
  if (!claimed && destination) {
    throw new Error(
      `${HOST} still points to ${destination.content} (${destination.type}), which is the AWS site. Deployment stopped without changing it. Follow "Cutover" in infra/cloudflare/README.md to release the record first.`,
    );
  }
  return `${base}, and ${HOST} is ${ours ? "already ours" : "available"}.`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadLocalEnvironment();
  preflight({
    token: process.env.CLOUDFLARE_API_TOKEN,
    account: process.env.CLOUDFLARE_DEFAULT_ACCOUNT_ID,
    domain: process.env.MEALPICKER_DOMAIN || undefined,
  }).then(console.log, (error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
