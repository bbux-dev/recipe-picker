// The household API, written against web-standard Request/Response so the same code runs in
// the local Node server (server/local.ts) and, later, a Cloudflare Worker.
import {
  REQUEST_HEADER,
  REQUEST_HEADER_VALUE,
  type ApiErrorBody,
  type ApiErrorCode,
  type ImageResponse,
  type SaveResponse,
} from "../shared/api.ts";
import type { Store } from "../shared/types.ts";
import { upgradeStore } from "../shared/upgrade.ts";
import { validateStore } from "../shared/validation.ts";
import type { MediaStorage, Storage } from "./storage.ts";

export const MAX_STORE_BYTES = 2_000_000;
export const MAX_IMAGE_BYTES = 5_000_000;

const NO_STORE = { "Cache-Control": "no-store, no-transform", "X-Content-Type-Options": "nosniff" };
const MEDIA_NAME = /^[a-f0-9]{32}\.webp$/;

export type HandlerOptions = {
  storage: Storage;
  media: MediaStorage;
  user: string;
  password: string;
  /** Returns the unpredictable base name for a new upload. */
  mediaId?: () => string;
  /** Serves requests outside `/api/` and `/media/`, such as the app shell. */
  fallback?: (request: Request) => Promise<Response>;
  /**
   * Paths the fallback may serve to anyone, without a login: static files that hold no
   * household data and that browsers request without credentials (the web app manifest,
   * icons, the service worker). Only reads qualify, and never `/api/` or `/media/`.
   */
  isPublic?: (pathname: string) => boolean;
};

class HttpError extends Error {
  status: number;
  body: ApiErrorBody;

  constructor(status: number, code: ApiErrorCode, message: string, extra: Partial<ApiErrorBody> = {}) {
    super(message);
    this.status = status;
    this.body = { code, error: message, ...extra };
  }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...NO_STORE, ...headers },
  });
}

