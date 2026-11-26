# Recipe Picker: cooking history and Cloudflare migration

Status: Phases 1–5 implemented locally (shared model, API with local storage, store client, weekly dinner plans that replaced **Cooked this**, dinner history, history-aware suggestions, in-app recipe editor with photo upload, export, device clearing, verified v3 service-worker upgrade). Phase 6 (Cloudflare release preparation) is implemented and tested locally but nothing is deployed; `infra/cloudflare/sst.config.ts` has never been applied. Phase 7 is the operator-run release, described in `infra/cloudflare/README.md`. No infrastructure changes made; this branch needs the API and is not deployable to the static AWS site.
Date: 2026-11-17.
Inspected checkouts: `recipe-picker` at `9638867`; `../trip-planner` at `85abfb8`.

## Recommendation

Keep the React/Vite PWA and move its hosting to a Cloudflare Worker with static assets. Store the recipe catalog, cooking history, and household settings in one versioned JSON document in a private R2 bucket. Adapt the storage and deployment patterns from `trip-planner`, while retaining this app's TypeScript, components, and meal selection logic.

The first release should let someone:

1. Open the app on a phone, get four suggestions, and keep/shuffle individual picks.
2. Tap **Cooked this**, accept today's date or choose an earlier date, and save a preparation record.
3. See recent preparations and correct or remove an accidental record.
4. Get suggestions that favor meals the household has not cooked recently.
5. Add or edit a recipe from the deployed app, with an optional photo and source link, without a Git commit or redeploy.

Start with one household and one shared login. Keep suggestion slots and locks on each device; share the catalog and actual cooking history across devices. Shared weekly schedules, separate user accounts, grocery lists, automatic URL extraction, and offline write synchronization can follow if needed.

## What exists today

| Area | Evidence in this repository | Migration implication |
| --- | --- | --- |
| Frontend | `web/package.json`, `web/src/main.tsx`: React 19, Vite, TypeScript, Tailwind, Radix | Retain the frontend; no framework rewrite needed. |
| Catalog | `web/data/meals.json`: 44 entries with name, ethnicity/cuisine, difficulty, image, dislikes, and optional season | This becomes initial seed data, rather than the live database. There are no ingredients, instructions, source links, or preparation records today. |
| Identity | `web/data/meals.ts` derives IDs from names at startup | Persist IDs before introducing history. Renaming a recipe must not change its identity. Current derived IDs are unique across all 44 entries. |
| Suggestions | `web/lib/meal-selection.ts` shuffles and enforces cuisine, hard-meal, and disliked-meal limits | Add history as an input to this pure function. Keep existing constraints and injected randomness for tests. |
| Browser state | `web/components/meal-planner.tsx`: `recipe-picker-plan-v1`, one-hour TTL, explicitly cleared on reload | This cache is temporary UI state. It is neither cooking history nor a durable shared plan. Do not infer that a locked or displayed meal was prepared. |
| Recipe editing | `admin/` is a separate loopback-only Vite app; its Node API edits catalog files and saves images in `web/public/assets/` | Reuse editor behavior and image preparation, but replace the filesystem API. Hosting its current bundle would not host that API. |
| Recipe identity in editor | `admin/server/catalog.ts` finds originals by name and physically removes recipes | Change editing to IDs and archive recipes so history remains valid. |
| Offline | `web/public/sw.js` caches same-origin GETs, using network-first navigation and stale-while-revalidate for other requests | Add explicit exclusions for APIs and authentication failures before introducing a backend. |
| Hosting | Root `sst.config.ts`: AWS SST state, private S3, CloudFront, Cloudflare DNS, protected `prod` | Cloudflare hosting needs a deliberate stack/domain transition, not just replacing `home: "aws"`. |
| Existing deployment policy | `.planning/notes/sst-aws-hosting-plan.md` assigns cloud-changing commands to Brian and gates their costs | Local implementation can proceed independently. Production provisioning, DNS changes, and eventual AWS retirement remain separate operator steps. |

The earlier AWS hosting plan contains historical descriptions of older tooling. The source files above are the baseline for this proposal.

## Options considered

