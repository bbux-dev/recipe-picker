// Runs the real Worker locally in the Workers runtime (Miniflare) with a local R2 bucket and
// the built web app, to check hosted behaviour (login, public files, headers, storage)
// without touching Cloudflare.
//
//   pnpm --dir web build
//   pnpm worker                       # http://127.0.0.1:8788, login household / changeme
//
// Environment: PORT, HOUSEHOLD_USER, HOUSEHOLD_PASSWORD, DATA_DIR (default data/worker, where
// the local bucket is kept between runs), DIST_DIR (default web/dist).
// The static-asset binding is simulated from DIST_DIR; Cloudflare's own asset serving and
// routing are only exercised by a real deployment.
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Miniflare, Response as WorkerResponse } from "miniflare";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

export type LocalWorkerOptions = {
  /** The built web app to serve as static assets. */
  distDirectory: string;
  user: string;
  password: string;
  /** Leave out for any free port. */
  port?: number;
  /** Where the local bucket is kept. Leave out for a bucket that lasts only as long as the worker. */
  dataDirectory?: string;
};

export async function bundleWorker() {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("./worker.ts", import.meta.url))],
    bundle: true,
    format: "esm",
    target: "es2022",
    write: false,
    logLevel: "silent",
  });
  return bundle.outputFiles[0].text;
}

export async function startLocalWorker({ distDirectory, user, password, port, dataDirectory }: LocalWorkerOptions) {
  const root = resolve(distDirectory);

  const worker = new Miniflare({
    modules: true,
    script: await bundleWorker(),
    compatibilityDate: "2026-01-01",
    host: "127.0.0.1",
    port,
    r2Buckets: ["Data"],
    ...(dataDirectory ? { r2Persist: resolve(dataDirectory) } : {}),
    bindings: { SST_RESOURCE_HouseholdPassword: JSON.stringify({ value: password }), HOUSEHOLD_USER: user },
    serviceBindings: {
      async ASSETS(request: { url: string }) {
        const { pathname } = new URL(request.url);
        const file = normalize(join(root, decodeURIComponent(pathname)));
        if (!file.startsWith(root + sep)) return new WorkerResponse("Not found", { status: 404 });
        try {
          const bytes = await readFile(file);
          return new WorkerResponse(bytes, {
            headers: { "Content-Type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream" },
          });
        } catch {
          return new WorkerResponse("Not found", { status: 404 });
        }
      },
    },
  });

  const url = await worker.ready;
  return { origin: url.origin, worker, stop: () => worker.dispose() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = fileURLToPath(new URL("../../", import.meta.url));
  const { origin } = await startLocalWorker({
    distDirectory: resolve(process.env.DIST_DIR || join(repository, "web/dist")),
    user: process.env.HOUSEHOLD_USER || "household",
    password: process.env.HOUSEHOLD_PASSWORD || "changeme",
    port: Number(process.env.PORT || 8788),
    dataDirectory: resolve(process.env.DATA_DIR || join(repository, "data/worker")),
  });
  console.log(`Recipe Picker Worker (local): ${origin}`);
}