function randomMediaId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readBody(request: Request, maxBytes: number) {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) {
    throw new HttpError(413, "too-large", "The upload is too large.");
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, "too-large", "The upload is too large.");
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function digest(value: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

/** Compares hashes without stopping early, so timing says nothing about the password. */
async function sameSecret(a: string, b: string) {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let difference = 0;
  for (let index = 0; index < x.length; index += 1) difference |= x[index] ^ y[index];
  return difference === 0;
}

function isWebp(bytes: Uint8Array) {
  const ascii = (start: number) => String.fromCharCode(...bytes.subarray(start, start + 4));
  return bytes.byteLength > 12 && ascii(0) === "RIFF" && ascii(8) === "WEBP";
}

export function createHandler({
  storage,
  media,
  user,
  password,
  mediaId = randomMediaId,
  fallback,
  isPublic,
}: HandlerOptions) {
  async function isAuthorized(request: Request) {
    const [scheme, encoded] = (request.headers.get("authorization") ?? "").split(" ");
    if (scheme !== "Basic" || !encoded) return false;
    let decoded: string;
    try {
      decoded = new TextDecoder().decode(Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0)));
    } catch {
      return false;
    }
    const split = decoded.indexOf(":");
    if (split < 0) return false;
    const [userMatches, passwordMatches] = await Promise.all([
      sameSecret(decoded.slice(0, split), user),
      sameSecret(decoded.slice(split + 1), password),
    ]);
    return userMatches && passwordMatches;
  }

  /** Writes must come from this app's own pages. */
  function requireOwnRequest(request: Request) {
    const origin = request.headers.get("origin");
    const sameOrigin = origin === null || origin === new URL(request.url).origin;
    if (!sameOrigin || request.headers.get(REQUEST_HEADER) !== REQUEST_HEADER_VALUE) {
      throw new HttpError(403, "forbidden", "This request did not come from Recipe Picker.");
    }
  }

  /** The saved household, `null` before first creation. Never treats damaged data as empty. */
  async function loadCurrent() {
    const stored = await storage.get();
    if (stored === null) return null;
    // A document from an earlier schema is read as the current one; the next save stores it that way.
    const validation = validateStore(upgradeStore(stored.document));
    if (!validation.ok) {
      console.error("Stored household data failed validation:", validation.errors);
      throw new HttpError(500, "storage-invalid", "The saved household data could not be read. It was left untouched.");
    }
    return { store: validation.store, version: stored.version };
  }

  async function stale(): Promise<Response> {
    const latest = await loadCurrent();
    const body: ApiErrorBody = {
      code: "stale",
      error: "The household data changed elsewhere.",
      ...(latest ? { store: latest.store } : {}),
    };
    return json(409, body);
  }

  async function saveStore(request: Request) {
    requireOwnRequest(request);

    let submitted: unknown;
    try {
      submitted = JSON.parse(new TextDecoder().decode(await readBody(request, MAX_STORE_BYTES)));
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, "invalid", "The request was not valid JSON.");
    }

    const validation = validateStore(submitted);
    if (!validation.ok) {
      const code = validation.reason === "incompatible-version" ? "incompatible-version" : "invalid";
      throw new HttpError(400, code, "The household data is not valid.", { details: validation.errors });
    }
    const next = validation.store;
    const current = await loadCurrent();

    if (current === null) {
      // Only an explicit first import (rev 0) may create the household. Anything else means
      // saved data has gone missing, which is a recovery situation rather than a fresh start.
      if (next.rev !== 0) throw new HttpError(404, "uninitialized", "No household data has been set up.");
      const created: Store = { ...next, rev: 1 };
      if (await storage.put(created, null)) return json(200, { rev: created.rev } satisfies SaveResponse);
      return stale();
    }

    if (next.rev !== current.store.rev) return json(409, {
      code: "stale",
      error: "The household data changed elsewhere.",
      store: current.store,
    } satisfies ApiErrorBody);

    // Archive the revision being replaced first. If that fails, nothing has changed and the
    // client can simply retry; archiving one revision twice is harmless.
    try {
      await storage.backup(current.store);
    } catch (error) {
      console.error("Backup before save failed:", error);
      throw new HttpError(503, "backup-failed", "Could not back up the current data, so nothing was saved.");
    }

    const saved: Store = { ...next, rev: current.store.rev + 1 };
    if (await storage.put(saved, current.version)) return json(200, { rev: saved.rev } satisfies SaveResponse);
    return stale();
  }

  async function uploadImage(request: Request) {
    requireOwnRequest(request);
    if ((request.headers.get("content-type") ?? "").split(";")[0].trim() !== "image/webp") {
      throw new HttpError(415, "unsupported-media", "Images must be uploaded as WebP.");
    }
    const bytes = await readBody(request, MAX_IMAGE_BYTES);
    if (!isWebp(bytes)) throw new HttpError(415, "unsupported-media", "The upload is not a WebP image.");

    const name = `${mediaId()}.webp`;
    if (!MEDIA_NAME.test(name) || !(await media.create(name, bytes))) {
      throw new Error(`Could not create a new media object named ${name}`);
    }
    return json(201, { path: `/media/${name}` } satisfies ImageResponse);
  }

  async function serveMedia(pathname: string, headOnly: boolean) {
    const name = pathname.slice("/media/".length);
    const bytes = MEDIA_NAME.test(name) ? await media.get(name) : null;
    if (bytes === null) throw new HttpError(404, "not-found", "Not found.");
    return new Response(headOnly ? null : new Blob([bytes as Uint8Array<ArrayBuffer>]), {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.byteLength),
        // Names are never reused, so a browser may keep its copy. `private` keeps it out of shared caches.
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  async function route(request: Request) {
    const { pathname } = new URL(request.url);
    const isRead = request.method === "GET" || request.method === "HEAD";
    const isHousehold = pathname.startsWith("/api/") || pathname.startsWith("/media/");

    if (fallback && isRead && !isHousehold && isPublic?.(pathname)) return fallback(request);

    if (!(await isAuthorized(request))) {
      return json(401, { code: "unauthorized", error: "Sign in to Recipe Picker." } satisfies ApiErrorBody, {
        "WWW-Authenticate": 'Basic realm="Recipe Picker", charset="UTF-8"',
      });
    }

    if (pathname === "/api/store") {
      if (isRead) {
        const current = await loadCurrent();
        if (current === null) throw new HttpError(404, "uninitialized", "No household data has been set up.");
        return json(200, current.store);
      }
      if (request.method === "PUT") return saveStore(request);
      throw new HttpError(405, "method-not-allowed", "Method not allowed.");
    }
    if (pathname === "/api/images") {
      if (request.method === "POST") return uploadImage(request);
      throw new HttpError(405, "method-not-allowed", "Method not allowed.");
    }
    // Unknown API paths get a JSON error, never the app shell.
    if (pathname.startsWith("/api/")) throw new HttpError(404, "not-found", "Not found.");
    if (pathname.startsWith("/media/")) {
      if (isRead) return serveMedia(pathname, request.method === "HEAD");
      throw new HttpError(405, "method-not-allowed", "Method not allowed.");
    }
    if (fallback) return fallback(request);
    throw new HttpError(404, "not-found", "Not found.");
  }

  return async function handle(request: Request): Promise<Response> {
    try {
      return await route(request);
    } catch (error) {
      if (error instanceof HttpError) return json(error.status, error.body);
      console.error(error);
      return json(500, { code: "server-error", error: "Something went wrong on the server." } satisfies ApiErrorBody);
    }
  };
}