| Option | Benefits | Costs and limits | Recommendation |
| --- | --- | --- | --- |
| Add history only in browser storage | Smallest initial change; no backend | History and new recipes differ between phones; device storage loss loses data; no shared backups | Useful only for a throwaway interaction prototype. |
| Keep AWS hosting and add an API/database | Preserves hosting; can meet the product goals | Introduces additional backend infrastructure and deployment patterns instead of reusing the sibling | Viable if keeping AWS is a priority. |
| Worker + JSON in R2 | Matches the sibling, portable JSON backups, simple household data model | Whole-document reads/writes; revision conflicts must be visible; images need separate handling | **Recommended for this app's present scale.** |
| Worker + D1 | SQL queries and transactional updates if the product grows | More schema/migration work than the current requirements justify | Revisit if concurrent editing, document size, or reporting becomes cumbersome. |

The R2 choice is an engineering judgment based on the current 44-recipe catalog and expected household traffic. It does not depend on a claim that R2 provides database transactions across objects.

## What to adapt from trip-planner

| Sibling source | Useful pattern | Adaptation here |
| --- | --- | --- |
| `infra/handler.js` | Backend built on web-standard Request/Response, injected storage, runtime validation, protected writes | Implement a TypeScript handler for recipes/history; omit trips, sharing, and Maps features. |
| `server.mjs` | The same handler runs locally against a file, with temporary-file + rename writes | Provide a local API server and Vite proxy, with ignored `data/store.json` and `data/media/`. Serialize local writes within one server process. |
| `infra/worker.js` | Worker entry connects assets, credentials, and an R2 binding | Bind this app's own bucket and secret; never use the trip database or credentials. |
| `infra/handler.js::r2Storage` | JSON document, revision checks, ETag-conditional overwrites, backup snapshots | Add a conditional creation guard and clearer backup-failure behavior, described below. |
| `site/admin/store.js` | One in-flight save, queued edits, visible error/retry, paused saving on conflict | Adapt into a React-facing store client. Preserve drafts on failure; no silent overwrite or reload. |
| `site/validation.js` | Validate loaded, imported, and saved documents at runtime | Share TypeScript types and runtime validators between the client and backend. Types alone do not validate JSON. |
| `sst.config.ts`, `scripts/`, `docs/DEPLOYMENT.md` | Cloudflare-only SST, retained bucket, secret, preflight, hosted verification | Use a separate app/state namespace and explicit cutover instructions for this existing AWS deployment. |

Two sibling details need improvement when adapting the design:

- Its R2 adapter uses an ETag condition when overwriting an existing object, but leaves the first write unconditional when the object is missing. Two independent Workers can both observe an empty bucket. Initialization must use create-only conditional storage, and a test must race two initial saves.
- Its backup write happens after the main write. A failed backup can make the request fail even though the main document was saved. Distinguish a committed save from backup trouble so retrying does not duplicate a preparation record.

