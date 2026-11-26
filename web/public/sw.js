// Bump CACHE_NAME for releases that change sw.js behavior or need to drop old cached files.
const CACHE_NAME = "recipe-picker-v4";
const APP_SHELL = ["/", "/manifest.webmanifest", "/favicon.svg"];
// These are this origin's own static files, the same for every kind of request. Without this, a
// server that answers with `Vary: Origin` makes a file cached by one request miss for another,
// and the app fails to open offline.
const MATCH = { ignoreVary: true };

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Household data and private uploads always come from the network. A cached copy could be
  // mistaken for the current household or a confirmed save. The app keeps its own offline snapshot.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/media/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Never keep a sign-in failure or error page as the app shell.
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(() => caches.match("/", MATCH)),
    );
    return;
  }

  event.respondWith(
    caches.match(request, MATCH).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
      return cached || network;
    }),
  );
});
