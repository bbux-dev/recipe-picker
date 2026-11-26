// Test support: a device's connection to the real API handler over in-memory storage.
import { createHandler } from "../../server/handler.ts";
import { createMemoryMedia, type MemoryStorage } from "../../server/memory-storage.ts";

const ORIGIN = "https://meals.example";

export type Fault = "offline" | "lose-response" | "server-error" | "signed-out";

/** jsdom's Blob is not the one the server-side Request understands, so uploads are passed as bytes. */
function portableBody(body: BodyInit | null | undefined) {
  if (!(body instanceof Blob) || typeof FileReader === "undefined") return body;
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("The upload could not be read."));
    reader.readAsArrayBuffer(body);
  });
}

/** A device's connection to the server, with faults and a gate to hold requests in flight. */
export function connect(storage: MemoryStorage) {
  const handle = createHandler({ storage, media: createMemoryMedia(), user: "household", password: "secret" });
  const faults: Fault[] = [];
  const requests: string[] = [];
  let gate: Promise<void> | null = null;
  let active = 0;
  let maxActive = 0;

  const fetcher: typeof fetch = async (input, init) => {
    // The store client only ever asks for paths.
    if (typeof input !== "string") throw new TypeError("Expected a path.");
    const method = init?.method ?? "GET";
    requests.push(`${method} ${input}`);
    active += 1;
    maxActive = Math.max(maxActive, active);
    try {
      if (gate) await gate;
      const fault = faults.shift();
      if (fault === "offline") throw new TypeError("Failed to fetch");
      if (fault === "server-error") return new Response("Bad gateway", { status: 502 });
      const authorization = fault === "signed-out" ? "Basic nope" : `Basic ${btoa("household:secret")}`;
      const response = await handle(
        new Request(`${ORIGIN}${input}`, {
          ...init,
          body: await portableBody(init?.body),
          headers: { ...(init?.headers as Record<string, string>), Authorization: authorization, Origin: ORIGIN },
        }),
      );
      if (fault === "lose-response") throw new TypeError("Failed to fetch");
      return response;
    } finally {
      active -= 1;
    }
  };

  return {
    fetcher,
    requests,
    puts: () => requests.filter((entry) => entry.startsWith("PUT")).length,
    failNext: (...next: Fault[]) => faults.push(...next),
    maxConcurrent: () => maxActive,
    /** Hold every request until the returned function is called. */
    hold() {
      let release = () => {};
      gate = new Promise((resolve) => {
        release = () => {
          gate = null;
          resolve();
        };
      });
      return release;
    },
  };
}

export function memoryLocalStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}