The sibling's in-memory promise chain helps its local server; it cannot serialize different Cloudflare invocations. R2's conditional write must enforce correctness across invocations. Cloudflare documents atomic conditional writes and strong consistency in its [R2 consistency model](https://developers.cloudflare.com/r2/reference/consistency/).

## Data model and ownership

Use `Recipe` for a catalog entry and `Preparation` for one actual cooking occurrence. Suggestions and locks are separate UI state. A recipe can have any number of preparation records, including multiple legitimate occurrences on one date.

Illustrative contract; finalize field limits with the shared validator:

```ts
type Recipe = {
  id: string;
  name: string;
  cuisine: string;
  difficulty: "easy" | "medium" | "hard";
  dislikedBy: string[];
  seasonal?: string;
  image?: string;                 // same-origin asset or media path
  sourceUrl?: string;             // http(s) link; no server-side URL fetch in v1
  ingredients?: string[];
  instructions?: string;
  notes?: string;
  archivedAt?: string;            // UTC timestamp
};

type Preparation = {
  id: string;                     // UUID retained across retries
  recipeId: string;
  recipeNameAtTime: string;       // preserves the label after a rename
  preparedOn: string;             // valid YYYY-MM-DD in household calendar
  recordedAt: string;             // UTC timestamp
  notes?: string;
};

type Store = {
  schemaVersion: 1;
  rev: number;                    // storage concurrency, separate from schema version
  settings: {
    timeZone: string;             // proposed default America/Los_Angeles
    repeatCooldownDays: number;   // proposed default 7
  };
  recipes: Recipe[];
  preparations: Preparation[];
};
```

Persist existing slug IDs as literal strings during migration so current cached meal references can still resolve. Generate UUIDs for newly created recipes. Both are opaque string IDs; no consumer may recompute one from a name. Duplicate names get a helpful validation message, but uniqueness of the ID is the integrity rule.

Convert `ethnicity` to `cuisine` and `disliked_by` to `dislikedBy` in the seed conversion. Resolve legacy `.png` and `.png.png` references to the actual WebP files using the current loader's behavior and verify every file exists. Keep the original catalog as an import fixture. Start preparation history empty; neither Git history nor cached suggestions establish that a meal was cooked.

Derive last-prepared dates and counts from preparations instead of storing redundant counters on recipes. Archive instead of deleting recipes. Archived recipes remain readable in history but leave the suggestion pool and ordinary catalog view. Restoring one keeps its ID and history.

Validate schema version, unique IDs, preparation references, real calendar dates, timestamps, field lengths, settings ranges, and allowed URL/image paths. Reject future preparation dates relative to the configured household date; future dinners belong in a later scheduling feature. Preserve existing `seasonal` metadata without inventing new seasonal rules in this release.

## State and API design

R2 is the shared source of truth. A small store client plus React context/reducer is sufficient; introduce a state library only if implementation demonstrates a need. Keep selection and history calculations framework-independent.

Suggested layout:

```text
shared/                 Store/Recipe/Preparation types, validation, date helpers
server/                 Request/Response API handler, file and R2 adapters
infra/cloudflare/       Separate SST config and Worker entry
tools/                  Seed conversion, checks, deployment/recovery helpers
web/lib/                Store client, history selectors, meal selection
web/hooks/              React store binding; existing model-context tools
web/components/         Planner, history, recipe catalog/editor
data/                   Ignored local database and uploaded media
```

Start with a narrow API like the sibling:

| Endpoint | Purpose |
| --- | --- |
| `GET /api/store` | Return the authenticated household document, including `rev`. |
| `PUT /api/store` | Validate and conditionally replace the document at the submitted revision; return the committed revision. Also serves a reviewed JSON import. |
| `POST /api/images` | Validate and store one WebP, returning an immutable `/media/<id>.webp` path. |
| `GET /media/<id>.webp` | Serve uploaded media from private R2 through the Worker. |

Whole-document saving minimizes initial code and follows `trip-planner`. All writes use the same store client. Later, command endpoints such as `POST /api/preparations` can reduce conflicts without changing the document format.

Save protocol:

1. Load and validate the current document. Create a local draft with its base revision.
2. Serialize saves on the client; keep subsequent edits while a save is pending.
3. The server loads current JSON and its R2 ETag. Reject a stale `rev` with `409` and the latest document.
4. Increment the revision server-side and write with an ETag condition. Missing objects require a create-only condition, such as an `If-None-Match: *` condition through the Workers API; confirm behavior with the selected runtime.
5. A failed storage condition also returns `409`. An in-memory mutex is not the cloud correctness mechanism. The [Workers R2 API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) supports conditional puts and returns `null` when their conditions fail.
6. Show **Saving**, **Saved**, **Not saved — retry**, or **Changed elsewhere**. A conflict pauses queued saves, preserves local edits, and offers export plus deliberate reload/reconciliation. Never just replace the draft's revision and resubmit it.
7. Retain the preparation UUID for a retry. If the response was lost after commit, fetch current state and check for that exact record before offering another save. Same ID with the same content means already saved; differing content requires conflict handling. Do not deduplicate by recipe/date because repeat occurrences can be valid.

Refresh shared state on window focus and before a new edit when there are no pending changes. On initial load, calculate suggestions only after catalog and history arrive. On history changes, update last-cooked labels immediately and apply ranking to subsequent suggestions; do not unexpectedly reshuffle a locked or visible plan.

Separate device-local namespaces for suggestions/locks, the last confirmed store snapshot, and unsaved JSON drafts. Durable history and editor drafts must not inherit the suggestion cache's reload-clearing or one-hour expiration. Bound local cache size, handle unavailable storage explicitly, and warn about unsaved changes if local draft persistence fails. Do not store credentials or image blobs in localStorage.

## History-aware suggestions

Use understandable recency tiers rather than introducing an opaque recommendation score:

1. Exclude archived recipes and IDs already occupying a slot in this suggestion set.
2. Compute the latest `preparedOn` per recipe using the household calendar.
3. Prefer recipes outside the cooldown, including never-prepared recipes. Shuffle within this tier for variety.
4. If necessary, consider recipes inside the cooldown, oldest preparation first, with randomized ties. Mark these picks as recent repeats so the fallback is visible.
5. Preserve the existing limits across the entire result: at most one hard recipe, at most one recipe disliked by anyone, and no repeated non-American cuisine. Include locked meals when calculating all three limits.
6. Preserve locked slots even when a recipe was recently prepared. A lock is an intentional override of recency. If a catalog edit makes existing locks incompatible with a limit, retain them and explain the conflict; do not add further violations.
7. During shuffle, prefer alternatives to current unlocked picks. Reuse them only as a fallback when alternatives cannot fill the requested slots. If fewer than four compatible recipes exist, show fewer with a clear explanation; never duplicate recipes or silently violate limits.

Implement a bounded combination search or selection strategy that checks whether a valid four-meal combination exists before reporting a shortage. With 44 recipes and four slots, there is no need for a complex optimizer. History preference ranks valid combinations; it should not strand the algorithm on a greedy partial choice.

Example: if tacos were cooked yesterday and pasta last month, pasta belongs in the preferred pool while tacos belong in the cooldown fallback pool. A locked taco suggestion remains visible. Removing yesterday's erroneous preparation makes tacos eligible again on the next selection.

Refactor `selectMeals`/`refreshMealPlan` together. Currently refresh accounts for locked hard meals but does not carry locked cuisine/dislike usage into replacement selection. Also define `count: 0` to return an empty result immediately. Add clock/date and RNG injection for deterministic tests. Start with seven days as a household setting; defer frequency scoring, ratings, and automatic learning until actual use suggests they would help.

## Everyday flows

### Record what was cooked

- Add **Cooked this** to suggestion cards and recipe details. Default to the household's current date; allow backdating and optional notes.
- Disable repeated submission while saving. Only show a confirmed success after server acknowledgment; preserve a draft if confirmation fails.
- Show **Last cooked …** on cards and in the catalog. A never-prepared recipe should have a useful empty label.
- Add a **History** screen grouped by date, with recipe filtering, date/note editing, and removal/undo for mistakes.
- Allow recording from the full catalog, since dinner may differ from the suggestions.
- Keep **Keep this one** and **Cooked this** visually distinct. Choosing or locking a suggestion never creates a preparation record.
- Do not automatically replace a card when it is marked cooked. Keeping it visible makes success/undo clear; the next shuffle uses the updated history.

### Add a recipe without a laptop

- Put **Add recipe** in the app menu and catalog. Use the existing admin form as the starting point for a mobile editor in `web/`.
- Require a name; default cuisine to `Various`, difficulty to `easy`, and dislikes to empty. Photo, source link, ingredients, instructions, notes, and season are optional. A placeholder lets someone save a dinner idea quickly.
- Keep existing cuisine/difficulty/dislike controls, search/filter behavior, and browser WebP resize/conversion from `admin/src/App.tsx`.
- Save to the shared catalog immediately. The recipe appears on another device after refetch without rebuilding the app.
- Offer edit and archive actions by stable ID. Renaming a recipe preserves preparations and locks.
- Treat source URLs as ordinary links in v1. Automatic scraping/import is a separate feature with extraction, preview, and failure-handling requirements.
- After the hosted editor has feature parity, retire or repurpose `admin/` as an explicit seed utility. Avoid keeping a second tool that silently edits source JSON people mistake for production data.

## Images, authentication, offline behavior, and backups

### Images

Keep existing photos in `web/public/assets/` for the first migration; move new uploads to `media/` in the same private R2 bucket. This avoids an unnecessary bulk media migration. Store exact image paths in recipes so the runtime no longer guesses extensions.

Reuse browser WebP conversion but send binary image bodies separately from the store JSON. The server must independently enforce size/type/signature limits. Generate immutable, unpredictable filenames server-side and permit only recognized asset/media paths in recipe data. Add `blob:` to the image CSP if object-URL previews are used; retain the other current security headers.

Upload before saving the recipe reference. A failed recipe save may leave an orphan upload; retain it initially and provide a later manual cleanup report. Do not delete replaced images immediately: old backups may still reference them. A portable export/recovery procedure must include uploaded media as well as JSON; legacy photos remain recoverable from the repository/build.

### Access

Proposed default: a private household app protected with HTTPS Basic auth, matching `trip-planner`, and a separately configured secret. This deliberately changes today's public access; confirm that product choice before publishing the migration. If the public picker must remain, add a separate read-only public view with sanitized catalog data and no household history rather than exposing the complete store.

Run the Worker before asset handling, protect every data/write route, reject cross-origin writes using an app-specific request header and origin checks, and return `Cache-Control: no-store` for APIs and auth failures. Unknown API paths must return JSON errors rather than the SPA shell. Cloudflare documents that SPA navigation can bypass the Worker under default routing, so explicitly verify [Worker-first routing](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/) for both fetches and direct navigation.

Shared Basic auth does not identify who cooked a meal and has browser-managed sign-out limitations. Separate people/accounts and a polished login/logout flow can be added later if required.

### Offline and installed clients

Cache the static shell/assets only in the service worker; explicitly bypass `/api/*` and never cache `401`/`403` responses. Keep the last confirmed household snapshot in application-managed storage with a visible last-synced time. Cached data on a shared device needs an explicit **Clear this device's data** action.

For v1, offline users may browse the last snapshot and shuffle locally. Disable submitting cooking records and recipe changes while offline; retain text form drafts and explain they are unsaved. Full offline mutation queues are deferred. Recheck connectivity and state before saving after reconnection.

Bump the service-worker cache version and verify an already-installed v3 client updates correctly. An old service worker may cache the first new API GET before the replacement activates. Ensure the release takes control and purges old caches before household API loading, or force a controlled reload on controller change. Test the actual upgrade, not only fresh installations.

### Backups and recovery

Improve the sibling's last-save-of-day snapshot with immutable per-revision JSON snapshots, an explicit pre-import snapshot, and an on-demand export. A daily overwritten file alone cannot recover a bad edit made earlier that day.

Choose and document snapshot write ordering. A practical option is to archive the current document under its revision before replacing it, then conditionally commit the new document. If backup fails, abort before changing the main document. Concurrent attempts to archive the same revision must be harmless. Initialization has no prior revision to archive. Test failed backups, failed conditional commits, and ambiguous network responses.

Apply a documented retention policy to backup keys only, keeping a conservative recovery window such as 90 days initially. Never age out the live store or media that retained snapshots need. Restore through validated import at the current revision so active clients detect a conflict; do not silently reset revision numbers by copying old JSON over the live object. Practice restoring JSON plus media into a disposable local database.

## Implementation phases and acceptance checks

Work in small reviewable changes. Phases 1–5 run locally without cloud mutations. Phase 6 prepares local infrastructure/deployment artifacts. Phase 7 is the operator-run release.

| Phase | Main files/responsibility | Done when |
| --- | --- | --- |
| 1. Shared model and deterministic seed | `shared/`, conversion utility, catalog fixture, current loader/editor types | All 44 recipes retain fields and valid image paths; IDs survive renaming; output is repeatable; history starts empty; invalid imports fail with useful messages. |
| 2. Portable backend and state client | `server/`, local file/media adapters, `web/lib/store-client.ts`, Vite proxy, scripts | Local GET/PUT/upload work; revisions advance; two stale tabs cannot overwrite one another; failed/ambiguous saves retain drafts; retry does not duplicate a preparation; first-creation races are covered with a conditional storage fake. |
| 3. Cooking history vertical slice | Planner/card changes, history screen, store binding | Record a suggested or catalog meal, backdate, reload, edit/delete; another browser sees it; rename/archive preserves history; selection alone produces no record. |
| 4. History-aware selection | `web/lib/meal-selection.ts` and tests; last-cooked labels; model-context hook compatibility | Recent meals are deprioritized; locks and whole-plan constraints hold; shortage fallback is explicit; empty/small/all-locked catalogs work; fixed date/RNG cases are reproducible. |
| 5. Hosted recipe editor and PWA behavior | Port editor into `web/`, media API/UI, SW/cache changes, exports | Add a recipe without a photo, optionally upload one, edit/archive/restore, and see it on another browser; offline browsing and draft preservation work; no API is served from the SW cache; an installed v3 client upgrades safely. |
| 6. Cloudflare release preparation | `infra/cloudflare/`, deployment/preflight/verify scripts, environment example, recovery docs | Build packages only `web/dist` plus backend; no tests/secrets/local data are uploaded; bucket/secret bindings and local Worker integration pass; old AWS stack remains operable; cutover/rollback procedure is concrete. |
| 7. Production migration | Brian runs reviewed provisioning, seed/import, domain cutover, hosted verification | All 44 recipes are verified on R2; login/history/editor work on two devices; immutable media and backups are recoverable; installed PWA updates; rollback limitations are understood. |

Dependencies: 1 → 2 → 3; 4 follows 3; 5 follows 2–3 and integrates 4; 6 integrates 1–5; 7 follows all local acceptance checks. Deliver the local end-to-end product before switching hosting.

Testing should target the behavior introduced by each phase:

- Shared/domain tests: schema/version validation, date handling around midnight and daylight saving changes, referential integrity, stable identity, recency and lock constraints.
- API/storage tests: auth, malformed/oversized input, disallowed images/URLs, stale revisions, concurrent initialization and overwrite, backup failure, response loss after commit, and import/restore conflict behavior.
- Client tests: edits during an in-flight save, conflict pauses, draft recovery after reload, retry/acknowledgment behavior, and no false success banner.
- Browser flows: phone-sized cooking entry and recipe entry, two browser contexts against one temporary local store, offline/reconnect, and installed-service-worker upgrade. Use temporary data; do not write to production in routine tests.
- Hosting integration: built React assets, direct navigation, unknown API routes, credentials, CSP/image preview, private R2 access, and no accidentally published admin filesystem API.

Keep current checks (`pnpm --dir web lint`, `pnpm --dir web test`, `pnpm --dir web build`, `pnpm check:admin` while the admin still exists, and root typechecking). Add backend/domain and browser test commands as those layers are introduced, then include them in one documented verification command. A documentation-only plan does not require changing or running the app's test suite.

## Production migration and rollback

1. **Preserve existing ownership.** Keep the current AWS config, `mealpicker` state namespace, logical resource names, and deployment path intact while implementing. Introduce a separate Cloudflare SST app, proposed name `mealpicker-cloudflare`, with its own `prod` state, private bucket, and secret under `infra/cloudflare/`. Pin and verify a compatible SST/provider combination based on the sibling rather than copying its versions blindly. SST stores state in its configured [home provider](https://sst.dev/docs/state/); treating a home change as a normal resource update is not the migration strategy.
2. **Prepare an explicit operator runbook.** Document the config working directory, build command, credentials, stack identities, read-only preflight, seed/import command, backup download, and verification commands. The current DNS-only Cloudflare token scope is insufficient for Worker/R2 provisioning; document Workers/R2 and route/domain permissions following the sibling. Keep real secrets out of files committed to Git and out of command arguments/history.
3. **Verify before changing the live hostname.** Use local Worker emulation first. If hosted verification before cutover is wanted, use one temporary protected preview URL with the final Cloudflare stack; it must not claim `mealpicker.bxtn.dev` yet. Enabling a preview endpoint or hostname is an explicit release choice, not another permanent environment.
4. **Seed exactly once.** Produce a validated migration export from the final source catalog and reconcile any last local-admin edits. Back it up, import into the empty R2 store with a create-only guard, and check recipe count, IDs, paths, and representative images. A deploy must never reseed or overwrite an existing store. Missing production data after initialization is an error/recovery condition, not permission to silently create an empty household.
5. **Transfer DNS ownership deliberately.** Record the CloudFront target and existing DNS/SST ownership. Have the runbook remove the old stack's management of the mealpicker record without deleting the retained AWS hosting resources, before the new Worker/custom-domain config assumes ownership. Review the SST/provider procedure during implementation; two stacks must not manage the same DNS record. Coordinate the brief transition, redirect/TLS checks, and cache update.
6. **Validate at the final origin.** Test login, all recipes/images, cooking history persistence from two devices, recent-meal suggestions, new recipe entry, offline behavior, CSP, export/restore, and an existing installed PWA. Keep the AWS deployment and a data export available through an agreed rollback window.
7. **Roll back with data awareness.** Before accepting household writes, DNS can return to the recorded CloudFront target. After accepting writes, prefer rolling back Worker code to a compatible version while retaining R2 data. Returning to the old static app hides new history and recipes; freeze new writes and export JSON/media first, then reconcile before resuming. Do not promise a lossless data rollback by DNS alone.
8. **Retire AWS separately.** After the agreed observation period, review removal of CloudFront/S3/certificate resources and continued state retention. Protected/retained resources will not disappear just because the new app runs on Cloudflare. Do not use an unreviewed `sst remove` as part of feature delivery.

The cloud-changing portions remain Brian-run under the existing hosting plan. This document authorizes no deployment, billable provisioning, or DNS change.

## Cost and choices to settle before publishing

Expected household usage is modest, but account-wide usage and plan limits must be checked during preflight. Keep images outside JSON and avoid polling or loading the store once per rendered card. Worker-first authentication means those requests execute Worker code; do not estimate them all as free static asset requests. Consult current [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [R2 pricing](https://developers.cloudflare.com/r2/pricing/) before provisioning. Do not add queues, cron jobs, a paid auth service, or an image transformation service for v1.

| Choice | Proposed default | When it matters |
| --- | --- | --- |
| Household access versus today's public site | Private app with a shared login; public sample/view only if wanted | Before final routing and production release |
| Which plan state is shared | Catalog/history/settings shared; suggestion slots/locks device-local | Before store/UI contracts are finalized |
| Repeat interval | Seven-day cooldown with explicit fallback | Before selection acceptance tests; easy to change in settings |
| Meaning of adding a recipe | Quick meal entry, optional link, ingredients/instructions/photo | Before editor work; avoids requiring full recipe content for existing meals |
| Household calendar | `America/Los_Angeles` unless another household setting is chosen | Before date/history tests |
| Recovery window | Ninety days of revision snapshots; retain referenced media | Before production backup configuration |

Weekly plan (requested 2026-11-26, after Phase 6; implemented locally, supersedes **Cooked this** and the preparation list wherever this plan mentions them):

- The household plans one Monday-to-Sunday week at a time and a saved plan is the history: a planned dinner counts as eaten once its day arrives. There are no notes on dinners.
- Store schema version 2: `weeks` (one entry per week, a `Dinner` per weekday: a recipe or eating out with an optional place), `places`, and `settings.usualDinners`. `preparations` is gone. Version 1 documents are upgraded when read (`shared/upgrade.ts`); each cooked record becomes that date's dinner, the latest recorded winning a shared date.
- Planned dates may be in the future, so validation no longer needs the current time.
- A new week starts with the usual dinners (kept) and suggestions for the remaining nights from Monday to Thursday. Friday defaults to eating out. Saturday and Sunday are optional.
- The app opens on the current week from Monday to Friday and on the coming week on Saturday and Sunday.
- A week is a device-local draft until saved; a saved week's days save individually. A new place to eat out is remembered as soon as it is chosen.

Decisions taken while implementing Phases 1–2 (revisit if they prove wrong):

- A missing store is never created implicitly. `GET /api/store` answers `404 uninitialized`; only a `PUT` at `rev: 0` creates it, with a create-only write.
- Snapshot ordering: the revision being replaced is archived as `backups/rev-<n>.json` before the conditional commit. A failed backup aborts the save (`503`), so nothing is committed and a retry is safe.
- Stored documents are read without the future-date check, so a later time zone change cannot make saved history unreadable. Submitted documents are checked against the household's today.
- After an unconfirmed save the client refetches before resubmitting: same revision means not committed; next revision with identical content means committed; anything else is a conflict. It compares the whole document, not recipe/date.
- New edits are refused while a conflict is unresolved, to keep the local draft from diverging further.
- The read-only offline snapshot (planned for Phase 5) was brought forward to Phase 3, because loading the catalog from the API would otherwise have stopped offline launches from rendering. Service worker cache is `recipe-picker-v4` and bypasses `/api/` and `/media/`; upgrading an installed v3 client is still unverified.
- A save that cannot be confirmed closes the form and leaves the record pending behind the save status (Retry, Export my copy, Discard my changes). Keeping the form open would invite a duplicate submission.
- Removing a history record is immediate with an Undo that restores the identical record; there is no confirmation prompt.
- Uploads are WebP only, at most 5 MB, named with 128 random bits. Media requires the household login and is cached privately.
- Selection (Phase 4) is one function, `selectPlan`, replacing `selectMeals`/`refreshMealPlan`. It searches combinations rather than picking greedily: fill as many slots as the limits allow, then prefer, in order, recipes not on screen and outside the cooldown, recipes not on screen inside the cooldown (longest ago first), and only then the unlocked meals already shown. So on a very small catalog a shuffle can bring in a meal cooked yesterday in preference to re-showing a current pick; this follows item 7 above literally and is easy to reverse by swapping two tier costs.
- A meal cooked exactly `repeatCooldownDays` days ago is outside the cooldown (seven days means the same weekday last week is available again). A cooldown of 0 turns recency off.
- Only new fallback picks are marked **Recent repeat**; a meal the household locks or cooks from the visible plan is not. The mark is kept with the device's plan cache and drops if the record that caused it is removed.
- A plan that cannot be restored from the device cache now drops its locks too, and the header counts only locks on visible meals.
- Recipe editor (Phase 5): new recipe IDs are a readable slug plus eight random hex digits, fixed when the form is submitted. A second recipe with the same name is refused; if the name belongs to an archived recipe the form says to restore it.
- A photo is uploaded when the form is saved, not when it is chosen, so cancelling leaves no orphan. The uploaded path is kept in the form, so a failed recipe save does not upload again.
- The recipe form keeps one draft per device until it is saved or discarded. Closing the form keeps the draft; **Discard draft** is the explicit way to drop it. A chosen but not yet uploaded photo is not part of the draft.
- Archiving is immediate, without a confirmation prompt, because **Archived** in the catalog restores it unchanged. A plan that loses a meal to archiving shows the gap with a reason; it is filled on the next shuffle rather than reshuffled automatically.
- The in-app export is the household JSON only. Uploaded photos live in `media/` and must be copied separately; the Phase 6 recovery procedure has to cover both.
- **Clear this device's data** cannot sign the browser out (HTTP Basic auth has no sign-out), so it stops at a screen that says so instead of reloading into the app, which would cache the household again.
- Verified upgrade from the deployed v3 worker: before the fix, the v3 worker intercepted the first `/api/store` request, cached it, and was still in control twelve seconds later. Now household requests wait for an update check and the new worker's takeover (at most four seconds), any cached `/api/` or `/media/` entries are deleted on startup, and the new worker is asked for the page's scripts and styles so the app opens offline straight after an upgrade or first install.
- The worker matches cached static files with `ignoreVary`. `vite preview` answers with `Vary: Origin`, which made cached scripts miss for the page's own requests and broke offline launches after a first visit.
- `admin/` is left in place and still edits only the seed catalog. Retiring it is a separate decision.
- Cloudflare (Phase 6): only the page, `/api/*`, and `/media/*` are behind the login. `sw.js`, the manifest, icons, and `/assets/*` (build files and the 44 original photos) are public, because browsers request the manifest, icons, and service worker without credentials and a login wall there breaks installing and updating the app. Uploaded photos under `/media/` stay private.
- R2 create-only writes use `If-None-Match: *` passed as `Headers`; Cloudflare documents the wildcard only for that header, not for `etagDoesNotMatch`. Replacements use `etagMatches` with the unquoted etag. Both were confirmed in the local Workers runtime, including racing creates and racing saves.
- The Cloudflare SST app is `mealpicker-cloudflare` with `sst` 4.17.2 and the Cloudflare provider 6.22.0, the pair `../trip-planner` deploys with. It lives in `infra/cloudflare/` with its own install so the root's pinned SST for AWS is unchanged.
- The hostname is claimed only when `MEALPICKER_DOMAIN=mealpicker.bxtn.dev` is set. Unset, a deploy gives a login-protected `workers.dev` preview and the preflight confirms the live hostname will not be touched.
- Seeding, export, and restore go through the API (`pnpm hosted …`), never by writing bucket objects, so validation, the create-only guard, backups, and revision conflicts all apply. Restore submits at the current revision.
- Backups have no automatic retention; ninety days is the documented minimum if they are ever pruned by hand.
- The proposed cutover deletes the AWS-managed CNAME by hand, which leaves the AWS stack's state out of step with DNS. The runbook says not to redeploy that stack without `sst refresh`. This sequence has not been rehearsed.

These are proposed product defaults, not blockers to producing the local implementation. Confirm the public-access change and cloud release choices before publishing.

## Completion criteria

The migration is complete when cooking a meal creates a durable record visible on another device, that record changes future suggestions without breaking locks or balance rules, and someone can add a usable recipe from their phone without touching the repository. The deployment must preserve existing recipes/photos, protect household writes and history, surface failed/conflicting saves, and have a tested JSON/media recovery path.
