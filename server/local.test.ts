import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "../shared/types.ts";
import { createFileStorage } from "./file-storage.ts";
import { createLocalServer } from "./local.ts";

const AUTH = `Basic ${btoa("household:secret")}`;
const WRITE = { Authorization: AUTH, "X-Requested-With": "recipe-picker" };

function household(overrides: Partial<Store> = {}): Store {
  return {
    schemaVersion: 1,
    rev: 0,
    settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7 },
    recipes: [{ id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [] }],
    preparations: [],
    ...overrides,
  };
}

let directory: string;
let close: (() => Promise<void>) | undefined;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "recipe-picker-"));
});
afterEach(async () => {
  await close?.();
  close = undefined;
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

async function start() {
  const server = createLocalServer({
    dataDirectory: directory,
    user: "household",
    password: "secret",
    now: () => new Date("2026-11-25T02:30:00Z"),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  close = () => new Promise((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("file storage", () => {
  it("reports a missing store as absent and creates it only once", async () => {
    const { storage } = createFileStorage(directory);

    expect(await storage.get()).toBeNull();
    const results = await Promise.all([storage.put(household({ rev: 1 }), null), storage.put(household({ rev: 1 }), null)]);

    expect(results).toEqual([true, false]);
  });

  it("overwrites only the exact copy that was read", async () => {
    const { storage } = createFileStorage(directory);
    await storage.put(household({ rev: 1 }), null);
    const { version } = (await storage.get())!;

    expect(await storage.put(household({ rev: 2 }), version)).toBe(true);
    expect(await storage.put(household({ rev: 3 }), version)).toBe(false);
    expect(await storage.put(household({ rev: 3 }), null)).toBe(false);
    expect((await storage.get())!.document).toEqual(household({ rev: 2 }));
  });

  it("survives a restart and leaves no temporary files behind", async () => {
    await createFileStorage(directory).storage.put(household({ rev: 1 }), null);

    expect((await createFileStorage(directory).storage.get())!.document).toEqual(household({ rev: 1 }));
    expect(await readdir(directory)).toEqual(["store.json"]);
  });

  it("throws on unreadable data rather than reporting it absent", async () => {
    await writeFile(join(directory, "store.json"), "{ truncated");

    await expect(createFileStorage(directory).storage.get()).rejects.toThrow();
  });

  it("keeps the first snapshot of a revision", async () => {
    const { storage } = createFileStorage(directory);

    await storage.backup(household({ rev: 7 }));
    await storage.backup(household({ rev: 7, recipes: [] }));

    const saved = JSON.parse(await readFile(join(directory, "backups", "rev-00000007.json"), "utf8"));
    expect(saved).toEqual(household({ rev: 7 }));
  });

  it("never replaces an existing media object", async () => {
    const { media } = createFileStorage(directory);

    expect(await media.create("a.webp", new Uint8Array([1, 2, 3]))).toBe(true);
    expect(await media.create("a.webp", new Uint8Array([9]))).toBe(false);
    expect(await media.get("a.webp")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await media.get("b.webp")).toBeNull();
  });
});

describe("local server over HTTP", () => {
  it("creates, saves, and reloads a household from disk across a restart", async () => {
    let url = await start();
    expect((await fetch(`${url}/api/store`, { headers: { Authorization: AUTH } })).status).toBe(404);

    const created = await fetch(`${url}/api/store`, { method: "PUT", headers: WRITE, body: JSON.stringify(household()) });
    expect(await created.json()).toEqual({ rev: 1 });

    const cooked = household({
      rev: 1,
      preparations: [
        { id: "p1", recipeId: "tacos", recipeNameAtTime: "Tacos", preparedOn: "2026-11-24", recordedAt: "2026-11-25T02:30:00Z" },
      ],
    });
    const saved = await fetch(`${url}/api/store`, { method: "PUT", headers: WRITE, body: JSON.stringify(cooked) });
    expect(await saved.json()).toEqual({ rev: 2 });

    const stale = await fetch(`${url}/api/store`, { method: "PUT", headers: WRITE, body: JSON.stringify(cooked) });
    expect(stale.status).toBe(409);

    await close!();
    url = await start();
    const reloaded = await fetch(`${url}/api/store`, { headers: { Authorization: AUTH } });
    expect(await reloaded.json()).toEqual({ ...cooked, rev: 2 });
    expect(await readdir(join(directory, "backups"))).toEqual(["rev-00000001.json"]);
  });

  it("requires the login", async () => {
    const url = await start();

    const response = await fetch(`${url}/api/store`);

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Basic");
  });

  it("stores an uploaded image on disk and serves the same bytes", async () => {
    const url = await start();
    const image = new Uint8Array(40);
    image.set(new TextEncoder().encode("RIFF"), 0);
    image.set(new TextEncoder().encode("WEBP"), 8);

    const created = await fetch(`${url}/api/images`, {
      method: "POST",
      headers: { ...WRITE, "Content-Type": "image/webp" },
      body: image,
    });
    expect(created.status).toBe(201);
    const { path } = (await created.json()) as { path: string };

    const served = await fetch(`${url}${path}`, { headers: { Authorization: AUTH } });
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(image);
    expect(await readdir(join(directory, "media"))).toEqual([path.slice("/media/".length)]);
  });

  it("serves a seed file written by hand at revision 0", async () => {
    await writeFile(join(directory, "store.json"), JSON.stringify(household()));
    const url = await start();

    const saved = await fetch(`${url}/api/store`, { method: "PUT", headers: WRITE, body: JSON.stringify(household()) });

    expect(await saved.json()).toEqual({ rev: 1 });
  });
});
