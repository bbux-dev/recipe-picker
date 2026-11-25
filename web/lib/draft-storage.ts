import type { DraftPersistence, SnapshotPersistence } from "@/lib/store-client";

/** Unsaved household edits. Unlike the suggestion cache, this has no expiry and survives reloads. */
export const DRAFT_STORAGE_KEY = "recipe-picker-draft-v1";
/** The last server-confirmed household, for read-only use while offline. */
export const SNAPSHOT_STORAGE_KEY = "recipe-picker-household-v1";

type BrowserStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function jsonStorage<T>(storage: BrowserStorage, key: string) {
  return {
    read(): unknown {
      try {
        const text = storage.getItem(key);
        return text === null ? null : (JSON.parse(text) as unknown);
      } catch {
        return null;
      }
    },
    /** `null` clears the entry. Returns false when the device could not keep the value. */
    write(value: T | null) {
      try {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** `localStorage`, reached only inside each call so a browser that denies access cannot break startup. */
export const deviceStorage: BrowserStorage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: (key) => window.localStorage.removeItem(key),
};

export function createDraftStorage(storage: BrowserStorage): DraftPersistence {
  return jsonStorage(storage, DRAFT_STORAGE_KEY);
}

export function createSnapshotStorage(storage: BrowserStorage): SnapshotPersistence {
  return jsonStorage(storage, SNAPSHOT_STORAGE_KEY);
}
