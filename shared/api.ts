import type { Store } from "./types.ts";

/** Sent with every write. A custom header forces a CORS preflight, so other sites cannot ride a saved login. */
export const REQUEST_HEADER = "X-Requested-With";
export const REQUEST_HEADER_VALUE = "recipe-picker";

export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "invalid"
  | "incompatible-version"
  | "stale"
  | "uninitialized"
  | "too-large"
  | "unsupported-media"
  | "storage-invalid"
  | "backup-failed"
  | "not-found"
  | "method-not-allowed"
  | "server-error";

export type ApiErrorBody = {
  code: ApiErrorCode;
  error: string;
  /** Field-level validation messages. */
  details?: string[];
  /** The latest saved document, sent with `stale`. */
  store?: Store;
};

export type SaveResponse = { rev: number };
export type ImageResponse = { path: string };

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a).filter((key) => (a as Record<string, unknown>)[key] !== undefined);
  const keysB = Object.keys(b).filter((key) => (b as Record<string, unknown>)[key] !== undefined);
  return (
    keysA.length === keysB.length &&
    keysA.every((key) => sameJson((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
  );
}

/** True when two stores hold the same household data, ignoring `rev` and key order. */
export function sameStoreContent(a: Store, b: Store) {
  return sameJson({ ...a, rev: 0 }, { ...b, rev: 0 });
}
