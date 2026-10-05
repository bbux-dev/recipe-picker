import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import type { DeleteMealRequest, SaveMealRequest } from "../shared/types";
import { CatalogStore } from "./catalog";

const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const catalogPath = fileURLToPath(new URL("../../web/data/meals.json", import.meta.url));
const assetsPath = fileURLToPath(new URL("../../web/public/assets/", import.meta.url));

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.end(JSON.stringify(body));
}

function isLoopback(request: IncomingMessage) {
  const address = request.socket.remoteAddress;
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

async function readJson<T>(request: IncomingMessage): Promise<T> {
  const contentType = request.headers["content-type"] ?? "";
  if (!contentType.startsWith("application/json")) throw new Error("Requests must use application/json.");

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_REQUEST_BYTES) throw new Error("The request is too large.");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
}

function imageContentType(filename: string) {
  if (filename.endsWith(".webp")) return "image/webp";
  if (filename.endsWith(".jpg") || filename.endsWith(".jpeg")) return "image/jpeg";
  if (filename.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}

export function localCatalogPlugin(store = new CatalogStore({ catalogPath, assetsPath })): Plugin {
  return {
    name: "local-recipe-catalog",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (!request.url?.startsWith("/api/")) return next();
        if (!isLoopback(request)) return sendJson(response, 403, { error: "The admin API is local-only." });

        const url = new URL(request.url, "http://127.0.0.1");
        try {
          if (request.method === "GET" && url.pathname === "/api/meals") {
            return sendJson(response, 200, { meals: await store.list() });
          }
          if (request.method === "PUT" && url.pathname === "/api/meals") {
            const payload = await readJson<SaveMealRequest>(request);
            return sendJson(response, 200, { meals: await store.save(payload) });
          }
          if (request.method === "DELETE" && url.pathname === "/api/meals") {
            const payload = await readJson<DeleteMealRequest>(request);
            return sendJson(response, 200, { meals: await store.remove(payload.name) });
          }
          if (request.method === "GET" && url.pathname.startsWith("/api/assets/")) {
            const filename = decodeURIComponent(url.pathname.slice("/api/assets/".length));
            const contents = await readFile(store.imagePath(filename));
            response.statusCode = 200;
            response.setHeader("Content-Type", imageContentType(filename));
            response.setHeader("Cache-Control", "no-store");
            return response.end(contents);
          }
          return sendJson(response, 404, { error: "Not found." });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Something went wrong.";
          return sendJson(response, 400, { error: message });
        }
      });
    },
  };
}
