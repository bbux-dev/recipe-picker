// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { prepareServiceWorker, purgeCachedHouseholdData, warmAppShell } from "@/lib/service-worker";

/** A stand-in for `navigator.serviceWorker` with a worker from an earlier release in control. */
function container({ controlled = true, update = async () => {}, registerFails = false } = {}) {
  const listeners = new Set<() => void>();
  const registration = { installing: null as object | null, waiting: null as object | null, update: vi.fn(update) };
  return {
    registration,
    controller: controlled ? ({} as ServiceWorker) : null,
    register: vi.fn(async () => {
      if (registerFails) throw new Error("refused");
      return registration as unknown as ServiceWorkerRegistration;
    }),
    addEventListener: vi.fn((_type: string, listener: () => void) => void listeners.add(listener)),
    removeEventListener: vi.fn((_type: string, listener: () => void) => void listeners.delete(listener)),
    takeOver: () => listeners.forEach((listener) => listener()),
    listening: () => listeners.size,
  };
}

/** Cache storage holding the given URLs per cache name. */
function cacheStorage(contents: Record<string, string[]>) {
  const store = new Map(Object.entries(contents).map(([name, urls]) => [name, new Set(urls)]));
  return {
    urls: () => [...store].flatMap(([name, urls]) => [...urls].map((url) => `${name} ${new URL(url).pathname}`)),
    storage: {
      keys: async () => [...store.keys()],
      open: async (name: string) => ({
        keys: async () => [...store.get(name)!].map((url) => ({ url })),
        delete: async (request: { url: string }) => store.get(name)!.delete(request.url),
      }),
    } as unknown as CacheStorage,
  };
}

const none = cacheStorage({}).storage;
const settledWithin = async (promise: Promise<void>, ms: number) =>
  Promise.race([promise.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms))]);

describe("prepareServiceWorker", () => {
  it("does nothing where service workers are unavailable", async () => {
    await expect(prepareServiceWorker({ container: undefined, cacheStorage: undefined })).resolves.toBeUndefined();
  });

  it("registers and continues at once on a first visit, with no worker in control", async () => {
    const fresh = container({ controlled: false });

    await prepareServiceWorker({ container: fresh, cacheStorage: none });

    expect(fresh.register).toHaveBeenCalledWith("/sw.js");
    expect(fresh.registration.update).not.toHaveBeenCalled();
  });

  it("continues once an update check finds the controlling worker is current", async () => {
    const current = container();

    await prepareServiceWorker({ container: current, cacheStorage: none });

    expect(current.registration.update).toHaveBeenCalledTimes(1);
    expect(current.listening()).toBe(0);
  });

  it("waits for a new release's worker to take over before continuing", async () => {
    const old = container({
      update: async () => {
        old.registration.installing = {};
      },
    });
    const ready = prepareServiceWorker({ container: old, cacheStorage: none, timeoutMs: 5000 });

    expect(await settledWithin(ready, 30)).toBe(false);
    old.takeOver();
    expect(await settledWithin(ready, 30)).toBe(true);
    expect(old.listening()).toBe(0);
  });

  it("continues if the new worker took over while the update check was still running", async () => {
    const old = container({
      update: async () => {
        old.registration.installing = {};
        old.takeOver();
      },
    });

    expect(await settledWithin(prepareServiceWorker({ container: old, cacheStorage: none, timeoutMs: 5000 }), 30)).toBe(true);
  });

  it("gives up waiting after the timeout rather than keep the app from loading", async () => {
    const stuck = container({
      update: async () => {
        stuck.registration.waiting = {};
      },
    });

    expect(await settledWithin(prepareServiceWorker({ container: stuck, cacheStorage: none, timeoutMs: 20 }), 200)).toBe(true);
  });

  it("continues when offline or when registration is refused", async () => {
    const offline = container({
      update: async () => {
        throw new TypeError("Failed to fetch");
      },
    });

    await expect(prepareServiceWorker({ container: offline, cacheStorage: none })).resolves.toBeUndefined();
    await expect(
      prepareServiceWorker({ container: container({ registerFails: true }), cacheStorage: none }),
    ).resolves.toBeUndefined();
  });

  it("removes household responses an earlier worker cached, and leaves the app shell", async () => {
    const caches = cacheStorage({
      "recipe-picker-v3": ["https://meals.example/", "https://meals.example/api/store", "https://meals.example/assets/a.webp"],
      "recipe-picker-v4": ["https://meals.example/media/0123.webp", "https://meals.example/favicon.svg"],
    });

    await prepareServiceWorker({ container: container(), cacheStorage: caches.storage });

    expect(caches.urls()).toEqual(["recipe-picker-v3 /", "recipe-picker-v3 /assets/a.webp", "recipe-picker-v4 /favicon.svg"]);
  });
});

describe("warmAppShell", () => {
  it("requests only the page's files the worker has not cached, and survives a failed request", async () => {
    const cached = new Set(["https://meals.example/assets/app.css"]);
    const storage = { match: async (url: string) => (cached.has(url) ? {} : undefined) } as unknown as CacheStorage;
    const requested: string[] = [];
    const fetcher = async (url: string) => {
      requested.push(url);
      if (url.endsWith("broken.js")) throw new TypeError("Failed to fetch");
    };
    const urls = [
      "https://meals.example/assets/app.css",
      "https://meals.example/assets/broken.js",
      "https://meals.example/assets/app.js",
    ];

    await expect(warmAppShell(storage, urls, fetcher)).resolves.toBeUndefined();

    expect(requested).toEqual(["https://meals.example/assets/broken.js", "https://meals.example/assets/app.js"]);
  });

  it("does nothing without cache storage", async () => {
    const fetcher = vi.fn(async () => undefined);
    await warmAppShell(undefined, ["https://meals.example/assets/app.js"], fetcher);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("purgeCachedHouseholdData", () => {
  it("tolerates cache storage that is missing or cannot be read", async () => {
    const broken = { keys: async () => Promise.reject(new Error("denied")) } as unknown as CacheStorage;

    await expect(purgeCachedHouseholdData(undefined)).resolves.toBeUndefined();
    await expect(purgeCachedHouseholdData(broken)).resolves.toBeUndefined();
  });
});
