const SERVICE_WORKER_URL = "/sw.js";
const SETTLE_TIMEOUT_MS = 4000;
const HOUSEHOLD_PATHS = ["/api/", "/media/"];

type WorkerContainer = Pick<ServiceWorkerContainer, "controller" | "register"> & {
  addEventListener(type: "controllerchange", listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: "controllerchange", listener: () => void): void;
};

export type ServiceWorkerOptions = {
  container?: WorkerContainer;
  cacheStorage?: CacheStorage;
  timeoutMs?: number;
};

/** The browser's cache storage, which does not exist outside secure contexts whatever the types say. */
function browserCaches(): CacheStorage | undefined {
  return (globalThis as { caches?: CacheStorage }).caches;
}

/** Delete any household responses a service worker cache holds. The app keeps its own offline copy. */
export async function purgeCachedHouseholdData(cacheStorage: CacheStorage | undefined = browserCaches()) {
  if (!cacheStorage) return;
  try {
    for (const name of await cacheStorage.keys()) {
      const cache = await cacheStorage.open(name);
      for (const request of await cache.keys()) {
        const { pathname } = new URL(request.url);
        if (HOUSEHOLD_PATHS.some((prefix) => pathname.startsWith(prefix))) await cache.delete(request);
      }
    }
  } catch {
    // Cache storage that cannot be read holds nothing this app can remove.
  }
}

/**
 * Ask the controlling worker for the files this page was built from, so it caches them. The
 * worker caches what it is asked for, but the scripts and styles of the page that installed
 * or updated it were requested before it took control. Without this, the app could not open
 * offline until it had been loaded online a second time.
 */
export async function warmAppShell(
  cacheStorage: CacheStorage | undefined = browserCaches(),
  urls: readonly string[] = shellUrls(),
  fetcher: (url: string) => Promise<unknown> = (url) => fetch(url),
) {
  if (!cacheStorage) return;
  for (const url of urls) {
    try {
      if (!(await cacheStorage.match(url))) await fetcher(url);
    } catch {
      // A file that cannot be fetched now is cached the next time the page loads online.
    }
  }
}

function shellUrls() {
  if (typeof document === "undefined") return [];
  const elements = document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
    "script[src], link[rel='stylesheet'][href], link[rel='modulepreload'][href]",
  );
  return [...elements]
    .map((element) => ("src" in element ? element.src : element.href))
    .filter((url) => url.startsWith(location.origin));
}

/**
 * Register the service worker and resolve once it is safe to request household data.
 *
 * A worker from an earlier release may still control the page when a new release first loads.
 * The release before the household API cached every same-origin GET, so it would cache the
 * household and then answer later reads from that stale copy. So when a worker is already in
 * control, this checks for an update and, if one is installing, waits for it to take over.
 * It never waits longer than `timeoutMs`, and never rejects: with no worker support, no
 * network, or no update, the app simply carries on.
 */
export async function prepareServiceWorker({
  container = "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
  cacheStorage = browserCaches(),
  timeoutMs = SETTLE_TIMEOUT_MS,
}: ServiceWorkerOptions = {}): Promise<void> {
  if (!container) return;

  const settled = (async () => {
    const registration = await container.register(SERVICE_WORKER_URL);
    // With no worker in control, nothing can intercept this page's requests.
    if (!container.controller) return;

    // Listen before checking, so a takeover that happens during the check is not missed.
    let tookOver = () => {};
    const takeover = new Promise<void>((resolve) => {
      tookOver = resolve;
    });
    container.addEventListener("controllerchange", tookOver);
    try {
      await registration.update();
      if (registration.installing || registration.waiting) await takeover;
    } finally {
      container.removeEventListener("controllerchange", tookOver);
    }
  })().catch(() => {
    // Offline, or registration refused: there is nothing to wait for.
  });

  await Promise.race([settled, new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))]);
  await purgeCachedHouseholdData(cacheStorage);

  // Not awaited: caching the shell must not hold up loading the household.
  if (container.controller) void warmAppShell(cacheStorage);
  else container.addEventListener("controllerchange", () => void warmAppShell(cacheStorage), { once: true });
}
