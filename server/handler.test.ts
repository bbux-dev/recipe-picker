import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Store, Week } from "../shared/types.ts";
import { createHandler, MAX_IMAGE_BYTES, MAX_STORE_BYTES } from "./handler.ts";
import { createMemoryMedia, createMemoryStorage } from "./memory-storage.ts";

const ORIGIN = "https://meals.example";
const AUTH = `Basic ${btoa("household:correct horse")}`;

function household(overrides: Partial<Store> = {}): Store {
  return {
    schemaVersion: 2,
    rev: 4,
    settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners: { fri: { kind: "out" } } },
    recipes: [{ id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [] }],
    places: [],
    weeks: [],
    ...overrides,
  };
}

/** One saved week with tacos on Monday; `place` tells one device's edit from another's. */
function planned(place?: string): Week[] {
  return [{ weekOf: "2026-11-23", days: { mon: { kind: "recipe", recipeId: "tacos" }, fri: { kind: "out", ...(place ? { place } : {}) } } }];
}

function webp(size = 64) {
  const bytes = new Uint8Array(size);
  bytes.set(new TextEncoder().encode("RIFF"), 0);
  bytes.set(new TextEncoder().encode("WEBP"), 8);
  return bytes;
}

type Body = { code?: string; details?: string[]; store?: Store; path: string };

async function body(response: Response | Promise<Response>) {
  return (await (await response).json()) as Body;
}

function setup(initial: Store | null = household()) {
  const storage = createMemoryStorage(initial);
  const media = createMemoryMedia();
  let nextMediaId = 0;
  const options = {
    storage,
    media,
    user: "household",
    password: "correct horse",
    mediaId: () => String((nextMediaId += 1)).padStart(32, "0"),
  };
  return { storage, media, handle: createHandler(options), options };
}

function request(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const { headers, ...rest } = init;
  return new Request(`${ORIGIN}${path}`, { ...rest, headers: { Authorization: AUTH, ...headers } });
}

function put(store: unknown, headers: Record<string, string> = {}) {
  return request("/api/store", {
    method: "PUT",
    body: typeof store === "string" ? store : JSON.stringify(store),
    headers: { "Content-Type": "application/json", "X-Requested-With": "recipe-picker", Origin: ORIGIN, ...headers },
  });
}

function upload(body: Uint8Array, headers: Record<string, string> = {}) {
  return request("/api/images", {
    method: "POST",
    body: body as Uint8Array<ArrayBuffer>,
    headers: { "Content-Type": "image/webp", "X-Requested-With": "recipe-picker", Origin: ORIGIN, ...headers },
  });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("authentication", () => {
  it.each([
    ["no credentials", {}],
    ["a wrong password", { Authorization: `Basic ${btoa("household:wrong")}` }],
    ["a wrong user", { Authorization: `Basic ${btoa("someone:correct horse")}` }],
    ["malformed credentials", { Authorization: "Basic %%%" }],
    ["another scheme", { Authorization: "Bearer correct horse" }],
  ])("rejects %s on every route without caching the failure", async (_label, headers) => {
    const { handle, storage } = setup();

    for (const [path, method] of [
      ["/api/store", "GET"],
      ["/api/store", "PUT"],
      ["/api/images", "POST"],
      ["/media/00000000000000000000000000000001.webp", "GET"],
      ["/", "GET"],
    ]) {
      const response = await handle(new Request(`${ORIGIN}${path}`, { method, headers }));
      expect(response.status, `${method} ${path}`).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toContain("Basic");
      expect(response.headers.get("Cache-Control")).toContain("no-store");
    }
    expect(storage.current()).toEqual(household());
  });
});

describe("GET /api/store", () => {
  it("returns the household document without caching", async () => {
    const { handle } = setup();

    const response = await handle(request("/api/store"));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.json()).toEqual(household());
  });

  it("reports a household that was never created instead of inventing an empty one", async () => {
    const { handle, storage } = setup(null);

    const response = await handle(request("/api/store"));

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "uninitialized" });
    expect(storage.current()).toBeNull();
  });

  it("refuses to serve or overwrite stored data it cannot understand", async () => {
    const { handle, storage } = setup();
    const damaged = { ...household(), recipes: "oops" };
    storage.replace(damaged);

    const read = await handle(request("/api/store"));
    const write = await handle(put(household()));

    expect(read.status).toBe(500);
    expect(await read.json()).toMatchObject({ code: "storage-invalid" });
    expect(write.status).toBe(500);
    expect(storage.current()).toEqual(damaged);
  });

  it("serves a household saved by the earlier schema as the current one, and stores it that way on the next save", async () => {
    const versionOne = {
      schemaVersion: 1,
      rev: 4,
      settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7 },
      recipes: household().recipes,
      preparations: [{ id: "p1", recipeId: "tacos", recipeNameAtTime: "Tacos", preparedOn: "2026-11-24", recordedAt: "2026-11-25T02:30:00Z" }],
    };
    const { handle, storage } = setup(versionOne as unknown as Store);
    const upgraded = household({ weeks: [{ weekOf: "2026-11-23", days: { tue: { kind: "recipe", recipeId: "tacos" } } }] });

    const read = await handle(request("/api/store"));
    expect(await read.json()).toEqual(upgraded);
    // Reading alone rewrites nothing.
    expect(storage.current()).toEqual(versionOne);

    expect((await handle(put({ ...upgraded, places: ["Andy's Sushi"] }))).status).toBe(200);
    expect(storage.current()).toEqual({ ...upgraded, places: ["Andy's Sushi"], rev: 5 });
  });
});

