// Browser smoke test for a running Recipe Picker with its household API reachable at the same origin.
// Usage: node tools/smoke.mjs <url>   (CHROME_PATH overrides the browser binary;
//        CSP_NEGATIVE_CONTROL=1 injects an inline <style> to prove violations are detected)
//
// Locally: seed a throwaway household, then run the API and the built app against it:
//   DATA_DIR=$(mktemp -d); pnpm seed "$DATA_DIR/store.json"; DATA_DIR="$DATA_DIR" pnpm api
//   pnpm --dir web build && pnpm --dir web preview
// Against the Worker (`pnpm worker`, or a hosted site) set HOUSEHOLD_USER and HOUSEHOLD_PASSWORD so the
// browser can sign in; `vite preview` signs in through its proxy and needs neither.
// The plan-saving and recipe steps write to that household (each run saves one more week and leaves one
// archived recipe), so they run only against localhost unless SMOKE_WRITE=1. Never point them at a
// household whose plans matter.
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

const week = page.getByRole("region", { name: "Dinner plan for the week" });
const names = async () => week.locator("article h2").allTextContents();
const saveButton = page.getByRole("button", { name: "Save this week's plan" });
const lockedCount = () => week.getByRole("checkbox", { checked: true }).count();

// Work in the first week nobody has saved yet, so the script can be run again on the same household.
let weeksAhead = 0;
async function openUnsavedWeek() {
  await page.goto(url, { waitUntil: "networkidle" });
  await week.waitFor();
  for (let step = 0; step < weeksAhead; step += 1) await page.getByRole("button", { name: "Next week" }).click();
}
await openUnsavedWeek();
while (!(await saveButton.isVisible()) && weeksAhead < 60) {
  await page.getByRole("button", { name: "Next week" }).click();
  weeksAhead += 1;
}
ok(await saveButton.isVisible(), `found an unsaved week to plan (${weeksAhead} ahead)`);

ok((await week.getByRole("article").count()) === 7, "seven days shown, Monday to Sunday");
const first = await names();
const suggestions = await week.getByRole("checkbox").count();
ok(suggestions >= 3 && suggestions <= 4, `weeknights have suggested recipes (${suggestions})`);
ok(first.includes("Eat out"), "Friday starts as eating out");
const imgsLoaded = await page.$$eval("article img", (imgs) => imgs.every((i) => i.complete && i.naturalWidth > 0));
ok(imgsLoaded, "all card images loaded");
const lockedAtStart = await lockedCount();

// Keep the first suggestion that is not already kept, then shuffle the rest.
const keptDayName = await week
  .getByRole("article")
  .filter({ has: page.getByRole("checkbox", { checked: false }) })
  .first()
  .getAttribute("aria-label");
const keptDay = week.getByRole("article", { name: keptDayName });
const kept = await keptDay.locator("h2").textContent();
await keptDay.getByRole("checkbox").click();
await page.getByRole("button", { name: "Shuffle unlocked meals" }).click();
const second = await names();
ok(second.includes(kept) && (await keptDay.locator("h2").textContent()) === kept, `kept meal stays after shuffle (${kept})`);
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
  // Plan Friday's dinner out somewhere new, save the week, and see it survive a reload.
  const place = `Smoke Place ${Date.now()}`;
  await page.getByRole("button", { name: "Change dinner for Friday" }).click();
  const choices = page.getByRole("dialog", { name: "Friday dinner" });
  await choices.getByLabel("Somewhere new").fill(place);
  await choices.getByRole("button", { name: "Eat here" }).click();
  await choices.waitFor({ state: "detached" });
  ok((await names()).includes(place), "Friday shows the place chosen for eating out");
  const planned = await names();

  await saveButton.click();
  await page.getByText(/This plan is saved for the household/).waitFor();
  ok(!(await saveButton.isVisible()), "saving the plan replaces the draft controls");
  await openUnsavedWeek();
  ok((await names()).join() === planned.join(), "the saved plan survives a reload (saved to the household)");

  await page.getByRole("button", { name: "Change dinner for Thursday" }).click();
  const thursday = page.getByRole("dialog", { name: "Thursday dinner" });
  await thursday.getByRole("button", { name: "Nothing planned" }).click();
  await thursday.waitFor({ state: "detached" });
  await page.getByText("Saved", { exact: true }).waitFor();
  await openUnsavedWeek();
  ok((await names()).length === planned.length - 1, "a change to a saved week is saved straight away");

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: /Places we eat out/ }).click();
  const places = page.getByRole("dialog", { name: "Places we eat out" });
  ok(await places.getByText(place).isVisible(), "the new place was added to the household's list");
  await places.getByRole("button", { name: `Remove ${place}` }).click();
  await places.getByText(place).waitFor({ state: "detached" });
  await places.getByRole("button", { name: "Close places" }).click();
  await places.waitFor({ state: "detached" });
  // The week it planned is now saved, so later steps use the next one.
  weeksAhead += 1;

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
  console.log("SKIP plan-saving and recipe steps (not localhost; set SMOKE_WRITE=1 to run them)");
}
// A reload opens the week being planned again, so go forward to the unsaved week after it.
await openUnsavedWeek();
await week.getByRole("checkbox", { checked: false }).first().click();
await page.reload({ waitUntil: "networkidle" });
for (let step = 0; step < weeksAhead; step += 1) await page.getByRole("button", { name: "Next week" }).click();
ok((await lockedCount()) === lockedAtStart, "an explicit reload starts a fresh plan without the locks added");
ok((await week.getByRole("article").count()) === 7, "seven days after reload");

const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return r.active?.scriptURL; });
ok(Boolean(sw), `service worker active (${sw})`);
await page.reload({ waitUntil: "networkidle" }); // let SW control + cache runtime assets
const cacheKeys = await page.evaluate(async () => (await caches.keys()));
console.log("caches:", cacheKeys.join(", "));

await ctx.setOffline(true);
await page.reload({ waitUntil: "load" }).catch((e) => errors.push("offline reload: " + e.message));
await page.waitForTimeout(500);
ok((await week.getByRole("article").count()) === 7, "renders offline after reload");
ok(await page.getByText(/Offline — showing meals as of/).isVisible(), "offline notice shown");
ok(await page.getByRole("button", { name: /^Every /, disabled: true }).first().isVisible(), "household changes are disabled offline");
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
