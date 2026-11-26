# Recipe Picker Agent Guide

Recipe Picker is a household dinner suggestion PWA built with React, TypeScript, Vite, Tailwind, and Radix.
The maintained app is in `web/`; `admin/` is a separate local-only recipe editor. Keep the app easy to use on
a phone, straightforward to maintain, and runnable independently of sibling repositories.

Adapted from `../settle-up/AGENTS.md`, including its Pincer development method. Its plain-JavaScript stack,
expense rules, localStorage data model, and Cloudflare hosting are not this repository's current architecture.

## Development Method: Pincer

Establish precise, testable intent, implement in small coherent slices, and verify each slice against that intent.
Requirements and verification evidence are the durable artifacts; planning and status bookkeeping are supporting aids.

### Establish testable requirements

- Before nontrivial work, inspect the request, relevant code, README, and applicable contracts. Identify observable
  outcomes, constraints, invariants, failure behavior, and important edge cases. Do not invent product decisions.
- Use lightweight requirement identifiers such as `R1` and `R2` when several outcomes need tracking. A short task
  note is usually sufficient; do not create a separate requirements registry for a small change.
- Clarify material ambiguity when needed. Otherwise state a reasonable assumption and its consequence, distinguishing
  product behavior from implementation preferences. Resolve routine implementation choices without unnecessary confirmation.

### Plan and deliver vertical slices

- Split larger changes into the smallest useful, independently verifiable slices. Identify the requirements each
  slice satisfies and the evidence that will demonstrate completion.
- Implement and verify one slice before expanding the change. Keep refactoring and behavior changes independently
  reviewable when practical; avoid infrastructure-only work that postpones all useful product behavior.
- For small, clear changes, proceed directly with a focused check. Do not impose planning hierarchies, generated
  status files, mandatory GSD commands, or agent bookkeeping unless the user requests that workflow.
- Treat `.planning/` as requirements and decision context, not a mandatory status ledger. Update relevant plans when
  decisions change, rather than maintaining bookkeeping for its own sake.
- Work sequentially inline unless the user explicitly requests delegation. Replan when requirements or evidence change.

### Design trustworthy verification

- Map material requirements to appropriate automated tests, contract checks, inspection, or explicitly identified manual
  browser checks. Choose the lowest test level that convincingly exercises the relevant boundary.
- Test observable behavior through stable interfaces. Avoid coupling tests to private functions, incidental markup,
  call ordering, mock choreography, or wording that is not itself a requirement.
- Cover representative success, failure, boundary, and state-transition cases according to risk. Tests should catch
  plausible incorrect behavior, not merely prove that code ran or a mock was called.
- Prefer deterministic fixtures, injected randomness, controlled dates, semantic browser queries, and isolated storage.
  Avoid arbitrary sleeps, shared mutable fixtures, execution-order dependencies, and mocked success in place of integration evidence.
- Do not weaken tests to accommodate a defect. When a requirement changes, update its acceptance criteria and checks together.

### Finish with an adversarial review

- Before declaring completion, challenge the result against its requirements, realistic user behavior, failure/recovery
  paths, and architecture boundaries. Keep the review proportional; a separate review document is not required.
- For UI changes, compare equivalent existing surfaces. Check visual consistency, keyboard access, focus, disabled/error
  states, narrow screens, and large text. Passing functional tests alone does not establish a usable interface.
- Ground material findings in observed behavior or credible usage. Distinguish confirmed defects, assumptions, and
  verification gaps. A synthetic reproduction proves possibility, not likelihood or importance.
- Correct material findings within the authorized scope and verify the fixes. Keep speculative hardening and unlikely,
  low-impact cases secondary rather than turning them into automatic release blockers.

### Close the loop with evidence

- Run targeted checks after each slice and correct failures before proceeding. Broaden validation in proportion to
  the risk and touched boundaries, following **Testing and Validation** below.
- At completion, concisely report what changed, the requirements satisfied, checks run and results, and meaningful
  unverified behavior or residual risks. Never describe an unrun or failing check as passing.
