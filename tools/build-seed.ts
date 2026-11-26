// Convert the legacy catalog into an initial household store document.
//
//   pnpm seed                      # validate and print a summary
//   pnpm seed data/store.seed.json # also write the document (refuses to overwrite)
//
// This never touches a live store. Importing the output is a separate, deliberate step.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { convertLegacyCatalog } from "../shared/seed.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalogPath = join(root, "web/data/meals.json");
const publicPath = join(root, "web/public");
const outputPath = process.argv[2] ? resolve(process.argv[2]) : undefined;

const catalog: unknown = JSON.parse(await readFile(catalogPath, "utf8"));
const result = convertLegacyCatalog(catalog, {
  imageExists: (path) => existsSync(join(publicPath, path)),
});

if (!result.ok) {
  console.error(`Could not convert ${catalogPath}:`);
  for (const error of result.errors) console.error(`  - ${error}`);
  process.exit(1);
}

const { store } = result;
console.log(`Converted ${store.recipes.length} recipes; usual dinners: ${JSON.stringify(store.settings.usualDinners)}.`);

if (outputPath) {
  await mkdir(dirname(outputPath), { recursive: true });
  try {
    await writeFile(outputPath, `${JSON.stringify(store, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    console.error(`${outputPath} already exists; refusing to overwrite it.`);
    process.exit(1);
  }
  console.log(`Wrote ${outputPath}`);
}
