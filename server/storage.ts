import type { Store } from "../shared/types.ts";

export type StoredDocument = {
  /** Parsed JSON exactly as stored; the handler validates it. */
  document: unknown;
  /** Opaque token (an ETag) identifying this exact stored copy. */
  version: string;
};

/**
 * One JSON document is the whole household database. Correctness across separate server
 * instances rests on `put` being an atomic conditional write, not on any in-memory lock.
 */
export type Storage = {
  /** `null` means no store has ever been created. Unreadable data must throw instead. */
  get(): Promise<StoredDocument | null>;
  /**
   * Replace the copy identified by `expectedVersion`, or create the document only if none
   * exists when `expectedVersion` is `null`. Resolves `false` when that condition fails.
   */
  put(store: Store, expectedVersion: string | null): Promise<boolean>;
  /** Keep an immutable snapshot of a revision. Archiving the same revision twice is harmless. */
  backup(store: Store): Promise<void>;
};

export type MediaStorage = {
  get(name: string): Promise<Uint8Array | null>;
  /** Create-only: resolves `false` rather than replacing an existing object. */
  create(name: string, bytes: Uint8Array): Promise<boolean>;
};

export function backupKey(rev: number) {
  return `rev-${String(rev).padStart(8, "0")}.json`;
}
