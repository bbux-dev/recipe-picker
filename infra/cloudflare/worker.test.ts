// Runs the real Worker bundle in the local Workers runtime (Miniflare) with a real local R2
// bucket, so the storage conditions are the runtime's own rather than a stand-in's. Only the
// static-asset binding is simulated: it serves a small fixed set of files.
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Store } from "../../shared/types.ts";
import { SECURITY_HEADERS } from "../../web/security-headers.ts";
import { isPublicPath } from "./worker.ts";

const ORIGIN = "https://mealpicker.example";
const AUTH = { Authorization: `Basic ${btoa("cooks:s3cret sauce")}` };
const WRITE = { ...AUTH, "X-Requested-With": "recipe-picker", Origin: ORIGIN };

const FILES: Record<string, [string, string]> = {
  "/index.html": ["text/html; charset=utf-8", "<!doctype html><title>Recipe Picker</title>"],
  "/sw.js": ["text/javascript", "// worker"],
  "/manifest.webmanifest": ["application/manifest+json", "{}"],
  "/favicon.svg": ["image/svg+xml", "<svg/>"],
  "/assets/index-AbC123_x.js": ["text/javascript", "console.log(1)"],
  "/assets/index-AbC123_x.css": ["text/css", "body{}"],
  "/assets/tacos.webp": ["image/webp", "photo"],
};

const household = (overrides: Partial<Store> = {}): Store => ({
  schemaVersion: 1,
  rev: 0,
  settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7 },
  recipes: [{ id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [] }],
  preparations: [],
  ...overrides,
});

function webp() {
  const bytes = new Uint8Array(64);
  bytes.set(new TextEncoder().encode("RIFF"), 0);
  bytes.set(new TextEncoder().encode("WEBP"), 8);
  return bytes;
}

let script = "";
let worker: Miniflare;
const assetRequests: string[] = [];

function start(bindings: Record<string, string>) {
  return new Miniflare({
    modules: true,
    script,
    compatibilityDate: "2026-01-01",
    r2Buckets: ["Data"],
    bindings,
    serviceBindings: {
      ASSETS(request: { url: string; headers: { get(name: string): string | null } }) {
        const { pathname } = new URL(request.url);
        assetRequests.push(pathname);
        const file = FILES[pathname];
        if (!file) return new Response("asset not found", { status: 404 }) as never;
        if (request.headers.get("If-None-Match") === '"v1"') return new Response(null, { status: 304, headers: { ETag: '"v1"' } }) as never;
        return new Response(file[1], { headers: { "Content-Type": file[0], ETag: '"v1"' } }) as never;
      },
    },
  });
}

const fetchFrom = (target: Miniflare, path: string, init: RequestInit = {}) =>
  target.dispatchFetch(path.startsWith("http") ? path : `${ORIGIN}${path}`, { redirect: "manual", ...init } as never);
const get = (path: string, headers: Record<string, string> = AUTH) => fetchFrom(worker, path, { headers });
const put = (store: unknown) =>
  fetchFrom(worker, "/api/store", { method: "PUT", body: JSON.stringify(store), headers: { ...WRITE, "Content-Type": "application/json" } });
type Bucket = {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  put(key: string, value: string): Promise<unknown>;
  head(key: string): Promise<unknown>;
};
/** The local R2 bucket itself, for looking at what the Worker stored. */
const bucket = async () => (await worker.getR2Bucket("Data")) as unknown as Bucket;
const stored = async (key: string) => (await (await bucket()).get(key))?.text();

beforeAll(async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("./worker.ts", import.meta.url))],
    bundle: true,
    format: "esm",
    target: "es2022",
    write: false,
  });
  script = bundle.outputFiles[0].text;
}, 60_000);

beforeEach(async () => {
  await worker?.dispose();
  assetRequests.length = 0;
  worker = start({ SST_RESOURCE_HouseholdPassword: JSON.stringify({ value: "s3cret sauce\n" }), HOUSEHOLD_USER: "cooks" });
});
afterAll(() => worker?.dispose());

