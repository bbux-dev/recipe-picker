// Operator tools for a running Recipe Picker (local or hosted), working only through its API.
//
//   MEALPICKER_ORIGIN=https://… HOUSEHOLD_USER=… HOUSEHOLD_PASSWORD=… pnpm hosted <command>
//
//   verify [dist dir]      check the login wall, public files, headers, and (with a login) the data
//   import <store.json>    create the household from a seed or export; refuses if one exists
//   export <directory>     save store.json and every uploaded photo a recipe refers to
//   restore <store.json>   replace the household with a saved document, as a new revision
//
// The password is read from the environment, never from arguments, so it stays out of shell
// history and process lists. Nothing here deploys or changes infrastructure.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { REQUEST_HEADER, REQUEST_HEADER_VALUE, sameStoreContent, type ApiErrorBody } from "../shared/api.ts";
import type { Store } from "../shared/types.ts";
import { validateStore } from "../shared/validation.ts";
import { SECURITY_HEADERS } from "../web/security-headers.ts";

export type Target = {
  /** Such as `https://mealpicker.bxtn.dev`, without a trailing slash. */
  origin: string;
  user?: string;
  password?: string;
  fetcher?: typeof fetch;
};

export class OperatorError extends Error {}

const MEDIA_PATH = /^\/media\/[a-f0-9]{32}\.webp$/;
const PUBLIC_FILES = ["/sw.js", "/manifest.webmanifest", "/favicon.svg", "/icon-192.png", "/icon-512.png"];