- Keep requirement-to-test mapping near the task or relevant tests when useful. Do not create permanent traceability
  documents or require planning-state synchronization by default.

## Current Product and Migration Context

- The deployed app (from `main`) is still the public static site with a bundled catalog and no backend. On this
  branch (migration plan Phases 1–6, then the weekly plan) the app loads recipes and weekly dinner plans from the
  household API. That API runs only locally so far; this branch cannot be deployed to the static AWS hosting.
- The app plans one week (Monday to Sunday) at a time: the current week on weekdays, the coming week on Saturday
  and Sunday. A day's dinner is a recipe or eating out, optionally at a place from the household's saved list.
  A new week starts from `settings.usualDinners` (for example salmon every Monday, eating out on Friday) plus
  suggestions for the other nights from Monday to Thursday; Saturday and Sunday are empty unless added.
- A week is a device-local draft (suggestions, kept days) until **Save this week's plan**. A saved week is household
  data and each later change to a day saves at once. There is no "Cooked this": a saved dinner counts as eaten once
  its day arrives, and **Dinner history** is read from saved weeks. Brian chose this on 2026-11-26.
- Suggestions use the saved weeks: meals planned within `repeatCooldownDays` before the week being planned are
  picked only when nothing else fits, and are then marked **Recent repeat**. A draft is chosen once; later
  household changes update labels but do not reshuffle what is on screen.
- Recipes are added, edited, archived, and restored in the app (menu and **All meals**), by stable ID, with an
  optional photo uploaded through the API. Archived recipes leave suggestions and the catalog but stay in history.
  The menu also has **Export household data** and **Clear this device's data**.
- `admin/` still edits `web/data/meals.json`, which is only the seed source. It does not change a seeded household;
  retiring or repurposing it is undecided.
- The Cloudflare release is prepared but not deployed: `infra/cloudflare/` holds the Worker, a separate SST app
  (`mealpicker-cloudflare`), a read-only preflight, a deploy script, and the operator runbook. Its `sst.config.ts`
  has never been applied. Phase 7 (provisioning, seeding, cutover) is Brian-run.
- The requested next direction is durable preparation history, history-aware suggestions, and easy recipe entry.
  The proposal is in `.planning/meal-history-cloudflare-migration-plan.md`, drawing on `../trip-planner`.
- Distinguish proposed behavior from implemented behavior. The migration plan's shared login, cooldown, household
  settings, and Cloudflare design are proposed defaults, not features already present or blanket deployment authorization.
- Viewing, shuffling, or keeping a suggestion must save nothing. Only saving the week's plan, or changing a day of a
  saved week, writes dinners to the household.
- Keep the refactor focused on the requested household use cases. Do not add grocery planning, nutrition tracking,
  multi-tenant accounts, analytics, or automatic recipe scraping without a requirement.

## Architecture and Code Style

- `web/src/main.tsx` composes the React app; `web/components/` owns screens and dialogs; `web/hooks/` owns state
  and interaction lifecycles, and the progressive model-context tools.
- `web/components/shared/` holds the app's building blocks: `DialogShell` (every dialog's frame), `AppButton`
  (tones and sizes), `ToggleChip`/`ChoiceChips`, `FormField`/`SearchField`/`AddForm`, and the small notes and
  thumbnails. Use these rather than repeating class strings; `web/components/ui/` is vendored shadcn source.
- Screens are compositions: `meal-planner.tsx` wires `WeekHeader`, `DayCard`, `PlanNotes`, `AppMenu`, and
  `RecipeDialogs` together and holds almost no state. State that changes in several ways lives in a reducer hook:
  `use-week-plan.ts` (the week on screen and its draft) and `use-recipe-form.ts` (the recipe form).
  `use-household-edit.ts` is the one way a screen saves a household change and reports a refusal.
- `web/lib/week-plan.ts` owns the pure week rules: which week is being planned, drafting and shuffling a week,
  saved-week edits, usual dinners, and places. `shared/upgrade.ts` reads documents from the earlier schema (cooked
  records) as the current one; the handler and operator tools apply it before validation.
