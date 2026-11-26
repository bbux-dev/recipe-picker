// Browser smoke test for a running Recipe Picker with its household API reachable at the same origin.
// Usage: node tools/smoke.mjs <url>   (CHROME_PATH overrides the browser binary;
//        CSP_NEGATIVE_CONTROL=1 injects an inline <style> to prove violations are detected)
//
// Locally: seed a throwaway household, then run the API and the built app against it:
//   DATA_DIR=$(mktemp -d); pnpm seed "$DATA_DIR/store.json"; DATA_DIR="$DATA_DIR" pnpm api
//   pnpm --dir web build && pnpm --dir web preview
// Against the Worker (`pnpm worker`, or a hosted site) set HOUSEHOLD_USER and HOUSEHOLD_PASSWORD so the
// browser can sign in; `vite preview` signs in through its proxy and needs neither.
// The cooking-record and recipe steps write to that household, so they run only against localhost
// unless SMOKE_WRITE=1. Never point them at a household whose history matters.
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
const url = process.argv[2];
if (!url) throw new Error("Usage: node tools/smoke.mjs <url>");
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome" });
// A deployment behind the household login: answer its sign-in prompt with these, as a person would.
const login = process.env.HOUSEHOLD_PASSWORD
  ? { username: process.env.HOUSEHOLD_USER ?? "household", password: process.env.HOUSEHOLD_PASSWORD }
  : undefined;
const ctx = await browser.newContext(login ? { httpCredentials: login } : {});
await ctx.addInitScript(() => {
  window.__cspViolations = [];
  document.addEventListener("securitypolicyviolation", (e) => window.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
});
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error" || /Content Security Policy/i.test(m.text())) errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
const ok = (c, msg) => { console.log(`${c ? "PASS" : "FAIL"} ${msg}`); if (!c) process.exitCode = 1; };

await page.goto(url, { waitUntil: "networkidle" });
const names = async () => page.locator("article h2").allTextContents();
const first = await names();
ok(first.length === 4, `4 meal cards rendered (${first.length})`);
const imgsLoaded = await page.$$eval("article img", (imgs) => imgs.every((i) => i.complete && i.naturalWidth > 0));
ok(imgsLoaded, "all card images loaded");

await page.getByRole("checkbox").first().click();
const locked = first[0];
await page.getByRole("button", { name: /shuffle|refresh|new/i }).first().click();
const second = await names();
ok(second[0] === locked, `locked meal kept after shuffle (${locked})`);
ok(second.join() !== first.join(), "shuffle changed unlocked meals");

await page.getByRole("button", { name: "Open menu" }).click();
await page.getByRole("menuitem", { name: /View All/ }).click();
const dialog = page.getByRole("dialog", { name: "All meals" });
await dialog.waitFor();
await page.waitForLoadState("networkidle");
const catalogCount = await dialog.locator("img").count();
ok(catalogCount > 4, `all-meals dialog lists the catalog (${catalogCount})`);
const catalogImagesLoaded = await dialog.locator("img").evaluateAll((imgs) =>
  imgs.every((i) => i.loading === "lazy" || (i.complete && i.naturalWidth > 0)),
);
ok(catalogImagesLoaded, "catalog images load");
await page.getByRole("button", { name: "Close all meals" }).click();
await dialog.waitFor({ state: "detached" });
ok((await names()).join() === second.join(), "closing the dialog keeps the plan");

const canWrite = process.env.SMOKE_WRITE === "1" || ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (canWrite) {
  const historyCount = async () => {
    await page.getByRole("button", { name: "Open menu" }).click();
    const text = await page.getByRole("menuitem", { name: /Cooking history/ }).textContent();
    await page.keyboard.press("Escape");
    return Number(text.match(/\d+/)?.[0]);
  };
  const before = await historyCount();
  const cookedName = second[1];
  await page.getByRole("button", { name: `Cooked this: ${cookedName}` }).click();
  const cookedDialog = page.getByRole("dialog", { name: "Cooked this" });
  await cookedDialog.getByRole("button", { name: "Save to history" }).click();
  await cookedDialog.waitFor({ state: "detached" });
  await page.getByText("Saved", { exact: true }).waitFor();
  const cookedCard = page.locator("article", { has: page.getByRole("heading", { name: cookedName, exact: true }) });
  ok(await cookedCard.getByText("Cooked today").isVisible(), `recorded ${cookedName} as cooked today`);
  ok((await names()).join() === second.join(), "recording a meal keeps the suggestions in place");

  await page.reload({ waitUntil: "networkidle" });
  ok((await historyCount()) === before + 1, "cooking record survives a reload (saved to the household)");

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: /Cooking history/ }).click();
  const history = page.getByRole("dialog", { name: "Cooking history" });
  await history.getByRole("button", { name: new RegExp(`^Remove ${cookedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},`) }).first().click();
  await history.getByText(/^Removed /).waitFor();
  await history.getByRole("button", { name: "Close cooking history" }).click();
  await history.waitFor({ state: "detached" });
  ok((await historyCount()) === before, "removing the record restores the earlier history");

  // Add a recipe with a photo, find it, then archive it. Each run leaves one archived recipe behind.
  const recipeName = `Smoke test ${Date.now()}`;
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: /Add recipe/ }).click();
  const recipeForm = page.getByRole("dialog", { name: "Add recipe" });
  await recipeForm.getByLabel("Recipe name").fill(recipeName);
  await recipeForm.getByLabel("Choose a photo").setInputFiles(fileURLToPath(new URL("../web/public/assets/tacos.webp", import.meta.url)));
  const previewed = await page
    .waitForFunction(() => {
      const preview = document.querySelector("img[alt='Recipe photo']");
      return preview?.complete && preview.naturalWidth > 0;
    }, null, { timeout: 5000 })
    .then(() => true, () => false);
  ok(previewed, "a chosen photo previews before it is uploaded");
  await recipeForm.getByRole("button", { name: "Save recipe" }).click();
  await recipeForm.waitFor({ state: "detached" });

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: /View All/ }).click();
  const meals = page.getByRole("dialog", { name: "All meals" });
  await meals.getByLabel("Search recipes").fill(recipeName);
  const added = meals.getByRole("article");
  ok((await added.count()) === 1, "the new recipe is found by searching the catalog");
  const photo = await added
    .locator("img")
    .evaluate(async (image) => {
      await image.decode().catch(() => undefined);
      return { path: new URL(image.src).pathname, loaded: image.naturalWidth > 0 };
    })
    .catch(() => ({ path: "", loaded: false }));
  ok(photo.loaded && /^\/media\/[0-9a-f]{32}\.webp$/.test(photo.path), `its uploaded photo is served (${photo.path})`);

  await meals.getByRole("button", { name: `Edit ${recipeName}` }).click();
  await page.getByRole("dialog", { name: "Edit recipe" }).getByRole("button", { name: "Archive recipe" }).click();
  await page.getByRole("dialog", { name: "Edit recipe" }).waitFor({ state: "detached" });
  await meals.getByText("No matching recipes.").waitFor();
  ok(await meals.getByRole("button", { name: `Restore ${recipeName}` }).isVisible(), "archiving removes it from the catalog and offers a restore");
  await page.getByRole("button", { name: "Close all meals" }).click();
  await meals.waitFor({ state: "detached" });
} else {
  console.log("SKIP cooking-record and recipe steps (not localhost; set SMOKE_WRITE=1 to run them)");
  await page.reload({ waitUntil: "networkidle" });
}
ok((await page.getByRole("checkbox", { checked: true }).count()) === 0, "an explicit reload starts a fresh plan without locks");
ok((await names()).length === 4, "4 meal cards after reload");

