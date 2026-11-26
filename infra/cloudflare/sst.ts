// Runs an SST command for the Cloudflare app with the credentials from this folder's `.env`:
//
//   pnpm sst:cloudflare diff --stage prod
//   pnpm sst:cloudflare secret set HouseholdPassword --stage prod < password.txt
//
// Use this instead of `pnpm exec sst` here. SST lets variables already exported in the shell win
// over `.env`, so a shell that exports the DNS-only Cloudflare token used for the AWS site would
// otherwise be refused with "Authentication error (10000)". This puts `.env` first, as the
// preflight and deploy scripts do. Input and output pass straight through.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadLocalEnvironment } from "./preflight.ts";

const here = fileURLToPath(new URL("./", import.meta.url));

loadLocalEnvironment();
const result = spawnSync("pnpm", ["exec", "sst", ...process.argv.slice(2)], { cwd: here, stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