describe("PUT /api/store", () => {
  it("saves at the current revision, advances it, and archives the replaced revision", async () => {
    const { handle, storage } = setup();
    const next = household({ weeks: planned() });

    const response = await handle(put(next));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ rev: 5 });
    expect(storage.current()).toEqual({ ...next, rev: 5 });
    expect(storage.backups.get(4)).toEqual(household());
  });

  it("rejects a stale revision with the latest document and changes nothing", async () => {
    const { handle, storage } = setup();
    await handle(put(household({ weeks: planned("first-tab") })));

    const response = await handle(put(household({ weeks: planned("stale-tab") })));

    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body).toMatchObject({ code: "stale", store: { rev: 5, weeks: planned("first-tab") } });
    expect(storage.current()?.weeks).toEqual(planned("first-tab"));
  });

  it("lets only one of two servers overwrite the same revision", async () => {
    // Two handlers stand in for two Worker instances: nothing in memory is shared but the storage.
    const { storage, options } = setup();
    const [first, second] = [createHandler(options), createHandler(options)];
    storage.alignNextReads(2);

    const responses = await Promise.all([
      first(put(household({ weeks: planned("a") }))),
      second(put(household({ weeks: planned("b") }))),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const winner = responses[0].status === 200 ? "a" : "b";
    const loser = await body(responses.find((response) => response.status === 409)!);
    expect(storage.current()).toMatchObject({ rev: 5, weeks: planned(winner) });
    expect(loser.store).toEqual(storage.current());
  });

  it("creates the household only from a first import at revision 0", async () => {
    const { handle, storage } = setup(null);

    const response = await handle(put(household({ rev: 0 })));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ rev: 1 });
    expect(storage.current()).toEqual(household({ rev: 1 }));
    expect(storage.backups.size).toBe(0);
  });

  it("treats a later revision arriving at an empty store as missing data, not a fresh start", async () => {
    const { handle, storage } = setup(null);

    const response = await handle(put(household({ rev: 4 })));

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "uninitialized" });
    expect(storage.current()).toBeNull();
  });

  it("lets only one of two racing first imports create the household", async () => {
    const { storage, options } = setup(null);
    const [first, second] = [createHandler(options), createHandler(options)];
    storage.alignNextReads(2);
    const fromA = household({ rev: 0, recipes: [{ ...household().recipes[0], name: "From A" }] });
    const fromB = household({ rev: 0, recipes: [{ ...household().recipes[0], name: "From B" }] });

    const responses = await Promise.all([first(put(fromA)), second(put(fromB))]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const winner = responses[0].status === 200 ? "From A" : "From B";
    expect(storage.current()).toMatchObject({ rev: 1, recipes: [{ name: winner }] });
    const loser = await body(responses.find((response) => response.status === 409)!);
    expect(loser.store).toEqual(storage.current());
  });

  it("saves nothing when the backup fails, and the same save succeeds on retry", async () => {
    const { handle, storage } = setup();
    const next = household({ weeks: planned() });
    storage.failNextBackup();

    const failed = await handle(put(next));
    expect(failed.status).toBe(503);
    expect(await failed.json()).toMatchObject({ code: "backup-failed" });
    expect(storage.current()).toEqual(household());

    const retried = await handle(put(next));
    expect(retried.status).toBe(200);
    expect(storage.current()).toEqual({ ...next, rev: 5 });
  });

  it("tolerates archiving one revision twice", async () => {
    const { handle, storage, options } = setup();
    await storage.backup(household());

    expect((await createHandler(options)(put(household({ weeks: planned() })))).status).toBe(200);
    expect((await handle(put(household({ rev: 5, weeks: planned("second") })))).status).toBe(200);
    expect([...storage.backups.keys()]).toEqual([4, 5]);
  });

  it("explains invalid documents field by field and saves nothing", async () => {
    const { handle, storage } = setup();
    const invalid = household({
      recipes: [{ ...household().recipes[0], name: "" }],
      weeks: [{ weekOf: "2026-11-23", days: { mon: { kind: "recipe", recipeId: "pasta" } } }],
    });

    const response = await handle(put(invalid));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "invalid",
      details: ["recipes[0].name: is required.", "weeks[0].days.mon.recipeId: must refer to a recipe in the catalog."],
    });
    expect(storage.current()).toEqual(household());
  });

  it("saves a plan for a week that has not happened yet", async () => {
    const { handle, storage } = setup();
    const future = household({ weeks: [{ weekOf: "2031-03-03", days: { sun: { kind: "recipe", recipeId: "tacos" } } }] });

    expect((await handle(put(future))).status).toBe(200);
    expect(storage.current()).toEqual({ ...future, rev: 5 });
  });

  it("rejects other schema versions, malformed JSON, and oversized bodies", async () => {
    const { handle, storage } = setup();

    const version = await handle(put({ ...household(), schemaVersion: 3 }));
    expect(version.status).toBe(400);
    expect(await version.json()).toMatchObject({ code: "incompatible-version" });

    const malformed = await handle(put("{not json"));
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ code: "invalid" });

    const oversized = await handle(put(household({ recipes: [{ ...household().recipes[0], notes: "x".repeat(MAX_STORE_BYTES) }] })));
    expect(oversized.status).toBe(413);
    expect(storage.current()).toEqual(household());
  });

  it.each([
    ["without the app header", { "X-Requested-With": "" }],
    ["from another origin", { Origin: "https://evil.example" }],
  ])("refuses a write %s", async (_label, headers) => {
    const { handle, storage } = setup();

    const response = await handle(put(household({ weeks: planned() }), headers));

    expect(response.status).toBe(403);
    expect(storage.current()).toEqual(household());
  });
});

