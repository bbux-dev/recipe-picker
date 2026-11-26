// Deploys Recipe Picker to Cloudflare. Run by the operator, never as part of local checks:
//
//   pnpm deploy:cloudflare
//
// In order: read-only preflight, the repository's checks, a fresh build, packaging `.site/`,
// `sst deploy --stage prod`, then verification of the result when its address is known.
// It never seeds or changes household data. See README.md in this directory.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { packageSite } from "./package-site.ts";
import { HOST, loadLocalEnvironment, preflight } from "./preflight.ts";

const repository = fileURLToPath(new URL("../../", import.meta.url));
const here = fileURLToPath(new URL("./", import.meta.url));

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { cwd, stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

try {
  loadLocalEnvironment();
  const domain = process.env.MEALPICKER_DOMAIN || undefined;
  console.log(
    await preflight({ token: process.env.CLOUDFLARE_API_TOKEN, account: process.env.CLOUDFLARE_DEFAULT_ACCOUNT_ID, domain }),
  );

  run("pnpm", ["install", "--frozen-lockfile"], repository);
  run("pnpm", ["--dir", "web", "install", "--frozen-lockfile"], repository);
  run("pnpm", ["check:shared"], repository);
  run("pnpm", ["--dir", "web", "lint"], repository);
  run("pnpm", ["--dir", "web", "test"], repository);
  run("pnpm", ["--dir", "web", "build"], repository);

  const files = await packageSite(`${repository}web/dist`, `${here}.site`);
  console.log(`\nPackaged ${files.length} files into infra/cloudflare/.site`);

  run("pnpm", ["install", "--frozen-lockfile"], here);
  run("pnpm", ["exec", "sst", "deploy", "--stage", "prod"], here);

  if (domain) {
    // Without a login this checks the login wall, public files, and headers. Set
    // HOUSEHOLD_USER and HOUSEHOLD_PASSWORD in the shell to check the data as well.
    run("pnpm", ["hosted", "verify", `${repository}web/dist`], repository, { ...process.env, MEALPICKER_ORIGIN: `https://${HOST}` });
  } else {
    console.log(
      "\nDeployed in preview mode. Verify it with the workers.dev address printed above:\n" +
        "  MEALPICKER_ORIGIN=https://<printed address> HOUSEHOLD_USER=… HOUSEHOLD_PASSWORD=… pnpm hosted verify",
    );
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
