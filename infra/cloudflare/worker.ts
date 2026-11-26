// Cloudflare Worker entry for Recipe Picker. Every request comes here first (the assets
// binding is configured with run_worker_first), so the household login is checked before
// anything private is served.
//
// Bindings, created by sst.config.ts:
//   Data                            private R2 bucket: store.json, backups/, media/
//   ASSETS                          the built web app (web/dist)
//   SST_RESOURCE_HouseholdPassword  secret, set with `sst secret set HouseholdPassword`
//   HOUSEHOLD_USER                  login name
import { createHandler } from "../../server/handler.ts";
import { createR2Media, createR2Storage, type R2BucketLike } from "../../server/r2-storage.ts";
import { SECURITY_HEADERS } from "../../web/security-headers.ts";

export type Environment = {
  Data: R2BucketLike;
  ASSETS: { fetch(request: Request | string): Promise<Response> };
  SST_RESOURCE_HouseholdPassword?: string;
  HOUSEHOLD_USER?: string;
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * Static files anyone may fetch. Browsers request the manifest, icons, and service worker
 * without credentials, so they cannot sit behind the login; none of them holds household
 * data. The page itself (`/`) is not here: opening the app is what asks for the login.
 */
const PUBLIC_FILES = new Set(["/sw.js", "/manifest.webmanifest", "/favicon.svg", "/icon-192.png", "/icon-512.png"]);

export function isPublicPath(pathname: string) {
  return PUBLIC_FILES.has(pathname) || pathname.startsWith("/assets/");
}

/** Vite names its scripts and styles by content hash, so those never change under one name. */
const HASHED_BUILD_FILE = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(js|css)$/;

function cacheControl(pathname: string) {
  if (HASHED_BUILD_FILE.test(pathname)) return "public, max-age=31536000, immutable";
  // Recipe photos keep their names, so they are revalidated after a day rather than kept forever.
  if (pathname.startsWith("/assets/")) return "public, max-age=86400";
  // The page, the service worker, and the manifest must be rechecked so a release takes effect.
  return "no-cache";
}

/** SST stores a secret as JSON: `{"value": "..."}`. */
function householdPassword(env: Environment) {
  try {
    const value: unknown = (JSON.parse(env.SST_RESOURCE_HouseholdPassword ?? "") as { value?: unknown }).value;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

async function serveAsset(env: Environment, request: Request) {
  const url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  // The app has one page. Asset handling is configured not to rewrite paths, so name the file.
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  // Pass on the browser's validators so an unchanged file costs a 304 rather than a download.
  const validators = new Headers();
  for (const name of ["If-None-Match", "If-Modified-Since"]) {
    const value = request.headers.get(name);
    if (value) validators.set(name, value);
  }
  const found = await env.ASSETS.fetch(new Request(new URL(pathname, url), { method: request.method, headers: validators }));
  if (!found.ok && found.status !== 304) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const headers = new Headers(found.headers);
  headers.set("Cache-Control", cacheControl(pathname));
  return new Response(found.body, { status: found.status, headers });
}

export default {
  async fetch(request: Request, env: Environment): Promise<Response> {
    const url = new URL(request.url);
    // Never ask for the password over plain HTTP.
    if (url.protocol === "http:" && !LOCAL_HOSTS.has(url.hostname)) {
      url.protocol = "https:";
      return Response.redirect(url.href, 301);
    }

    const password = householdPassword(env);
    if (password === null) {
      return new Response("The household password is not configured.", {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const handle = createHandler({
      storage: createR2Storage(env.Data),
      media: createR2Media(env.Data),
      user: env.HOUSEHOLD_USER || "household",
      password,
      fallback: (asked) => serveAsset(env, asked),
      isPublic: isPublicPath,
    });
    const answered = await handle(request);

    // The same headers `vite preview` sends locally, on every response including errors.
    const response = new Response(answered.body, answered);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
    response.headers.set("X-Robots-Tag", "noindex");
    return response;
  },
};
