# Weeknight Recipe Picker

The maintained application lives in [`web/`](web/). It is a self-contained React PWA with its own recipe catalog and image assets.

Recipe data can be managed with the separate local-only app in [`admin/`](admin/). It writes to the public app's catalog and assets without adding an admin surface to the deployed site.

## Run the current app

The app loads its recipes and weekly dinner plans from the household API, so run both. From the repository root:

```shell
pnpm install
pnpm --dir web install
pnpm seed data/store.json   # once: convert the catalog into a local household (refuses to overwrite)
pnpm api                    # terminal 1: http://127.0.0.1:8787, login household / changeme
pnpm --dir web dev          # terminal 2: http://localhost:5173
```

The web dev and preview servers proxy `/api` and `/media` to the API and sign in with that local login. Override
with `HOUSEHOLD_USER`, `HOUSEHOLD_PASSWORD`, `PORT`, `DATA_DIR`, and (for the proxy) `API_URL`. Everything under
`data/` is ignored by Git: `store.json`, per-revision `backups/`, and uploaded `media/`.

The app plans one week at a time, Monday to Sunday. From Monday to Friday it opens on the current week; on Saturday
and Sunday it opens on the coming week. A new week starts with the household's usual dinners (eating out on Friday
by default; mark any day's dinner with **Every Mon** and so on to make it usual) and suggestions for the other
nights from Monday to Thursday. Saturday and Sunday stay empty unless a dinner is added. A day is a recipe or eating
out, optionally at a named place from the household's saved list.

The plan is a draft on the device until **Save this week's plan**; from then on it belongs to the household and a
change to any day saves at once. There is no separate "cooked" step: a saved dinner counts as eaten once its day
arrives, and **Dinner history** lists those days. An existing store from before weekly plans is read as the new
format automatically (restart `pnpm api` after updating).

Suggestions avoid what was planned in the cooldown (`settings.repeatCooldownDays`, 7 by default) before the week
starts; such a meal is used only when nothing else fits, and is then marked **Recent repeat**. Kept days always stay,
and every recipe in the week counts toward its limits: one hard meal, one meal that someone dislikes, and no
repeated cuisine other than American.

This branch is not deployable to the current static AWS hosting: without the API the app shows a load error.

## Manage recipes locally

```shell
cd admin
pnpm install
cd ..
pnpm admin
```

Open `http://127.0.0.1:5174`. Recipe edits update `web/data/meals.json` and image uploads are saved under `web/public/assets/`.
That file is now the seed source only: edits reach a household when it is first seeded, not an existing `data/store.json`.

Day to day, manage recipes in the app itself: **Add recipe** in the menu or in **All meals**, the pencil beside a
recipe to edit or archive it, and **Archived** at the bottom of **All meals** to restore one. Only a name is
required. A photo is resized in the browser, uploaded to `media/` in the data directory, and referenced by path.
**Export household data** in the menu downloads the household JSON; uploaded photos are separate files in `media/`
and are not inside it. **Clear this device's data** removes the offline copy, suggestions, and drafts from the
browser without changing the household.

## Verify it

```shell
cd web
pnpm lint
pnpm test
pnpm build
```

The household data layers outside `web/` have their own checks, run from the repository root after `pnpm install`:

```shell
pnpm check:shared   # typecheck + tests for shared/, server/, and tools/
```

- [`shared/`](shared/) holds the store types, validation, date helpers, API contract, and the catalog-to-store seed conversion.
- [`server/`](server/) holds the household API (`GET`/`PUT /api/store`, `POST /api/images`, `GET /media/…`) and its local file storage.

`web/` imports from `shared/`, so it must be built from a full checkout.

For a browser check of the built app, including recording a meal, reloading, and going offline:

```shell
DATA_DIR=$(mktemp -d); pnpm seed "$DATA_DIR/store.json"; DATA_DIR="$DATA_DIR" pnpm api   # terminal 1
pnpm --dir web build && pnpm --dir web preview                                          # terminal 2
node tools/smoke.mjs http://localhost:4173/                                              # terminal 3
```

To check that a browser with an older build installed upgrades safely (service worker takeover, no household data
in its caches, and an offline launch straight after), build the older commit's `web/` somewhere and run, with the
API still up:

```shell
node tools/sw-upgrade-check.mjs <old web/dist> web/dist
```

## Hosting

The app is deployed as a static site with [SST](https://sst.dev) (`sst.config.ts`, single stage `prod`): a private
S3 bucket behind CloudFront, with a Cloudflare DNS record for `mealpicker.bxtn.dev`. The plan and its cost rules are
in [`.planning/notes/sst-aws-hosting-plan.md`](.planning/notes/sst-aws-hosting-plan.md).

Deploy settings live in a gitignored `.env` that [direnv](https://direnv.net) loads through `.envrc`. Copy
`.env-example` to `.env`, fill it in, and run `direnv allow` once. It holds:

- `AWS_PROFILE` for the target account.
- `MEALPICKER_EXPECTED_AWS_ACCOUNT`, so a deploy to the wrong account is refused.
- `CLOUDFLARE_API_TOKEN`, scoped to Zone:Read and DNS:Edit on the `bxtn.dev` zone only.
- `CLOUDFLARE_DEFAULT_ACCOUNT_ID`.

```shell
pnpm install
bash tools/deploy.sh
node tools/smoke.mjs https://mealpicker.bxtn.dev/   # browser smoke test against the live site
```

The stage is protected and its resources are retained if it is ever removed.

That AWS deployment serves `main`. This branch needs the household API, so it is prepared for Cloudflare instead:
one Worker in front of the web build and a private R2 bucket, as a separate SST app in
[`infra/cloudflare/`](infra/cloudflare/). Nothing there has been deployed. Its
[runbook](infra/cloudflare/README.md) covers credentials, a preview deploy that leaves the live site alone,
seeding, the cutover, rollback, and recovery.

To run the real Worker locally, in the Workers runtime with a local R2 bucket:

```shell
pnpm --dir web build
HOUSEHOLD_PASSWORD=localpass pnpm worker     # http://127.0.0.1:8788, bucket kept in data/worker
```

`pnpm hosted <verify | import | export | restore>` are operator tools that work through the API of any running
copy, local or hosted, chosen with `MEALPICKER_ORIGIN`. `pnpm preflight:cloudflare` and `pnpm deploy:cloudflare`
contact Cloudflare and are for the operator to run.

## Legacy desktop prototype

The original Python/PySide6 implementation and its unfinished MVC experiment are preserved under [`archive/desktop-prototype/`](archive/desktop-prototype/README.md). The React app does not depend on them.
