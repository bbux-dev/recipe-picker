import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { backupKey, type MediaStorage, type Storage } from "./storage.ts";

function isMissing(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function alreadyExists(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "EEXIST";
}

async function readOptional(path: string) {
  try {
    return await readFile(path);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/**
 * Local development storage: `store.json`, `backups/`, and `media/` under one directory.
 * Conditional writes are serialized within this process; run one local server per directory.
 */
export function createFileStorage(directory: string): { storage: Storage; media: MediaStorage } {
  const storePath = join(directory, "store.json");
  const backupsPath = join(directory, "backups");
  const mediaPath = join(directory, "media");
  let chain: Promise<unknown> = Promise.resolve();

  const version = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

  const storage: Storage = {
    async get() {
      const bytes = await readOptional(storePath);
      if (bytes === null) return null;
      // A file that is not JSON throws here: unreadable data is never reported as absent.
      return { document: JSON.parse(bytes.toString("utf8")) as unknown, version: version(bytes) };
    },
    put(store, expectedVersion) {
      const run = chain.then(async () => {
        const existing = await readOptional(storePath);
        if ((existing === null ? null : version(existing)) !== expectedVersion) return false;
        await mkdir(directory, { recursive: true });
        const temporaryPath = `${storePath}.${randomBytes(4).toString("hex")}.tmp`;
        await writeFile(temporaryPath, `${JSON.stringify(store, null, 2)}\n`, "utf8");
        await rename(temporaryPath, storePath);
        return true;
      });
      chain = run.catch(() => undefined);
      return run;
    },
    async backup(store) {
      await mkdir(backupsPath, { recursive: true });
      try {
        await writeFile(join(backupsPath, backupKey(store.rev)), `${JSON.stringify(store, null, 2)}\n`, {
          encoding: "utf8",
          flag: "wx",
        });
      } catch (error) {
        if (!alreadyExists(error)) throw error;
      }
    },
  };

  const media: MediaStorage = {
    async get(name) {
      const bytes = await readOptional(join(mediaPath, name));
      return bytes === null ? null : new Uint8Array(bytes);
    },
    async create(name, bytes) {
      await mkdir(mediaPath, { recursive: true });
      try {
        await writeFile(join(mediaPath, name), bytes, { flag: "wx" });
        return true;
      } catch (error) {
        if (alreadyExists(error)) return false;
        throw error;
      }
    },
  };

  return { storage, media };
}