describe("images", () => {
  it("stores a WebP under an immutable media path and serves it back", async () => {
    const { handle, media } = setup();
    const image = webp(200);

    const created = await handle(upload(image));

    expect(created.status).toBe(201);
    const { path } = await body(created);
    expect(path).toBe("/media/00000000000000000000000000000001.webp");
    expect(media.objects.size).toBe(1);

    const served = await handle(request(path));
    expect(served.status).toBe(200);
    expect(served.headers.get("Content-Type")).toBe("image/webp");
    expect(served.headers.get("Cache-Control")).toContain("immutable");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(image);
  });

  it("gives every upload a new name, so existing references never change content", async () => {
    const { handle } = setup();

    const first = await body(handle(upload(webp())));
    const second = await body(handle(upload(webp())));

    expect(first.path).not.toBe(second.path);
  });

  it("generates unpredictable 128-bit names by default", async () => {
    const { storage, media } = setup();
    const handle = createHandler({ storage, media, user: "household", password: "correct horse" });

    const { path } = await body(handle(upload(webp())));

    expect(path).toMatch(/^\/media\/[a-f0-9]{32}\.webp$/);
  });

  it("rejects uploads that are not WebP, whatever they claim to be", async () => {
    const { handle, media } = setup();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);

    expect((await handle(upload(png))).status).toBe(415);
    expect((await handle(upload(webp(), { "Content-Type": "image/png" }))).status).toBe(415);
    expect((await handle(upload(new Uint8Array(0)))).status).toBe(415);
    expect(media.objects.size).toBe(0);
  });

  it("rejects oversized and cross-site uploads", async () => {
    const { handle, media } = setup();

    expect((await handle(upload(webp(MAX_IMAGE_BYTES + 1)))).status).toBe(413);
    expect((await handle(upload(webp(), { Origin: "https://evil.example" }))).status).toBe(403);
    expect((await handle(upload(webp(), { "X-Requested-With": "" }))).status).toBe(403);
    expect(media.objects.size).toBe(0);
  });

  it.each(["/media/missing.webp", "/media/..%2Fstore.json", "/media/00000000000000000000000000000009.webp"])(
    "answers 404 for %s",
    async (path) => {
      const { handle } = setup();
      expect((await handle(request(path))).status).toBe(404);
    },
  );
});

