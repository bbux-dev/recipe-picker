import { describe, expect, it } from "vitest";
import type { Store } from "../shared/types.ts";
import { createR2Media, createR2Storage, type R2BucketLike } from "./r2-storage.ts";

/**
 * Behaves like an R2 bucket binding for the calls the app makes. The conditional-write rules
 * here match what the local Workers runtime does (see infra/cloudflare/worker.test.ts, which
 * runs the same adapter against that runtime).
 */
function fakeBucket() {
  const objects = new Map<string, { bytes: Uint8Array; etag: string; contentType?: string }>();
  let counter = 0;
  const bucket: R2BucketLike = {
    async get(key) {
      const object = objects.get(key);
      if (!object) return null;
      return {
        etag: object.etag,
        text: async () => new TextDecoder().decode(object.bytes),
        arrayBuffer: async () => object.bytes.slice().buffer,
      };
    },
    async put(key, value, options = {}) {
      const existing = objects.get(key);
      const { onlyIf } = options;
      if (onlyIf instanceof Headers) {
        if (onlyIf.get("If-None-Match") === "*" && existing) return null;
      } else if (onlyIf?.etagMatches !== undefined && existing?.etag !== onlyIf.etagMatches) {
        return null;
      }
      const bytes =
        typeof value === "string"
          ? new TextEncoder().encode(value)
          : new Uint8Array(ArrayBuffer.isView(value) ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value);
      const stored = { bytes, etag: `etag-${(counter += 1)}`, contentType: options.httpMetadata?.contentType };
      objects.set(key, stored);
      return stored;
    },
  };
  return { bucket, objects };
}

const household = (rev: number): Store => ({
  schemaVersion: 2,
  rev,
  settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners: {} },
  recipes: [{ id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [] }],
  places: [],
  weeks: [],
});
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("R2 household storage", () => {
  it("reports no household before one is created, and creates it only once", async () => {
    const { bucket, objects } = fakeBucket();
    const storage = createR2Storage(bucket);

    expect(await storage.get()).toBeNull();
    expect(await storage.put(household(1), null)).toBe(true);
    expect(await storage.put(household(99), null)).toBe(false);

    expect((await storage.get())?.document).toEqual(household(1));
    expect([...objects.keys()]).toEqual(["store.json"]);
    expect(objects.get("store.json")?.contentType).toBe("application/json");
  });

  it("replaces only the exact copy that was read", async () => {
    const { bucket } = fakeBucket();
    const storage = createR2Storage(bucket);
    await storage.put(household(1), null);
    const first = await storage.get();

    expect(await storage.put(household(2), first!.version)).toBe(true);
    expect(await storage.put(household(3), first!.version)).toBe(false);
    expect(await storage.put(household(3), "etag-unknown")).toBe(false);

    const latest = await storage.get();
    expect(latest?.document).toEqual(household(2));
    expect(latest?.version).not.toBe(first!.version);
  });

  it("lets exactly one of two writers holding the same copy win", async () => {
    const { bucket } = fakeBucket();
    const storage = createR2Storage(bucket);
    await storage.put(household(1), null);
    const [a, b] = await Promise.all([storage.get(), storage.get()]);

    const results = await Promise.all([storage.put(household(2), a!.version), storage.put(household(2), b!.version)]);

    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("throws on stored data that is not JSON instead of calling it missing", async () => {
    const { bucket } = fakeBucket();
    await bucket.put("store.json", "{not json");

    await expect(createR2Storage(bucket).get()).rejects.toThrow();
  });

  it("keeps one unchanging snapshot per revision", async () => {
    const { bucket, objects } = fakeBucket();
    const storage = createR2Storage(bucket);

    await storage.backup(household(7));
    await storage.backup({ ...household(7), recipes: [] });

    expect([...objects.keys()]).toEqual(["backups/rev-00000007.json"]);
    expect(JSON.parse(text(objects.get("backups/rev-00000007.json")!.bytes))).toEqual(household(7));
  });
});

describe("R2 media storage", () => {
  it("stores a photo once under media/ and reads back the same bytes", async () => {
    const { bucket, objects } = fakeBucket();
    const media = createR2Media(bucket);
    const photo = new Uint8Array([82, 73, 70, 70, 0, 1, 2, 3]);

    expect(await media.get("abc.webp")).toBeNull();
    expect(await media.create("abc.webp", photo)).toBe(true);
    expect(await media.create("abc.webp", new Uint8Array([9]))).toBe(false);

    expect(await media.get("abc.webp")).toEqual(photo);
    expect([...objects.keys()]).toEqual(["media/abc.webp"]);
    expect(objects.get("media/abc.webp")?.contentType).toBe("image/webp");
  });
});