const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return r.active?.scriptURL; });
ok(Boolean(sw), `service worker active (${sw})`);
await page.reload({ waitUntil: "networkidle" }); // let SW control + cache runtime assets
const cacheKeys = await page.evaluate(async () => (await caches.keys()));
console.log("caches:", cacheKeys.join(", "));

await ctx.setOffline(true);
await page.reload({ waitUntil: "load" }).catch((e) => errors.push("offline reload: " + e.message));
await page.waitForTimeout(500);
ok((await names()).length === 4, "renders offline after reload");
ok(await page.getByText(/Offline — showing meals as of/).isVisible(), "offline notice shown");
ok(await page.getByRole("button", { name: /^Cooked this:/ }).first().isDisabled(), "recording is disabled offline");
const cachedApi = await page.evaluate(async () => {
  const hits = [];
  for (const key of await caches.keys()) {
    for (const request of await (await caches.open(key)).keys()) {
      if (/\/(api|media)\//.test(new URL(request.url).pathname)) hits.push(request.url);
    }
  }
  return hits;
});
ok(cachedApi.length === 0, `service worker cached no household data${cachedApi.length ? ": " + cachedApi.join(", ") : ""}`);
await ctx.setOffline(false);

const violations = await page.evaluate(() => window.__cspViolations);
ok(violations.length === 0, `no CSP violation events${violations.length ? ": " + violations.join(", ") : ""}`);
if (process.env.CSP_NEGATIVE_CONTROL) {
  await page.evaluate(() => { const s = document.createElement("style"); s.textContent = "body{}"; document.head.append(s); });
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => window.__cspViolations.length);
  ok(after > 0, `negative control: injected inline <style> is reported (${after})`);
}
const offlineNoise = /ERR_INTERNET_DISCONNECTED|Failed to load resource/;
const real = errors.filter((e) => !offlineNoise.test(e));
ok(real.length === 0, `no console/CSP errors${real.length ? ":\n  " + real.join("\n  ") : ""}`);
await browser.close();
