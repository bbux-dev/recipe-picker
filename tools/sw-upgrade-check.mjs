// Checks that a browser with an older build installed (service worker and caches) upgrades
// safely when it next opens the new build at the same origin.
//
// Usage: node tools/sw-upgrade-check.mjs <old dist dir> <new dist dir>
//
// Needs the household API running (`pnpm api`, ideally on a throwaway DATA_DIR) and a Chrome
// binary (CHROME_PATH overrides the default). It serves each build in turn on PORT (default
// 4180) through `vite preview`, so the proxy and security headers match a normal preview.
// It reads the household but writes nothing to it.
//
// To get an old build: `git worktree add ../old <commit>`, then build its `web/` there.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const [oldDist, newDist] = process.argv.slice(2).map((path) => resolve(path));
if (!oldDist || !newDist || !existsSync(`${oldDist}/sw.js`) || !existsSync(`${newDist}/sw.js`)) {
  console.error("Usage: node tools/sw-upgrade-check.mjs <old dist dir> <new dist dir>  (both must contain sw.js)");
  process.exit(2);
}

const port = process.env.PORT ?? "4180";
const site = `http://localhost:${port}/`;
const web = fileURLToPath(new URL("../web/", import.meta.url));
const HOUSEHOLD_PATHS = ["/api/", "/media/"];

let server = null;

async function stop() {
  if (!server) return;
  const exited = new Promise((done) => server.once("exit", done));
  server.kill();
  await exited;
  server = null;
}

/** Serve one build on the shared origin, replacing whichever build was served before. */
async function serve(dist) {
  await stop();
  server = spawn(
    process.execPath,
    [`${web}node_modules/vite/bin/vite.js`, "preview", "--outDir", dist, "--port", port, "--strictPort"],
    { cwd: web, stdio: "ignore" },
  );
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (await fetch(site).then((response) => response.ok, () => false)) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`The preview server did not start on ${site}`);
}

let failed = false;
function check(ok, label) {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
  if (!ok) failed = true;
}

const workerState = (page) =>
  page.evaluate(async (householdPaths) => {
    const names = await caches.keys();
    const household = [];
    for (const name of names) {
      for (const request of await (await caches.open(name)).keys()) {
        const path = new URL(request.url).pathname;
        if (householdPaths.some((prefix) => path.startsWith(prefix))) household.push(`${name}:${path}`);
      }
    }
    const registration = await navigator.serviceWorker.getRegistration();
    return {
      names,
      household,
      controlled: Boolean(navigator.serviceWorker.controller),
      pending: Boolean(registration?.waiting || registration?.installing),
    };
  }, HOUSEHOLD_PATHS);

const cacheName = (dist) => readFileSync(`${dist}/sw.js`, "utf8").match(/recipe-picker-v\d+/)?.[0];
const [oldCache, newCache] = [cacheName(oldDist), cacheName(newDist)];

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });

  // An earlier visit installs the old build's worker and caches.
  await serve(oldDist);
  let page = await context.newPage();
  await page.goto(site);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 });
  const before = await workerState(page);
  check(before.names.includes(oldCache), `old build installed its worker (${before.names.join(", ")})`);
  await page.close();

  // The release: the same origin now serves the new build.
  await serve(newDist);
  page = await context.newPage();
  const household = [];
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (HOUSEHOLD_PATHS.some((prefix) => path.startsWith(prefix))) {
      household.push({ path, viaWorker: response.fromServiceWorker(), status: response.status() });
    }
  });
  const errors = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(String(error)));

  await page.goto(site);
  // The new app shows one card per day of the week.
  await page.waitForSelector("article", { timeout: 15000 }).catch(() => {});
  const cards = (await page.$$("article")).length;
  check(cards === 7, `the new app shows the week on its first visit after the release (${cards} days)`);
  check(
    household.length > 0 && household.every((entry) => !entry.viaWorker),
    `household requests did not pass through a worker ${JSON.stringify(household)}`,
  );

  await page
    .waitForFunction(async (name) => (await caches.keys()).join() === name, newCache, { timeout: 10000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
  const after = await workerState(page);
  check(after.names.join() === newCache, `only the new cache remains (${after.names.join(", ")})`);
  check(after.household.length === 0, `no household data is in a worker cache ${JSON.stringify(after.household)}`);
  check(after.controlled && !after.pending, "the new worker is in control with nothing waiting");
  check(errors.length === 0, `no console errors during the upgrade ${JSON.stringify(errors.slice(0, 3))}`);

  // Straight after the upgrade, with no second online load, the app must still open offline.
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector("article", { timeout: 10000 }).catch(() => {});
  check((await page.$$("article")).length === 7, "the upgraded app opens offline straight away");
  check(await page.getByText(/Offline — showing meals/).isVisible(), "and says it is showing an offline copy");
  await context.setOffline(false);
} finally {
  await browser.close();
  await stop();
}

process.exit(failed ? 1 : 0);
