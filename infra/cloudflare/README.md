# Recipe Picker on Cloudflare: operator runbook

Everything here that touches Cloudflare or AWS is run by the operator. Nothing in this directory has been deployed
yet: the Worker, storage, packaging, preflight logic, and operator tools are tested locally, but `sst.config.ts`
has never been applied. Run `sst diff` and read it before the first `deploy`.

## What gets created

SST app **mealpicker-cloudflare**, protected stage **prod**, in the existing Cloudflare account. It is separate from
the AWS app `mealpicker` at the repository root: different name, different state (kept in R2 by `home: "cloudflare"`),
no shared resources.

- **Worker** `MealPicker`. It answers every request, static files included. The page, `/api/*`, and `/media/*`
  need the household login (HTTP Basic). `sw.js`, the manifest, icons, and `/assets/*` are served to anyone,
  because browsers fetch them without credentials; none holds household data. Plain HTTP redirects to HTTPS.
- **R2 bucket** `Data`, private, bound to the Worker:
  - `store.json` is the whole household (recipes, weekly dinner plans, places to eat out, settings).
  - `backups/rev-00000007.json` is the revision each save replaced, written before the save commits.
  - `media/<32 hex>.webp` are uploaded photos. They are never overwritten or deleted by the app.
- **Secret** `HouseholdPassword`, held in SST's encrypted state and bound to the Worker.

The 44 original recipe photos ship inside the web build (`/assets/*.webp`) and are public, as they are today.

## Credentials

Copy `.env.example` to `.env` in this directory. The token needs more than the DNS-only token used for AWS:

- Account: Workers Scripts Edit, Workers R2 Storage Edit.
- Zone `bxtn.dev`: DNS Edit, Zone Read, Workers Routes Edit.

The token `../trip-planner` deploys with has these scopes. The Worker itself gets no API token.

## Rehearse locally first

This runs the real Worker in the local Workers runtime with a local R2 bucket. Only Cloudflare's own asset serving
and routing are simulated.

```sh
pnpm --dir web build
DATA_DIR=$(mktemp -d) HOUSEHOLD_PASSWORD=localpass pnpm worker        # terminal 1: http://127.0.0.1:8788
export MEALPICKER_ORIGIN=http://127.0.0.1:8788 HOUSEHOLD_USER=household HOUSEHOLD_PASSWORD=localpass
pnpm seed /tmp/mealpicker-seed.json && pnpm hosted import /tmp/mealpicker-seed.json
pnpm hosted verify
node tools/smoke.mjs http://127.0.0.1:8788/                            # signs in with the variables above
```

## First deploy: preview address, live site untouched

With `MEALPICKER_DOMAIN` unset, the Worker gets a `workers.dev` address only and `mealpicker.bxtn.dev` keeps serving
the AWS site. The preview is behind the same login.

```sh
pnpm preflight:cloudflare                                   # read-only: token, zone, Workers, R2, hostname state
pnpm --dir infra/cloudflare install
pnpm sst:cloudflare secret set HouseholdPassword --stage prod < password.txt   # then delete password.txt
pnpm sst:cloudflare diff --stage prod                       # read what will be created
pnpm deploy:cloudflare
```

Run SST through `pnpm sst:cloudflare …` from the repository root, not `pnpm exec sst` in this directory. SST lets
variables already exported in the shell win over `.env`; a shell that exports the DNS-only token used for the AWS
site then fails with `Authentication error (10000)` even though the preflight passes. The wrapper puts `.env` first.

The secret command reads the password from a file so it stays out of shell history. `password.txt` is ignored by Git.

`pnpm deploy:cloudflare` runs the preflight, the repository's checks, a fresh web build, the packaging check (only
recognized build files are copied to `.site/`), `sst deploy --stage prod`, and prints how to verify the preview.

## Seed the household, exactly once

A deploy never creates or changes household data. An empty deployment answers `404 uninitialized` until this is done.

```sh
export MEALPICKER_ORIGIN=https://<workers.dev address> HOUSEHOLD_USER=household
read -rs HOUSEHOLD_PASSWORD && export HOUSEHOLD_PASSWORD
pnpm seed /tmp/mealpicker-seed.json      # from web/data/meals.json; reconcile any last admin edits first
pnpm hosted import /tmp/mealpicker-seed.json
pnpm hosted verify                        # login wall, public files, headers, 44 recipes, every photo
```

