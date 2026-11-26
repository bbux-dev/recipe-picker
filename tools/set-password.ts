// Sets the household password on the Cloudflare app. Run by the operator:
//
//   pnpm deploy:password <path to a file holding the password>
//
// It always targets the SST app in infra/cloudflare (never the one at the repository root) and
// takes credentials from infra/cloudflare/.env, ahead of anything exported in the shell.
// The password goes to SST on standard input, so it never appears in a command line or in output.
// Run `pnpm deploy:prod` afterwards for the Worker to pick it up.
import { spawnSync } from "node:child_process";
import { closeSync, openSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadLocalEnvironment } from "../infra/cloudflare/preflight.ts";

const app = fileURLToPath(new URL("../infra/cloudflare/", import.meta.url));
const [file] = process.argv.slice(2);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!file) fail("Usage: pnpm deploy:password <path to a file holding the password>");
const size = statSync(file, { throwIfNoEntry: false })?.size;
if (size === undefined) fail(`No file at ${file}`);
if (size === 0) fail(`${file} is empty`);

loadLocalEnvironment();
if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_DEFAULT_ACCOUNT_ID) {
  fail("Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_DEFAULT_ACCOUNT_ID in infra/cloudflare/.env first.");
}

function run(args: string[], stdin: "inherit" | number) {
  const result = spawnSync("pnpm", args, { cwd: app, stdio: [stdin, "inherit", "inherit"] });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(["install", "--frozen-lockfile"], "inherit");
const password = openSync(file, "r");
try {
  run(["exec", "sst", "secret", "set", "HouseholdPassword", "--stage", "prod"], password);
} finally {
  closeSync(password);
}
console.log("\nNow run `pnpm deploy:prod` so the Worker uses it.");
