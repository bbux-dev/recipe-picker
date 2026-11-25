import type { Store } from "../shared/types.ts";
import type { MediaStorage, Storage } from "./storage.ts";

export type MemoryStorage = Storage & {
  /** The stored document, or `null` before creation. */
  current(): Store | null;
  /** Replace the stored JSON directly, as an operator or another writer would. */
  replace(document: unknown): void;
  backups: Map<number, Store>;
  /** Make the next `count` reads wait until that many have started, so writers truly race. */
  alignNextReads(count: number): void;
  failNextBackup(): void;
};

/**
 * In-memory storage with the same conditional-write semantics as R2: `put` checks the
 * version and writes in one step. For tests; it holds no lock of its own between calls.
 */
export function createMemoryStorage(initial: Store | null = null): MemoryStorage {
  let text: string | null = initial === null ? null : JSON.stringify(initial);
  let generation = 0;
  let backupFails = false;
  let waiting: (() => void)[] = [];
  let alignment = 0;
  const backups = new Map<number, Store>();

  return {
    backups,
    current: () => (text === null ? null : (JSON.parse(text) as Store)),
    replace(document) {
      text = JSON.stringify(document);
      generation += 1;
    },
    alignNextReads(count) {
      alignment = count;
      waiting = [];
    },
    failNextBackup() {
      backupFails = true;
    },
    async get() {
      const result = text === null ? null : { document: JSON.parse(text) as unknown, version: `v${generation}` };
      if (alignment > 0) {
        await new Promise<void>((resolve) => {
          waiting.push(resolve);
          if (waiting.length === alignment) {
            alignment = 0;
            for (const release of waiting) release();
          }
        });
      }
      return result;
    },
    async put(store, expectedVersion) {
      const currentVersion = text === null ? null : `v${generation}`;
      if (currentVersion !== expectedVersion) return false;
      text = JSON.stringify(store);
      generation += 1;
      return true;
    },
    async backup(store) {
      if (backupFails) {
        backupFails = false;
        throw new Error("Simulated backup failure");
      }
      if (!backups.has(store.rev)) backups.set(store.rev, structuredClone(store));
    },
  };
}

export function createMemoryMedia(): MediaStorage & { objects: Map<string, Uint8Array> } {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    async get(name) {
      return objects.get(name) ?? null;
    },
    async create(name, bytes) {
      if (objects.has(name)) return false;
      objects.set(name, bytes);
      return true;
    },
  };
}