`import` refuses if a household already exists, whatever it contains. Keep the seed file: it is the first backup.

## Cutover: move mealpicker.bxtn.dev

Today the AWS SST stack owns the `mealpicker.bxtn.dev` CNAME to CloudFront. Two stacks must not manage one record,
and the Cloudflare preflight refuses to claim the hostname while that record exists.

This sequence is a proposal that has not been rehearsed against the real stacks. Review it at the time.

1. Record the current target: `dig +short CNAME mealpicker.bxtn.dev` and keep the value for rollback.
2. Export a copy of the preview household: `pnpm hosted export ~/mealpicker-export-$(date +%F)`.
3. Delete the `mealpicker.bxtn.dev` CNAME in the Cloudflare dashboard. The site is down from here until step 5.
   The AWS stack's state still believes it owns the record: do not run `tools/deploy.sh` or any `sst deploy` at the
   repository root after this without first running `pnpm exec sst refresh --stage prod` there and reading the diff.
4. Add `MEALPICKER_DOMAIN=mealpicker.bxtn.dev` to `infra/cloudflare/.env`.
5. `pnpm deploy:cloudflare`. The preflight confirms the hostname is free; the Worker claims it; verification runs
   against `https://mealpicker.bxtn.dev`. A new custom domain can take a minute to get DNS and a certificate.
6. `MEALPICKER_ORIGIN=https://mealpicker.bxtn.dev pnpm hosted verify` with the login set, then on real devices:
   sign in on two phones, record a meal on one and see it on the other, add a recipe with a photo, open the
   installed app (it upgrades from the old service worker), and open it once in airplane mode.

The household keeps its data across the cutover: the hostname changes, the bucket does not.

## Rollback

- **Before the household has written anything that matters:** remove `MEALPICKER_DOMAIN`, `pnpm deploy:cloudflare`
  (the Worker releases the hostname), then re-create the CNAME to the CloudFront target recorded in step 1.
- **After it has:** prefer rolling the code back and keeping the data. Check out the earlier commit and
  `pnpm deploy:cloudflare`. The bucket is untouched.
- **Returning to the AWS static site hides everything recorded since the cutover.** Export first
  (`pnpm hosted export`) and treat it as a pause, not a lossless rollback.

## Recovery

- **Undo a bad edit.** Each save keeps the revision it replaced. Download the one you want
  (`backups/rev-….json` from the `Data` bucket, in the dashboard or with `wrangler r2 object get`), then:
  `pnpm hosted restore rev-00000041.json`. The file is validated and submitted at the current revision, so it becomes
  the next revision, the replaced one is backed up, and any open app sees "changed elsewhere" instead of saving over it.
  Never upload a file over `store.json` directly: that skips validation and resets the revision under open apps.
- **Photos.** `restore` stops if the file refers to uploaded photos the bucket no longer has, and lists them.
- **Take a portable copy.** `pnpm hosted export <empty directory>` saves `store.json` and every uploaded photo a
  recipe uses. It does not copy revision backups or unreferenced uploads; those stay in the bucket.
- **Rebuild elsewhere.** Copy the export's `media/` files into the new bucket's `media/` folder (same names), then
  `pnpm hosted import store.json` against the empty deployment.
- **Retention.** Nothing ages out automatically. Backups are small JSON files; if they are ever pruned, prune only
  `backups/`, keep at least ninety days, and never delete `store.json` or `media/`.
- Keep `sst.config.ts`, the app and stage names, and the R2 state intact. Removal is protected and resources are
  retained; do not use `sst remove`.

## Retiring AWS

Leave the AWS stack alone through an agreed observation period. Removing CloudFront, the bucket, and the certificate
is a separate reviewed change; protected, retained resources do not disappear because the site moved.

## Not verified locally

- `sst.config.ts` itself: the SST and provider versions are the pair `../trip-planner` deploys with, but this app's
  config (asset directory, linked bucket and secret names, `url`/`domain` switch, a Worker entry that imports from
  `../../server`) has not been applied.
- Cloudflare's asset serving with `runWorkerFirst`, and its content types and ETags.
- The sign-in prompt on real phones, especially in an installed app on iOS.
- The cutover and rollback sequences above.
