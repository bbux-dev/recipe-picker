// Copies the built web app to `.site/`, the only directory uploaded as static assets, after
// checking that it holds a build and nothing that should stay off a public server.
import { cp, readdir, rm } from "node:fs/promises";
import { join, relative } from "node:path";

const REQUIRED = ["index.html", "sw.js", "manifest.webmanifest", "favicon.svg", "icon-192.png", "icon-512.png"];
/** Everything Vite and `web/public` legitimately produce. Anything else is refused. */
const ALLOWED = /^(index\.html|sw\.js|manifest\.webmanifest|favicon\.svg|icon-\d+\.png|assets\/[A-Za-z0-9][A-Za-z0-9._-]*\.(js|css|webp|png|jpe?g|svg|woff2?))$/;

const TEST_FILE = /\.(test|spec)\./;

async function listFiles(directory: string, root = directory): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(path, root)));
    else files.push(relative(root, path).split("\\").join("/"));
  }
  return files.sort();
}

/** Problems that must stop a deploy: a missing build file, or a file that is not part of a build. */
export function sitePackagingProblems(files: readonly string[]) {
  const problems = REQUIRED.filter((name) => !files.includes(name)).map((name) => `${name} is missing; run pnpm --dir web build`);
  if (!files.some((file) => /^assets\/.+\.js$/.test(file))) problems.push("no built script under assets/; run pnpm --dir web build");
  for (const file of files) {
    if (!ALLOWED.test(file) || TEST_FILE.test(file)) problems.push(`${file} is not a recognized build file and would be published`);
  }
  return problems;
}

/** Replace `site` with a checked copy of `dist`. Returns the files copied. */
export async function packageSite(dist: string, site: string) {
  const files = await listFiles(dist).catch(() => [] as string[]);
  const problems = sitePackagingProblems(files);
  if (problems.length > 0) throw new Error(`The site was not packaged:\n  ${problems.join("\n  ")}`);
  await rm(site, { recursive: true, force: true });
  await cp(dist, site, { recursive: true });
  return files;
}
