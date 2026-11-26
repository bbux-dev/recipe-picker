import { describe, expect, it } from "vitest";
import { HOST, preflight } from "./preflight.ts";

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TOKEN = "token-that-must-never-be-printed";

type World = {
  tokenStatus?: string;
  zoneAccount?: string;
  domains?: { hostname: string; service: string }[];
  records?: { type: string; name: string; content: string }[];
  failing?: { path: string; status: number; code?: number };
};

/** A stand-in for the Cloudflare API that answers only the read-only calls the preflight makes. */
function cloudflare(world: World = {}) {
  const calls: { method: string; path: string }[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace("/client/v4", "");
    calls.push({ method: init?.method ?? "GET", path });
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    if (world.failing && path.includes(world.failing.path)) {
      return Response.json({ success: false, errors: world.failing.code ? [{ code: world.failing.code }] : [], secret: TOKEN }, { status: world.failing.status });
    }
    const result =
      path === "/user/tokens/verify" ? { status: world.tokenStatus ?? "active" }
      : path === "/zones" ? [{ id: "zone1", name: "bxtn.dev", account: { id: world.zoneAccount ?? ACCOUNT } }]
      : path.endsWith("/workers/domains") ? (world.domains ?? [])
      : path.endsWith("/dns_records") ? (world.records ?? [])
      : [];
    return Response.json({ success: true, result });
  }) as typeof fetch;
  return { fetcher, calls };
}

const run = (world: World, domain?: string) => {
  const api = cloudflare(world);
  return { api, result: preflight({ token: TOKEN, account: ACCOUNT, domain, fetcher: api.fetcher }) };
};
const awsRecord = { type: "CNAME", name: HOST, content: "d111.cloudfront.net" };

describe("Cloudflare preflight", () => {
  it("only ever reads", async () => {
    const { api, result } = run({ records: [awsRecord] });
    await result;
    expect(api.calls.length).toBeGreaterThan(4);
    expect(api.calls.every((call) => call.method === "GET")).toBe(true);
  });

  it("allows a preview while the hostname still points at the AWS site, and says it will not be touched", async () => {
    await expect(run({ records: [awsRecord] }).result).resolves.toMatch(/Preview mode: mealpicker\.bxtn\.dev will not be touched/);
  });

  it("stops a preview that would take the live hostname away from this app's Worker", async () => {
    const domains = [{ hostname: HOST, service: "mealpicker-cloudflare-prod-MealPickerScript-abc" }];
    await expect(run({ domains }).result).rejects.toThrow(/would take it offline/);
  });

  it("stops a cutover while the AWS record is still there, naming where it points", async () => {
    await expect(run({ records: [awsRecord] }, HOST).result).rejects.toThrow(/still points to d111\.cloudfront\.net.*Cutover/s);
  });

  it("allows a cutover once the hostname is free, and a redeploy once it is ours", async () => {
    await expect(run({ records: [{ type: "TXT", name: HOST, content: "note" }] }, HOST).result).resolves.toMatch(/is available/);
    const ours = { domains: [{ hostname: HOST, service: "mealpicker-cloudflare-prod-MealPickerScript-abc" }], records: [{ type: "AAAA", name: HOST, content: "100::" }] };
    await expect(run(ours, HOST).result).resolves.toMatch(/already ours/);
  });

  it("stops when the hostname belongs to some other Worker", async () => {
    const domains = [{ hostname: HOST, service: "trips-prod-TripsScript-xyz" }];
    await expect(run({ domains }, HOST).result).rejects.toThrow(/belongs to a different Worker/);
  });

  it("stops on a missing or inactive token, the wrong account, or a mistyped hostname", async () => {
    await expect(preflight({ token: undefined, account: ACCOUNT, domain: undefined })).rejects.toThrow(/Set CLOUDFLARE_API_TOKEN/);
    await expect(run({ tokenStatus: "disabled" }).result).rejects.toThrow(/not active/);
    await expect(run({ zoneAccount: "someone-else" }).result).rejects.toThrow(/must be active in the selected Cloudflare account/);
    await expect(run({}, "mealpicker.example.com").result).rejects.toThrow(/MEALPICKER_DOMAIN must be/);
  });

  it("explains a missing scope without printing the token, the account, or the provider's reply", async () => {
    const error = await run({ failing: { path: "/r2/buckets", status: 403, code: 10000 } }).result.then(() => null, (reason: Error) => reason);
    expect(error?.message).toMatch(/failed at \/accounts\/…\/r2\/buckets: HTTP 403, code 10000/);
    expect(error?.message).not.toContain(TOKEN);
    expect(error?.message).not.toContain(ACCOUNT);

    await expect(run({ failing: { path: "/r2/buckets", status: 403, code: 10042 } }).result).rejects.toThrow(/Enable R2/);
  });
});