- `web/lib/meal-selection.ts` owns pure selection rules (`selectPlan` for both a new plan and a shuffle; today,
  history, and RNG are passed in). Keep domain calculations independent of React, browser
  storage, and future backend adapters. Inject randomness and time where needed for reproducible behavior.
- `shared/` holds the framework-independent store model (`Recipe`, `Dinner`, `Week`, `Store`), runtime validation,
  calendar-date helpers, and the legacy catalog seed conversion. It uses explicit `.ts` import extensions so Node
  can run it directly; keep it free of React, DOM, and Node-only APIs.
- `server/handler.ts` is the household API on web-standard Request/Response with injected storage, clock, and
  media IDs. `server/storage.ts` defines the conditional-write contract; correctness across instances must come
  from that contract, never an in-memory lock. `server/file-storage.ts` and `server/local.ts` are the local runtime;
  `server/memory-storage.ts` is the conditional fake for tests. `server/r2-storage.ts` is the R2 adapter:
  create-only writes use `If-None-Match: *` and replacements use `etagMatches`.
- `infra/cloudflare/worker.ts` is the Worker entry. It decides which static paths are public (`isPublicPath`), maps
  `/` to `index.html`, sets cache and security headers, and hands everything else to the shared handler. Its tests
  run the real bundle in Miniflare with a real local R2 bucket; `local-worker.ts` (`pnpm worker`) does the same for
  manual and browser checks. `tools/hosted.ts` holds operator tools that work only through the API.
- `web/lib/store-client.ts` is the only writer to the API: one save in flight, queued edits, reconciliation after
  an unconfirmed save, paused saving on conflict, and a read-only snapshot when the server is unreachable. Components
  reach it through `web/lib/household-context.ts`; `web/components/app.tsx` owns loading and refresh-on-focus.
- The UI model is the shared `Recipe` (`@shared/*` alias). `web/lib/history.ts` and `web/lib/recipes.ts` hold pure
  selectors and edits; callers create IDs and timestamps. `web/data/meals.json` is only the seed source now.
- Device-local storage has four separate keys: the unsaved week draft (`recipe-picker-plan-v2`, one hour), the offline
  household snapshot, unsaved household edits, and one unfinished recipe form draft. `web/lib/device-data.ts` clears
  them all; add any new key there.
- `web/lib/service-worker.ts` registers the worker and holds back household requests until no worker from an older
  release can intercept them. `web/src/main.tsx` wires it into the store client's fetcher.
- `web/test/` holds test support that runs components against the real API handler over in-memory storage.
  Keep format conversion at boundaries rather than spreading snake_case/camelCase or image-path conversions through UI code.
- `admin/server/` owns Node filesystem operations; `admin/shared/` holds editor contracts; `admin/src/` owns the editor UI.
  Its filesystem API exists only in Vite development and is not included in the public deployment.
- Reuse the existing React, TypeScript, Tailwind, Radix, and Lucide conventions. Do not introduce another framework,
  component library, state library, or generic persistence abstraction without a concrete need.
- Keep saved state, temporary suggestions, and form drafts distinct. Rendering must not record a cooking event or
  commit an editor draft. Generate IDs and timestamps at operation boundaries rather than in pure calculations.
- Reuse create/edit forms, validation, controls, and image preparation when moving editor capabilities into the app.
  Prefer small modules with clear responsibilities over speculative frameworks or a file/class for every operation.
- Use descriptive names, ordinary control flow, explicit types at boundaries, and readable multiline formatting.
  Keep unrelated formatting and cleanup out of focused changes.
- Borrow sibling patterns without cross-repo runtime imports. Leave `archive/desktop-prototype/` alone unless the task
  explicitly concerns that historical Python/PySide implementation.

## Recipes, Suggestions, and Persistence

- Preserve catalog entries, metadata, and photo references during changes. The current catalog uses `ethnicity` and
  `disliked_by`; the loader normalizes these for the frontend and resolves legacy PNG references to WebP assets.
- Preserve the intended whole-plan balance rules: four suggestions when feasible, no duplicates, at most one hard
  meal, at most one meal disliked by anyone, and no repeated non-American cuisine. Account for locked meals when
  changing selection. Explain insufficient choices instead of silently violating limits.