describe("who may see what", () => {
  it("asks for the login before the page, the household data, or uploaded photos", async () => {
    for (const path of ["/", "/index.html", "/api/store", "/api/unknown", "/media/00000000000000000000000000000001.webp", "/anything"]) {
      const response = await get(path, {});
      expect([path, response.status]).toEqual([path, 401]);
      expect(response.headers.get("WWW-Authenticate")).toMatch(/^Basic/);
      expect(response.headers.get("Cache-Control")).toContain("no-store");
      await response.arrayBuffer();
    }
    expect((await fetchFrom(worker, "/api/store", { method: "PUT", body: "{}", headers: { "X-Requested-With": "recipe-picker" } })).status).toBe(401);
    expect(assetRequests).toEqual([]);
  });

  it("refuses a wrong password", async () => {
    expect((await get("/", { Authorization: `Basic ${btoa("cooks:wrong")}` })).status).toBe(401);
  });

  it("serves the files browsers fetch without credentials to anyone", async () => {
    for (const path of ["/sw.js", "/manifest.webmanifest", "/favicon.svg", "/assets/index-AbC123_x.js", "/assets/tacos.webp"]) {
      const response = await get(path, {});
      expect([path, response.status]).toEqual([path, 200]);
      expect(await response.text()).toBe(FILES[path][1]);
      expect(response.headers.get("Content-Type")).toBe(FILES[path][0]);
    }
  });

  it("names exactly the public files", () => {
    expect(["/sw.js", "/manifest.webmanifest", "/favicon.svg", "/icon-192.png", "/icon-512.png", "/assets/a.webp"].every(isPublicPath)).toBe(true);
    expect(["/", "/index.html", "/api/store", "/media/a.webp", "/assets", "/sw.js.map", "/store.json"].some(isPublicPath)).toBe(false);
  });

  it("serves the page after login and nothing for paths that are not files", async () => {
    const page = await get("/");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<title>Recipe Picker</title>");
    expect(page.headers.get("Cache-Control")).toBe("no-cache");

    expect((await get("/history")).status).toBe(404);
    expect((await fetchFrom(worker, "/", { method: "POST", headers: AUTH })).status).toBe(405);
  });
});

describe("response headers", () => {
  it("sends the security headers on every kind of response", async () => {
    for (const [path, headers] of [["/", AUTH], ["/", {}], ["/sw.js", {}], ["/api/store", AUTH], ["/missing", AUTH]] as const) {
      const response = await get(path, headers);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        expect([path, name, response.headers.get(name)]).toEqual([path, name, value]);
      }
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
      await response.arrayBuffer();
    }
  });

  it("caches hashed build files forever, photos for a day, and rechecks the rest", async () => {
    const cache = async (path: string) => {
      const response = await get(path, {});
      await response.arrayBuffer();
      return response.headers.get("Cache-Control");
    };
    expect(await cache("/assets/index-AbC123_x.js")).toBe("public, max-age=31536000, immutable");
    expect(await cache("/assets/index-AbC123_x.css")).toBe("public, max-age=31536000, immutable");
    expect(await cache("/assets/tacos.webp")).toBe("public, max-age=86400");
    expect(await cache("/sw.js")).toBe("no-cache");
    expect(await cache("/manifest.webmanifest")).toBe("no-cache");
  });

  it("answers an unchanged file with 304", async () => {
    const response = await get("/sw.js", { "If-None-Match": '"v1"' });
    expect(response.status).toBe(304);
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
  });

  it("redirects plain HTTP to HTTPS before asking for a password", async () => {
    const response = await fetchFrom(worker, "http://mealpicker.example/api/store?x=1");
    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe("https://mealpicker.example/api/store?x=1");
  });

  it("refuses to run without a configured password", async () => {
    for (const secret of [undefined, "", "not json", JSON.stringify({ value: "  " })]) {
      const unconfigured = start(secret === undefined ? {} : { SST_RESOURCE_HouseholdPassword: secret });
      const response = await fetchFrom(unconfigured, "/", { headers: { Authorization: `Basic ${btoa("household:")}` } });
      expect(response.status).toBe(500);
      await response.arrayBuffer();
      await unconfigured.dispose();
    }
  });
});