describe("routing", () => {
  it("answers unknown API paths with a JSON error rather than the app shell", async () => {
    const fallback = vi.fn(async () => new Response("<html>"));
    const { options } = setup();
    const handle = createHandler({ ...options, fallback });

    const response = await handle(request("/api/unknown"));

    expect(response.status).toBe(404);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(fallback).not.toHaveBeenCalled();
  });

  it("rejects unsupported methods", async () => {
    const { handle } = setup();

    expect((await handle(request("/api/store", { method: "DELETE" }))).status).toBe(405);
    expect((await handle(request("/api/images"))).status).toBe(405);
    expect((await handle(request("/media/00000000000000000000000000000001.webp", { method: "DELETE" }))).status).toBe(405);
  });

  it("hands other authenticated requests to the fallback", async () => {
    const { options } = setup();
    const handle = createHandler({ ...options, fallback: async () => new Response("<html>") });

    expect(await (await handle(request("/history"))).text()).toBe("<html>");
    expect((await createHandler(options)(request("/history"))).status).toBe(404);
  });

  it("serves only the named public files without a login, and only for reading", async () => {
    const { options } = setup();
    const fallback = vi.fn(async (asked: Request) => new Response(`file ${new URL(asked.url).pathname}`));
    // A careless rule that claims everything is public must still not expose household data.
    const handle = createHandler({ ...options, fallback, isPublic: (pathname) => pathname !== "/" });
    const anonymous = (path: string, method = "GET") => handle(new Request(`${ORIGIN}${path}`, { method }));

    expect(await (await anonymous("/manifest.webmanifest")).text()).toBe("file /manifest.webmanifest");
    expect((await anonymous("/sw.js", "HEAD")).status).toBe(200);

    for (const [path, method] of [
      ["/", "GET"],
      ["/sw.js", "POST"],
      ["/api/store", "GET"],
      ["/api/unknown", "GET"],
      ["/media/00000000000000000000000000000001.webp", "GET"],
    ]) {
      const response = await anonymous(path, method);
      expect([path, method, response.status]).toEqual([path, method, 401]);
      expect(response.headers.get("WWW-Authenticate")).toContain("Basic");
    }
    expect(fallback).toHaveBeenCalledTimes(2);
  });

  it("treats nothing as public unless told to", async () => {
    const { options } = setup();
    const handle = createHandler({ ...options, fallback: async () => new Response("<html>") });

    expect((await handle(new Request(`${ORIGIN}/manifest.webmanifest`))).status).toBe(401);
  });
});
