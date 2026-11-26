// Shows what a deploy would do, without changing anything. Run by the operator:
//
//   pnpm deploy:check
//
// In order: read-only preflight of the Cloudflare account, a fresh build, packaging `.site/`,
// then `sst diff --stage prod`, which lists what would be created, changed, or deleted.
// Credentials come from `.env` in this directory, ahead of anything exported in the shell.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { packageSite } from "./package-site.ts";
import { loadLocalEnvironment, preflight } from "./preflight.ts";

const repository = fileURLToPath(new URL("../../", import.meta.url));
const here = fileURLToPath(new URL("./", import.meta.url));

function run(command: string, args: string[], cwd: string) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

try {
  loadLocalEnvironment();
  console.log(
    await preflight({
      token: process.env.CLOUDFLARE_API_TOKEN,
      account: process.env.CLOUDFLARE_DEFAULT_ACCOUNT_ID,
      domain: process.env.MEALPICKER_DOMAIN || undefined,
    }),
  );

  run("pnpm", ["--dir", "web", "build"], repository);
  const files = await packageSite(`${repository}web/dist`, `${here}.site`);
  console.log(`\nPackaged ${files.length} files into infra/cloudflare/.site`);

  run("pnpm", ["install", "--frozen-lockfile"], here);
  run("pnpm", ["exec", "sst", "diff", "--stage", "prod"], here);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