describe("household data in R2", () => {
  it("starts with no household and never invents one", async () => {
    const response = await get("/api/store");
    expect(response.status).toBe(404);
    expect(((await response.json()) as { code: string }).code).toBe("uninitialized");
    expect(await stored("store.json")).toBeUndefined();
    expect((await put(household({ rev: 3 }))).status).toBe(404);
  });

  it("creates the household exactly once when two imports race", async () => {
    const responses = await Promise.all([put(household()), put(household({ recipes: [] }))]);
    const statuses = responses.map((response) => response.status).sort();
    await Promise.all(responses.map((response) => response.arrayBuffer()));

    expect(statuses).toEqual([200, 409]);
    expect(((await (await get("/api/store")).json()) as Store).rev).toBe(1);
  });

  it("saves revisions, snapshots the one replaced, and refuses a stale copy", async () => {
    expect((await put(household())).status).toBe(200);
    const first = (await (await get("/api/store")).json()) as Store;
    const cooked = {
      ...first,
      preparations: [{ id: "p1", recipeId: "tacos", recipeNameAtTime: "Tacos", preparedOn: "2026-01-02", recordedAt: "2026-01-03T02:00:00Z" }],
    };

    const saved = await put(cooked);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ rev: 2 });
    expect(JSON.parse((await stored("backups/rev-00000001.json"))!)).toEqual(first);
    expect(JSON.parse((await stored("store.json"))!)).toEqual({ ...cooked, rev: 2 });

    const stale = await put({ ...first, recipes: [] });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { store: Store }).store.rev).toBe(2);
    expect(((await (await get("/api/store")).json()) as Store).preparations).toHaveLength(1);
  });

  it("lets exactly one of two simultaneous saves of the same revision through", async () => {
    await (await put(household())).arrayBuffer();
    const current = (await (await get("/api/store")).json()) as Store;
    const edit = (name: string) => put({ ...current, recipes: [{ ...current.recipes[0], name }] });

    const responses = await Promise.all([edit("Fish tacos"), edit("Bean tacos"), edit("Beef tacos")]);
    const statuses = responses.map((response) => response.status).sort();
    await Promise.all(responses.map((response) => response.arrayBuffer()));

    expect(statuses).toEqual([200, 409, 409]);
    expect(((await (await get("/api/store")).json()) as Store).rev).toBe(2);
  });

  it("reports damaged stored data without replacing it", async () => {
    await (await bucket()).put("store.json", "{not json");

    expect((await get("/api/store")).status).toBe(500);
    expect((await put(household())).status).toBe(500);
    expect(await stored("store.json")).toBe("{not json");
  });

  it("stores an uploaded photo in the bucket and serves it only after login", async () => {
    const upload = await fetchFrom(worker, "/api/images", { method: "POST", body: webp(), headers: { ...WRITE, "Content-Type": "image/webp" } });
    expect(upload.status).toBe(201);
    const { path } = (await upload.json()) as { path: string };
    expect(path).toMatch(/^\/media\/[0-9a-f]{32}\.webp$/);

    const served = await get(path);
    expect(served.status).toBe(200);
    expect(served.headers.get("Content-Type")).toBe("image/webp");
    expect(served.headers.get("Cache-Control")).toContain("private");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(webp());
    expect((await get(path, {})).status).toBe(401);
    expect(await (await bucket()).head(path.slice(1))).not.toBeNull();
  });

  it("rejects writes that did not come from the app's own pages", async () => {
    const foreign = await fetchFrom(worker, "/api/store", {
      method: "PUT",
      body: JSON.stringify(household()),
      headers: { ...WRITE, Origin: "https://elsewhere.example", "Content-Type": "application/json" },
    });
    expect(foreign.status).toBe(403);
    expect(await stored("store.json")).toBeUndefined();
  });
});
