// Storage on a Cloudflare R2 bucket binding. One bucket holds everything:
//   store.json                 the household document
//   backups/rev-00000007.json  the revision each save replaced
//   media/<32 hex>.webp        uploaded photos
import type { Store } from "../shared/types.ts";
import { backupKey, type MediaStorage, type Storage } from "./storage.ts";

const STORE_KEY = "store.json";
const JSON_METADATA = { contentType: "application/json" };

/** The part of an R2 bucket binding this app uses. */
export type R2BucketLike = {
  get(key: string): Promise<{ etag: string; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> } | null>;
  /** Resolves `null` when an `onlyIf` condition fails; nothing is stored in that case. */
  put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView,
    options?: {
      onlyIf?: { etagMatches?: string } | Headers;
      httpMetadata?: { contentType?: string };
    },
  ): Promise<object | null>;
};

/**
 * "Only if nothing is stored at this key yet." R2 documents the wildcard for the
 * `If-None-Match` header, which the binding accepts as `Headers`; it does not document a
 * wildcard for `etagDoesNotMatch`.
 */
const onlyIfAbsent = () => new Headers({ "If-None-Match": "*" });

/**
 * R2 evaluates a write's condition atomically at commit, so `put` here is a true
 * compare-and-swap across Worker instances.
 */
export function createR2Storage(bucket: R2BucketLike): Storage {
  return {
    async get() {
      const object = await bucket.get(STORE_KEY);
      if (object === null) return null;
      // Unparseable data throws: it must never be mistaken for a household that does not exist.
      return { document: JSON.parse(await object.text()) as unknown, version: object.etag };
    },
    async put(store: Store, expectedVersion: string | null) {
      const onlyIf = expectedVersion === null ? onlyIfAbsent() : { etagMatches: expectedVersion };
      const stored = await bucket.put(STORE_KEY, JSON.stringify(store), { onlyIf, httpMetadata: JSON_METADATA });
      return stored !== null;
    },
    async backup(store: Store) {
      // A revision's content never changes, so an existing snapshot is left as it is.
      await bucket.put(`backups/${backupKey(store.rev)}`, JSON.stringify(store), {
        onlyIf: onlyIfAbsent(),
        httpMetadata: JSON_METADATA,
      });
    },
  };
}

export function createR2Media(bucket: R2BucketLike): MediaStorage {
  return {
    async get(name: string) {
      const object = await bucket.get(`media/${name}`);
      return object === null ? null : new Uint8Array(await object.arrayBuffer());
    },
    async create(name: string, bytes: Uint8Array) {
      const stored = await bucket.put(`media/${name}`, bytes, {
        onlyIf: onlyIfAbsent(),
        httpMetadata: { contentType: "image/webp" },
      });
      return stored !== null;
    },
  };
}