- The current loader derives IDs from names. Before adding durable references, migrate to persisted stable IDs;
  renaming a recipe must not detach its history. Update by ID rather than display position or mutable name.
- The current `recipe-picker-plan-v2` week draft lasts one hour and is cleared on explicit reload. Treat changes to that
  behavior deliberately; do not use the same lifetime or reload behavior for durable history or unsaved drafts.
- Validate data loaded or imported across persistence boundaries. Distinguish absent, unreadable, and incompatible
  data; do not silently reset and overwrite a household's history.
- Show useful storage errors and preserve recoverable drafts. Do not claim a change was saved before persistence
  succeeds. Canceling or dismissing a form must not commit it.
- When introducing shared storage, verify stale-tab conflicts, retries after an ambiguous response, and duplicate
  submission. Reuse operation IDs across retries and never silently overwrite newer shared state.
- Keep calendar dates distinct from UTC timestamps. Avoid conversions that shift the day a meal was prepared.
- When introducing schema changes or import/export, define compatibility and recovery behavior. Test existing-data
  upgrades as well as fresh initialization; keep household exports and temporary databases out of source control.
- Retain replaced images until their references and recovery needs are understood. Do not remove shared photos just
  because one recipe changed or was removed. New image content needs a new filename under the immutable caching policy.

## UI and Accessibility

- Inspect equivalent surfaces before changing UI. Reuse established colors, spacing, typography, controls, and actions;
  avoid turning a functional request into an unrelated redesign or promotional copy rewrite.
- Preserve responsive phone and wide-screen layouts. Check long recipe names, touch targets, scrolling, large text,
  and keyboard visibility at narrow widths.
- Use semantic buttons/forms, associated input labels, accessible action names, and appropriate mobile input modes.
  Keep keeping a suggestion in a draft distinct from saving the plan.
- Dialogs need clear dismissal, sensible initial focus, keyboard dismissal, focus containment, and focus restoration.
  Preserve drafts during incidental rendering and show validation errors near the relevant fields.
- Keep destructive actions deliberate. Keep visible controls usable when optional `document.modelContext` integration
  is absent; update registered tools when their observable contracts change.

## Testing and Validation

Validation must be proportional to the change. Documentation-only changes need inspection and whitespace checks,
not an application test run. Small changes need the nearest relevant checks; persistence changes, shared selection
rules, broad refactors, hosting changes, and releases warrant broader coverage.

- Web unit/component tests are colocated as `*.test.ts` and `*.test.tsx`, using Vitest, Testing Library, and jsdom.
  Admin catalog tests are in `admin/server/catalog.test.ts` and use isolated temporary filesystem data.
- Check selection with deterministic RNG inputs, representative catalogs, locked slots, and insufficient candidates.
  Add controlled dates and preparation histories when introducing recency behavior.
- Exercise the real storage boundary for persistence changes; an in-memory success mock does not establish that
  browser or filesystem data survives reloads or failed writes.
- `tools/smoke.mjs` is the current Playwright-based browser smoke script against an already-running URL with the
  household API reachable at the same origin. It requires a Chrome binary, optionally configured with `CHROME_PATH`;
  it is not a configured Playwright test suite. Its plan-saving and recipe steps write to the household and run
  only against localhost unless `SMOKE_WRITE=1`; point it at a throwaway `DATA_DIR`.
- `tools/sw-upgrade-check.mjs <old dist> <new dist>` installs an older build in Chrome, then serves the new one at
  the same origin and checks the takeover, caches, and an immediate offline launch. Run it when `web/public/sw.js`,
  `web/lib/service-worker.ts`, or the API routes change.
- Inspect smoke assertions against the intended behavior before treating them as release evidence. Resolve stale
  assertions against requirements, and report failures honestly rather than assuming the script is authoritative.
- For UI/cache changes, check the built app, CSP behavior, offline reload after caching, and upgrade from a previously
  installed version. An online reload alone does not verify offline or service-worker update behavior.
