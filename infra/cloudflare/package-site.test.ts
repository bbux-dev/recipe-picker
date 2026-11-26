import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bundleWorker } from "./local-worker.ts";
import { packageSite, sitePackagingProblems } from "./package-site.ts";

const BUILD = [
  "index.html",
  "sw.js",
  "manifest.webmanifest",
  "favicon.svg",
  "icon-192.png",
  "icon-512.png",
  "assets/index-AbC123_x.js",
  "assets/index-AbC123_x.css",
  "assets/tacos.webp",
];

let scratch = "";
beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), "recipe-picker-site-"));
});
afterEach(() => rm(scratch, { recursive: true, force: true }));

async function write(directory: string, files: readonly string[]) {
  for (const file of files) {
    await mkdir(join(directory, file, ".."), { recursive: true });
    await writeFile(join(directory, file), file);
  }
}

describe("site packaging", () => {
  it("accepts a normal build", () => {
    expect(sitePackagingProblems(BUILD)).toEqual([]);
  });

  it.each([
    ".env",
    "store.json",
    "data/store.json",
    "media/0123456789abcdef0123456789abcdef.webp",
    "assets/app.test.js",
    "assets/meals.json",
    "assets/index-AbC123_x.js.map",
    "components/app.tsx",
    "password.txt",
    "assets/.hidden.js",
  ].map((file) => [file]))("refuses to publish %s", (file) => {
    const problems = sitePackagingProblems([...BUILD, file]);
    expect(problems.join("\n")).toContain(file);
  });

  it("refuses a directory that is not a build", () => {
    expect(sitePackagingProblems([])).toEqual(expect.arrayContaining(["index.html is missing; run pnpm --dir web build"]));
    expect(sitePackagingProblems(BUILD.filter((file) => !file.endsWith(".js") || file === "sw.js")).join()).toContain("no built script");
  });

  it("replaces the site directory with exactly the build", async () => {
    const dist = join(scratch, "dist");
    const site = join(scratch, ".site");
    await write(dist, BUILD);
    await write(site, ["stale-from-last-time.js"]);

    expect(await packageSite(dist, site)).toEqual([...BUILD].sort());

    expect(await readdir(site)).not.toContain("stale-from-last-time.js");
    expect(await readFile(join(site, "assets/tacos.webp"), "utf8")).toBe("assets/tacos.webp");
  });

  it("leaves the previous site in place when the build is refused", async () => {
    const dist = join(scratch, "dist");
    const site = join(scratch, ".site");
    await write(dist, [...BUILD, ".env"]);
    await write(site, ["index.html"]);

    await expect(packageSite(dist, site)).rejects.toThrow(/\.env is not a recognized build file/);
    expect(await readdir(site)).toEqual(["index.html"]);
  });

  it("accepts the real build when there is one", async () => {
    const dist = new URL("../../web/dist/", import.meta.url);
    const files = await readdir(dist, { recursive: true, withFileTypes: true }).catch(() => []);
    const names = files.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(dist.pathname.length));
    if (names.length > 0) expect(sitePackagingProblems(names)).toEqual([]);
  });
});

describe("the Worker bundle", () => {
  it("contains the API and nothing that only belongs on a developer's machine", async () => {
    const bundle = await bundleWorker();

    expect(bundle).toContain("/api/store");
    // Node-only modules would fail in the Workers runtime; test and local-storage code has no business there.
    expect(bundle).not.toMatch(/from\s*["']node:/);
    expect(bundle).not.toMatch(/createMemoryStorage|createFileStorage|vitest|changeme/);
  }, 60_000);
});