function client({ origin, user, password, fetcher = fetch }: Target) {
  const authorization =
    user !== undefined && password !== undefined
      ? { Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` }
      : undefined;
  const base = origin.replace(/\/$/, "");
  return {
    hasLogin: authorization !== undefined,
    /** `anonymous` leaves the login out, to check what a stranger would get. */
    request(path: string, init: RequestInit & { anonymous?: boolean } = {}) {
      const { anonymous, headers, ...rest } = init;
      return fetcher(`${base}${path}`, {
        redirect: "manual",
        signal: AbortSignal.timeout(30_000),
        ...rest,
        headers: { ...(anonymous ? {} : authorization), ...(headers as Record<string, string>) },
      });
    },
    write(path: string, method: string, body: string, contentType: string) {
      return this.request(path, {
        method,
        body,
        headers: { "Content-Type": contentType, [REQUEST_HEADER]: REQUEST_HEADER_VALUE, Origin: base },
      });
    },
  };
}

async function problem(response: Response) {
  const body = (await response.json().catch(() => ({}))) as Partial<ApiErrorBody>;
  const details = body.details?.length ? ` ${body.details.join(" ")}` : "";
  return `HTTP ${response.status}${body.error ? `: ${body.error}` : ""}${details}`;
}

/** The household, or `null` when none has been created. Anything else is an error. */
async function readHousehold(api: ReturnType<typeof client>): Promise<Store | null> {
  const response = await api.request("/api/store");
  if (response.status === 404 && ((await response.clone().json().catch(() => ({}))) as ApiErrorBody).code === "uninitialized") {
    return null;
  }
  if (response.status === 401) throw new OperatorError("The login was refused. Check HOUSEHOLD_USER and HOUSEHOLD_PASSWORD.");
  if (!response.ok) throw new OperatorError(`Could not read the household. ${await problem(response)}`);
  const validation = validateStore(await response.json(), { now: null });
  if (!validation.ok) throw new OperatorError(`The household data is not valid: ${validation.errors.join(" ")}`);
  return validation.store;
}

function checkedDocument(document: unknown): Store {
  const validation = validateStore(document, { now: new Date() });
  if (!validation.ok) throw new OperatorError(`That file is not a valid household document:\n  ${validation.errors.join("\n  ")}`);
  return validation.store;
}

const mediaPaths = (store: Store) =>
  [...new Set(store.recipes.map((recipe) => recipe.image).filter((image): image is string => MEDIA_PATH.test(image ?? "")))];

/**
 * Create the household from a seed or exported document. Only ever fills an empty
 * deployment: an existing household is never replaced, whatever its content.
 */
export async function importHousehold(target: Target, document: unknown) {
  const api = client(target);
  const store = checkedDocument(document);
  const existing = await readHousehold(api);
  if (existing) {
    throw new OperatorError(
      `A household already exists there (revision ${existing.rev}, ${existing.recipes.length} recipes). Nothing was changed. Use restore to replace it deliberately.`,
    );
  }

  const response = await api.write("/api/store", "PUT", JSON.stringify({ ...store, rev: 0 }), "application/json");
  if (!response.ok) throw new OperatorError(`The import was refused. ${await problem(response)}`);

  const created = await readHousehold(api);
  if (!created || !sameStoreContent(created, store)) {
    throw new OperatorError("The household was created, but what is stored does not match the file. Investigate before using it.");
  }
  return { rev: created.rev, recipes: created.recipes.length, preparations: created.preparations.length };
}

/**
 * Save the household document and the uploaded photos its recipes refer to. Photos that
 * shipped with the app (`/assets/…`) are in the repository, and revision backups stay in
 * the bucket; neither is copied here.
 */
export async function exportHousehold(target: Target, directory: string) {
  const api = client(target);
  const storePath = join(directory, "store.json");
  if (existsSync(storePath)) throw new OperatorError(`${storePath} already exists; choose an empty directory.`);
  const store = await readHousehold(api);
  if (!store) throw new OperatorError("There is no household to export yet.");

  await mkdir(join(directory, "media"), { recursive: true });
  const missing: string[] = [];
  const photos = mediaPaths(store);
  for (const path of photos) {
    const response = await api.request(path);
    if (!response.ok) {
      missing.push(path);
      continue;
    }
    await writeFile(join(directory, path.slice(1)), new Uint8Array(await response.arrayBuffer()), { flag: "wx" });
  }
  await writeFile(storePath, `${JSON.stringify(store, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  return { rev: store.rev, recipes: store.recipes.length, preparations: store.preparations.length, photos: photos.length - missing.length, missing };
}

/**
 * Replace the household with a saved document. It is submitted at the current revision, so
 * it becomes the next revision, the replaced one is backed up first, and any open app
 * sees a conflict instead of silently continuing from old data.
 */
export async function restoreHousehold(target: Target, document: unknown, { allowMissingPhotos = false } = {}) {
  const api = client(target);
  const store = checkedDocument(document);
  const current = await readHousehold(api);
  if (!current) throw new OperatorError("There is no household to restore over. Use import for an empty deployment.");

  const missing: string[] = [];
  for (const path of mediaPaths(store)) {
    if (!(await api.request(path, { method: "HEAD" })).ok) missing.push(path);
  }
  if (missing.length > 0 && !allowMissingPhotos) {
    throw new OperatorError(
      `These uploaded photos are not on the server, so recipes would show without them:\n  ${missing.join("\n  ")}\nNothing was changed. Copy them into the bucket's media/ folder first, or pass --allow-missing-photos.`,
    );
  }

  const response = await api.write("/api/store", "PUT", JSON.stringify({ ...store, rev: current.rev }), "application/json");
  if (response.status === 409) throw new OperatorError("The household changed while restoring. Nothing was replaced; run restore again.");
  if (!response.ok) throw new OperatorError(`The restore was refused. ${await problem(response)}`);
  return { replacedRev: current.rev, rev: current.rev + 1, recipes: store.recipes.length, preparations: store.preparations.length, missing };
}

export type Check = { ok: boolean; label: string };

/**
 * Check a running deployment from the outside. Without a login it checks what a stranger
 * gets; with one it also checks the page and the data. `distDirectory`, when given, must be
 * the build that was deployed: served files are compared with it byte for byte.
 */
export async function verifyDeployment(target: Target, distDirectory?: string): Promise<Check[]> {
  const api = client(target);
  const checks: Check[] = [];
  const check = (ok: boolean, label: string) => void checks.push({ ok, label });
  const origin = new URL(target.origin);
  const local = ["localhost", "127.0.0.1"].includes(origin.hostname);

  for (const path of ["/", "/index.html", "/api/store", "/api/unknown", "/media/00000000000000000000000000000000.webp"]) {
    const response = await api.request(path, { anonymous: true });
    check(response.status === 401 && /^Basic/.test(response.headers.get("www-authenticate") ?? ""), `${path} asks for the login (${response.status})`);
    check(/no-store/.test(response.headers.get("cache-control") ?? ""), `${path} refusal is not cacheable`);
  }
  const write = await api.request("/api/store", {
    anonymous: true,
    method: "PUT",
    body: "{}",
    headers: { "Content-Type": "application/json", [REQUEST_HEADER]: REQUEST_HEADER_VALUE },
  });
  check(write.status === 401, `saving without a login is refused (${write.status})`);

  const home = await api.request("/", { anonymous: true });
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    check(home.headers.get(name) === value, `${name} header is set`);
  }

  // The files a browser fetches without credentials, plus the app's own scripts and styles.
  const publicFiles = [...PUBLIC_FILES];
  if (distDirectory) {
    const page = await readFile(join(distDirectory, "index.html"), "utf8");
    publicFiles.push(...[...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]));
  }
  for (const path of publicFiles) {
    const response = await api.request(path, { anonymous: true });
    check(response.status === 200, `${path} is served without a login (${response.status})`);
    if (distDirectory && response.ok) {
      const expected = await readFile(join(distDirectory, path)).catch(() => null);
      const same = expected !== null && Buffer.from(await response.arrayBuffer()).equals(expected);
      check(same, `${path} matches the build`);
    }
  }

  if (origin.protocol === "https:" && !local) {
    const plain = await (target.fetcher ?? fetch)(`http://${origin.host}/`, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
    check([301, 308].includes(plain.status) && plain.headers.get("location") === `https://${origin.host}/`, `plain HTTP redirects to HTTPS (${plain.status})`);
  }

  if (!api.hasLogin) {
    check(true, "SKIPPED signed-in checks: set HOUSEHOLD_USER and HOUSEHOLD_PASSWORD to run them");
    return checks;
  }

  const page = await api.request("/");
  check(page.status === 200 && /text\/html/.test(page.headers.get("content-type") ?? ""), `the page opens after login (${page.status})`);
  if (distDirectory && page.ok) {
    check((await page.text()) === (await readFile(join(distDirectory, "index.html"), "utf8")), "the page matches the build");
  }
  const unknown = await api.request("/api/unknown");
  check(unknown.status === 404 && /application\/json/.test(unknown.headers.get("content-type") ?? ""), `unknown API paths answer with a JSON error, not the page (${unknown.status})`);

  let store: Store | null = null;
  try {
    store = await readHousehold(api);
    check(true, store ? `household loads: revision ${store.rev}, ${store.recipes.length} recipes, ${store.preparations.length} cooking records` : "no household yet (import one)");
  } catch (error) {
    check(false, `household loads: ${(error as Error).message}`);
  }
  if (store) {
    const images = [...new Set(store.recipes.map((recipe) => recipe.image).filter((image): image is string => Boolean(image)))];
    const broken: string[] = [];
    for (const path of images) {
      const response = await api.request(path, { method: "HEAD" });
      if (!response.ok || !/^image\//.test(response.headers.get("content-type") ?? "")) broken.push(path);
    }
    check(broken.length === 0, `all ${images.length} recipe photos are served${broken.length ? ` (missing: ${broken.join(", ")})` : ""}`);
  }
  return checks;
}

async function main([command, argument, ...flags]: string[]) {
  const origin = process.env.MEALPICKER_ORIGIN;
  if (!origin) throw new OperatorError("Set MEALPICKER_ORIGIN, for example https://mealpicker.bxtn.dev or http://127.0.0.1:8788.");
  const target: Target = { origin, user: process.env.HOUSEHOLD_USER, password: process.env.HOUSEHOLD_PASSWORD };
  const needsLogin = () => {
    if (target.user === undefined || target.password === undefined) throw new OperatorError("Set HOUSEHOLD_USER and HOUSEHOLD_PASSWORD.");
  };
  const document = async () => {
    if (!argument) throw new OperatorError(`Usage: pnpm hosted ${command} <store.json>`);
    return JSON.parse(await readFile(resolve(argument), "utf8")) as unknown;
  };

  if (command === "verify") {
    const dist = argument ? resolve(argument) : fileURLToPath(new URL("../web/dist", import.meta.url));
    const checks = await verifyDeployment(target, existsSync(join(dist, "index.html")) ? dist : undefined);
    for (const { ok, label } of checks) console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
    if (checks.some(({ ok }) => !ok)) process.exitCode = 1;
    else console.log(`Verified ${origin}`);
  } else if (command === "import") {
    needsLogin();
    const result = await importHousehold(target, await document());
    console.log(`Created the household at ${origin}: revision ${result.rev}, ${result.recipes} recipes, ${result.preparations} cooking records.`);
  } else if (command === "export") {
    needsLogin();
    if (!argument) throw new OperatorError("Usage: pnpm hosted export <directory>");
    const result = await exportHousehold(target, resolve(argument));
    console.log(`Exported revision ${result.rev}: ${result.recipes} recipes, ${result.preparations} cooking records, ${result.photos} uploaded photos to ${resolve(argument)}`);
    if (result.missing.length > 0) {
      console.error(`These photos could not be downloaded:\n  ${result.missing.join("\n  ")}`);
      process.exitCode = 1;
    }
  } else if (command === "restore") {
    needsLogin();
    const result = await restoreHousehold(target, await document(), { allowMissingPhotos: flags.includes("--allow-missing-photos") });
    console.log(`Replaced revision ${result.replacedRev} with the file's contents as revision ${result.rev} (${result.recipes} recipes, ${result.preparations} cooking records). The replaced revision is in backups/.`);
  } else {
    throw new OperatorError("Usage: pnpm hosted <verify [dist] | import <store.json> | export <directory> | restore <store.json> [--allow-missing-photos]>");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    // Operator errors are written to be read; anything else keeps its stack for debugging.
    console.error(error instanceof OperatorError ? error.message : error);
    process.exitCode = 1;
  });
}
