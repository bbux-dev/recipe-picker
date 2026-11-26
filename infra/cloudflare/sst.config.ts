/// <reference path="./.sst/platform/config.d.ts" />

// Recipe Picker on Cloudflare: one Worker in front of the built web app and a private R2
// bucket. This is a separate SST app from the AWS one at the repository root, with its own
// name and its own state (kept in R2 by `home: "cloudflare"`), so neither can change the
// other's resources. See README.md in this directory before deploying.
//
// Versions match ../../../trip-planner, where this combination is known to deploy.
//
// No static imports at the top of this file: SST evaluates it before providers are installed.

const STAGE = "prod";
const HOST = "mealpicker.bxtn.dev";

export default $config({
  app(input) {
    if (input?.stage !== STAGE) {
      throw new Error(`Unknown stage "${input?.stage}". This app only deploys --stage ${STAGE}. Use pnpm deploy:cloudflare.`);
    }
    if (!process.env.CLOUDFLARE_DEFAULT_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN) {
      throw new Error("Set CLOUDFLARE_DEFAULT_ACCOUNT_ID and CLOUDFLARE_API_TOKEN. See .env.example.");
    }
    return {
      name: "mealpicker-cloudflare",
      home: "cloudflare",
      version: "4.17.2",
      protect: true,
      removal: "retain",
      providers: {
        cloudflare: {
          version: "6.22.0",
          apiToken: process.env.CLOUDFLARE_API_TOKEN,
        },
      },
    };
  },
  async run() {
    // Until the cutover, the Worker is reachable only at its workers.dev address, still behind
    // the household login. Setting MEALPICKER_DOMAIN claims the real hostname, which must first
    // be released by the AWS stack (README.md, "Cutover").
    const domain = process.env.MEALPICKER_DOMAIN || undefined;
    if (domain !== undefined && domain !== HOST) {
      throw new Error(`MEALPICKER_DOMAIN must be ${HOST} or unset.`);
    }

    // Private bucket with no public URL: store.json, backups/, and media/. Only the Worker reads or writes it.
    const data = new sst.cloudflare.Bucket("Data");
    // Set once with: pnpm exec sst secret set HouseholdPassword --stage prod < password.txt
    const householdPassword = new sst.Secret("HouseholdPassword");

    const worker = new sst.cloudflare.Worker("MealPicker", {
      handler: "worker.ts",
      link: [data, householdPassword],
      environment: { HOUSEHOLD_USER: process.env.HOUSEHOLD_USER || "household" },
      // `.site` is a copy of web/dist made by deploy.mjs. The Worker runs before any asset is
      // served, so the login is checked first; it maps `/` to index.html itself.
      assets: {
        directory: ".site",
        htmlHandling: "none",
        notFoundHandling: "none",
        runWorkerFirst: true,
      },
      ...(domain ? { domain, url: false } : { url: true }),
    });

    return {
      url: domain ? `https://${domain}` : worker.url,
      worker: worker.nodes.worker.scriptName,
    };
  },
});
