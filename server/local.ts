// Local API server: the shared handler on Node, with one directory as the database.
//
//   pnpm seed data/store.json   # once, to create the local household
//   pnpm api                    # http://127.0.0.1:8787, proxied by the web dev server
import http from "node:http";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { createFileStorage } from "./file-storage.ts";
import { createHandler } from "./handler.ts";

export type LocalServerOptions = {
  dataDirectory: string;
  user: string;
  password: string;
  now?: () => Date;
};

export function createLocalServer({ dataDirectory, user, password, now }: LocalServerOptions) {
  const handle = createHandler({ ...createFileStorage(dataDirectory), user, password, now });

  return http.createServer(async (incoming, outgoing) => {
    try {
      const headers = new Headers();
      for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
        headers.append(incoming.rawHeaders[index], incoming.rawHeaders[index + 1]);
      }
      const hasBody = incoming.method !== "GET" && incoming.method !== "HEAD";
      const request = new Request(`http://${incoming.headers.host ?? "localhost"}${incoming.url}`, {
        method: incoming.method,
        headers,
        body: hasBody ? (Readable.toWeb(incoming) as ReadableStream<Uint8Array>) : undefined,
        duplex: "half",
      } as RequestInit);

      const response = await handle(request);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(incoming.method === "HEAD" ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(error);
      if (!outgoing.headersSent) outgoing.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      outgoing.end("Bad request");
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT || 8787);
  const user = process.env.HOUSEHOLD_USER || "household";
  const loopback = host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (!process.env.HOUSEHOLD_PASSWORD && !loopback) {
    console.error("Set HOUSEHOLD_PASSWORD before listening beyond 127.0.0.1.");
    process.exit(1);
  }
  const password = process.env.HOUSEHOLD_PASSWORD || "changeme";
  const dataDirectory = resolve(process.env.DATA_DIR || "data");

  createLocalServer({ dataDirectory, user, password }).listen(port, host, () => {
    console.log(`Recipe Picker API: http://${host}:${port}`);
    console.log(`Login: ${user} / ${process.env.HOUSEHOLD_PASSWORD ? "(from HOUSEHOLD_PASSWORD)" : "changeme"}`);
    console.log(`Data:  ${dataDirectory} (create it with: pnpm seed data/store.json)`);
  });
}