- Use temporary local data for write tests; do not mutate a production catalog or history in routine verification.
  Add configuration, scripts, and run instructions together when introducing new test tooling.

## Common Commands

Use pnpm `11.1.2` and Node.js `>=22.13.0`, matching the manifests. Root, `web/`, and `admin/` currently have
separate dependency installations and lockfiles; do not assume a root install installs every app.

```sh
pnpm install
pnpm --dir web install --frozen-lockfile
pnpm --dir admin install --frozen-lockfile
pnpm --dir web dev                         # Web app: http://localhost:5173 (needs `pnpm api` running)
pnpm admin                                 # Local editor: http://127.0.0.1:5174
pnpm --dir web lint
pnpm --dir web lint:strict                 # Type-aware rules; slower, run before committing larger changes
pnpm --dir web test
pnpm --dir web build                        # Typecheck + static Vite build in web/dist/
pnpm check:admin                            # Admin typecheck + tests
pnpm typecheck                             # Root SST config; requires generated SST platform types
pnpm check:shared                          # shared/ + server/ + tools/ typecheck and root Vitest suite
pnpm seed                                  # Validate catalog -> store conversion; optional output path
pnpm seed data/store.json && pnpm api      # Local household API: http://127.0.0.1:8787 (proxied by web dev)
pnpm worker                                # The real Worker locally: http://127.0.0.1:8788 (needs web/dist built)
pnpm hosted verify                         # Check a running copy named by MEALPICKER_ORIGIN; also import/export/restore
pnpm deploy:password <file>                # Brian-run: set the household password on the Cloudflare app
pnpm deploy:check                          # Brian-run, read-only: Cloudflare account checks and `sst diff`
pnpm deploy:prod                           # Brian-run: checks, build, and `sst deploy --stage prod` to Cloudflare
pnpm --dir web preview                     # Built app: http://localhost:4173
node tools/smoke.mjs http://localhost:4173/  # Run against the separate preview process, with `pnpm api` running
```

Root `pnpm test` covers `shared/`, `server/`, `tools/`, and `infra/cloudflare/`; there is no root `build` or unified `check` script today. Do not report proposed backend, migration,
or browser-suite commands as available until they are implemented. Keep README instructions accurate as tooling changes.

## Offline Behavior and Deployment

- Current hosting is SST on AWS S3/CloudFront with Cloudflare DNS for `mealpicker.bxtn.dev`, one protected `prod`
  stage, and retained resources. Follow `.planning/notes/sst-aws-hosting-plan.md` for existing operational constraints.
- Preserve stack identities, domains, production protection, and deployed data unless the task changes them.
  The proposed Cloudflare migration requires an explicit SST state and DNS ownership transition; changing the
  state home in place is not a migration procedure.
- Local build and verification do not authorize publishing. Existing cloud-changing operations are Brian-run under
  the hosting plan; prepare concrete commands and checks for a requested release, honoring explicit later user instructions.
- `bash tools/deploy.sh` deploys the current AWS stack after its checks. It is not a local verification command and
  does not deploy the proposed Cloudflare architecture.
- Preserve PWA installability and saved data across updates. Bump the service-worker cache version when cache behavior
  changes, and test cached-version upgrades without unexpectedly discarding an active draft.
- When adding APIs, explicitly bypass them in the service worker and avoid caching authentication failures or treating
  stale responses as confirmed saves. Review security headers and image previews alongside the new routes.
- Keep secrets in ignored environment files. Never print or commit credentials, household exports, local stores,
  build output, or disposable artifacts. Keep browser assets self-contained and preserve relevant license notices.

## Git

- Use standard Git and preserve unrelated working-tree changes. Never discard user work.
- Keep logical source slices focused and independently verifiable, including related tests and documentation.
  Commit when requested or established for the task; honor requests to leave changes uncommitted.
- Do not commit secrets, exported household data, generated output, or unrelated editor files.
- Do not push, rewrite published history, create release tags, or perform destructive Git operations unless requested.
- Prefer linear integration history when practical. Favor explicit behavior and focused changes over speculative
  abstractions or broad cleanup.
