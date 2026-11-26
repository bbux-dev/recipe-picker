// The operator tools, run over real HTTP against the real Worker in the local Workers runtime
// (for verify) and the local API server on a temporary directory (for the data commands).
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startLocalWorker } from "../infra/cloudflare/local-worker.ts";
import { createLocalServer } from "../server/local.ts";
import type { Store } from "../shared/types.ts";
import { exportHousehold, importHousehold, OperatorError, restoreHousehold, verifyDeployment, type Target } from "./hosted.ts";

const LOGIN = { user: "cooks", password: "s3cret sauce" };

const household = (overrides: Partial<Store> = {}): Store => ({
  schemaVersion: 2,
  rev: 0,
  settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners: {} },
  recipes: [
    { id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [] },
    { id: "pasta", name: "Pasta", cuisine: "Italian", difficulty: "easy", dislikedBy: [] },
  ],
  places: [],
  weeks: [],
  ...overrides,
});

function webp(fill = 0) {
  const bytes = new Uint8Array(64).fill(fill);
  bytes.set(new TextEncoder().encode("RIFF"), 0);
  bytes.set(new TextEncoder().encode("WEBP"), 8);
  return bytes;
}

let scratch = "";
let server: http.Server;
let target: Target;

async function listen(created: http.Server) {
  await new Promise<void>((done) => created.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(created.address() as AddressInfo).port}`;
}

async function upload(to: Target, bytes: Uint8Array) {
  const response = await fetch(`${to.origin}/api/images`, {
    method: "POST",
    body: bytes as Uint8Array<ArrayBuffer>,
    headers: {
      Authorization: `Basic ${btoa(`${to.user}:${to.password}`)}`,
      "Content-Type": "image/webp",
      "X-Requested-With": "recipe-picker",
    },
  });
  return ((await response.json()) as { path: string }).path;
}

const read = async (to: Target) =>
  (await (await fetch(`${to.origin}/api/store`, { headers: { Authorization: `Basic ${btoa(`${to.user}:${to.password}`)}` } })).json()) as Store;

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), "recipe-picker-hosted-"));
  server = createLocalServer({ dataDirectory: join(scratch, "data"), ...LOGIN });
  target = { origin: await listen(server), ...LOGIN };
});
afterEach(async () => {
  await new Promise((done) => server.close(done));
  await rm(scratch, { recursive: true, force: true });
});

describe("import", () => {
  it("creates the household in an empty deployment and reports what is stored", async () => {
    expect(await importHousehold(target, household({ rev: 12 }))).toEqual({ rev: 1, recipes: 2, weeks: 0 });
    expect(await read(target)).toEqual(household({ rev: 1 }));
  });

  it("never replaces a household that already exists", async () => {
    await importHousehold(target, household());

    await expect(importHousehold(target, household({ recipes: [] }))).rejects.toThrow(/already exists.*revision 1, 2 recipes/s);
    expect((await read(target)).recipes).toHaveLength(2);
  });

  it("refuses a file that is not a valid household, and a wrong login, before writing", async () => {
    await expect(importHousehold(target, { ...household(), recipes: [{ id: "x" }] })).rejects.toThrow(OperatorError);
    await expect(importHousehold({ ...target, password: "wrong" }, household())).rejects.toThrow(/login was refused/);
    expect((await fetch(`${target.origin}/api/store`, { headers: { Authorization: `Basic ${btoa("cooks:s3cret sauce")}` } })).status).toBe(404);
  });
});

describe("export", () => {
  it("saves the household and the uploaded photos its recipes use", async () => {
    await importHousehold(target, household());
    const photo = await upload(target, webp(7));
    await upload(target, webp(9)); // uploaded but not used by any recipe
    const current = await read(target);
    await restoreHousehold(target, { ...current, recipes: [{ ...current.recipes[0], image: photo }, { ...current.recipes[1], image: "/assets/pasta.webp" }] });
    const out = join(scratch, "export");

    const result = await exportHousehold(target, out);

    expect(result).toEqual({ rev: 2, recipes: 2, weeks: 0, photos: 1, missing: [] });
    expect(JSON.parse(await readFile(join(out, "store.json"), "utf8"))).toEqual(await read(target));
    expect(await readdir(join(out, "media"))).toEqual([photo.slice("/media/".length)]);
    expect(new Uint8Array(await readFile(join(out, photo.slice(1))))).toEqual(webp(7));
  });

  it("refuses to write over an earlier export, and says when there is nothing to export", async () => {
    const out = join(scratch, "export");
    await expect(exportHousehold(target, out)).rejects.toThrow(/no household to export/);

    await importHousehold(target, household());
    await mkdir(out, { recursive: true });
    await writeFile(join(out, "store.json"), "earlier");
    await expect(exportHousehold(target, out)).rejects.toThrow(/already exists/);
    expect(await readFile(join(out, "store.json"), "utf8")).toBe("earlier");
  });

  it("can be imported into another empty deployment", async () => {
    await importHousehold(target, household());
    const out = join(scratch, "export");
    await exportHousehold(target, out);
    const other = createLocalServer({ dataDirectory: join(scratch, "other"), ...LOGIN });
    const otherTarget = { origin: await listen(other), ...LOGIN };

    await importHousehold(otherTarget, JSON.parse(await readFile(join(out, "store.json"), "utf8")));

    expect((await read(otherTarget)).recipes).toEqual((await read(target)).recipes);
    await new Promise((done) => other.close(done));
  });
});

describe("restore", () => {
  it("replaces the household as the next revision and keeps the replaced one as a backup", async () => {
    await importHousehold(target, household());
    const original = await read(target);
    await restoreHousehold(target, { ...original, recipes: [original.recipes[0]] });

    const result = await restoreHousehold(target, original);

    expect(result).toMatchObject({ replacedRev: 2, rev: 3, recipes: 2 });
    expect(await read(target)).toEqual({ ...original, rev: 3 });
    const backup = JSON.parse(await readFile(join(scratch, "data/backups/rev-00000002.json"), "utf8")) as Store;
    expect(backup.recipes).toHaveLength(1);
  });

  it("refuses when there is nothing to restore over, or the file is invalid", async () => {
    await expect(restoreHousehold(target, household())).rejects.toThrow(/Use import/);
    await importHousehold(target, household());
    await expect(restoreHousehold(target, { nonsense: true })).rejects.toThrow(/not a valid household/);
    expect((await read(target)).rev).toBe(1);
  });

  it("stops before replacing anything when the file refers to photos the server does not have", async () => {
    await importHousehold(target, household());
    const current = await read(target);
    const lost = "/media/0123456789abcdef0123456789abcdef.webp";
    const document = { ...current, recipes: [{ ...current.recipes[0], image: lost }, current.recipes[1]] };

    await expect(restoreHousehold(target, document)).rejects.toThrow(new RegExp(`not on the server.*${lost}`, "s"));
    expect(await read(target)).toEqual(current);

    expect((await restoreHousehold(target, document, { allowMissingPhotos: true })).missing).toEqual([lost]);
    expect((await read(target)).recipes[0].image).toBe(lost);
  });
});

describe("verify", () => {
  let dist = "";
  let hosted: Awaited<ReturnType<typeof startLocalWorker>>;
  let workerScratch = "";

  beforeAll(async () => {
    workerScratch = await mkdtemp(join(tmpdir(), "recipe-picker-verify-"));
    dist = join(workerScratch, "dist");
    await mkdir(join(dist, "assets"), { recursive: true });
    await writeFile(join(dist, "index.html"), '<!doctype html><script type="module" src="/assets/index-AbC123_x.js"></script><link rel="stylesheet" href="/assets/index-AbC123_x.css">');
    for (const [name, text] of Object.entries({
      "sw.js": "// worker",
      "manifest.webmanifest": "{}",
      "favicon.svg": "<svg/>",
      "icon-192.png": "png192",
      "icon-512.png": "png512",
      "assets/index-AbC123_x.js": "console.log(1)",
      "assets/index-AbC123_x.css": "body{}",
      "assets/tacos.webp": "photo",
    })) {
      await writeFile(join(dist, name), text);
    }
    hosted = await startLocalWorker({ distDirectory: dist, ...LOGIN });
  }, 60_000);
  afterAll(async () => {
    await hosted?.stop();
    await rm(workerScratch, { recursive: true, force: true });
  });

  const failures = (checks: { ok: boolean; label: string }[]) => checks.filter((check) => !check.ok).map((check) => check.label);

  it("passes against the real Worker, with and without a login", async () => {
    const anonymous = await verifyDeployment({ origin: hosted.origin }, dist);
    expect(failures(anonymous)).toEqual([]);
    expect(anonymous.at(-1)?.label).toMatch(/^SKIPPED signed-in checks/);

    const signedIn = await verifyDeployment({ origin: hosted.origin, ...LOGIN }, dist);
    expect(failures(signedIn)).toEqual([]);
    expect(signedIn.map((check) => check.label)).toContain("no household yet (import one)");
  });

  it("checks the household and every recipe photo once there is one", async () => {
    const workerTarget = { origin: hosted.origin, ...LOGIN };
    const photo = await upload(workerTarget, webp(3));
    await importHousehold(workerTarget, household({
      recipes: [
        { id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [], image: "/assets/tacos.webp" },
        { id: "pasta", name: "Pasta", cuisine: "Italian", difficulty: "easy", dislikedBy: [], image: photo },
      ],
    }));

    const checks = await verifyDeployment(workerTarget, dist);
    expect(failures(checks)).toEqual([]);
    expect(checks.map((check) => check.label)).toContain("household loads: revision 1, 2 recipes, 0 planned weeks");
    expect(checks.map((check) => check.label)).toContain("all 2 recipe photos are served");

    const current = await read(workerTarget);
    await restoreHousehold(workerTarget, { ...current, recipes: [{ ...current.recipes[0], image: "/assets/gone.webp" }, current.recipes[1]] });
    expect(failures(await verifyDeployment(workerTarget, dist))).toEqual(["all 2 recipe photos are served (missing: /assets/gone.webp)"]);
  });

  it("fails when the served files are not the build it was given", async () => {
    const other = join(workerScratch, "other-dist");
    await mkdir(join(other, "assets"), { recursive: true });
    for (const name of await readdir(dist)) {
      if (name !== "assets") await writeFile(join(other, name), await readFile(join(dist, name)));
    }
    await writeFile(join(other, "sw.js"), "// a different worker");
    for (const name of await readdir(join(dist, "assets"))) await writeFile(join(other, "assets", name), await readFile(join(dist, "assets", name)));

    expect(failures(await verifyDeployment({ origin: hosted.origin }, other))).toEqual(["/sw.js matches the build"]);
  });

  it("fails loudly against a site that serves everything to anyone", async () => {
    const open = http.createServer((_request, response) => response.writeHead(200, { "Content-Type": "text/html" }).end("<html>"));
    const origin = await listen(open);

    const failed = failures(await verifyDeployment({ origin }));

    expect(failed).toEqual(expect.arrayContaining([
      "/ asks for the login (200)",
      "/api/store asks for the login (200)",
      "saving without a login is refused (200)",
      "Content-Security-Policy header is set",
    ]));
    await new Promise((done) => open.close(done));
  });
});
