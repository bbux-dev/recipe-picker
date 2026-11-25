import { DEFAULT_SETTINGS, difficulties, SCHEMA_VERSION, type Difficulty, type Recipe, type Store } from "./types.ts";
import { validateStore } from "./validation.ts";

export type SeedOptions = {
  /** Current instant, passed to store validation. */
  now: Date;
  /** When given, every converted image path (such as `/assets/tacos.webp`) must exist. */
  imageExists?: (path: string) => boolean;
};

export type SeedResult = { ok: true; store: Store } | { ok: false; errors: string[] };

/**
 * The ID the pre-history web loader derived from a recipe name. Used only to persist
 * existing IDs during seed conversion; nothing else may derive an ID from a name.
 */
export function legacyRecipeId(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/** Legacy entries name `.png` (sometimes `.png.png`) files that ship as WebP. */
function legacyImagePath(image: string) {
  return `/${image.replace(/^\//, "").replace(/\.png\.png$/, ".png").replace(/\.png$/, ".webp")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Convert the legacy `meals.json` catalog (`ethnicity`, `disliked_by`, guessed image
 * extensions) into an initial store with persisted IDs and empty preparation history.
 * Pure and deterministic: the same catalog always produces the same document.
 */
export function convertLegacyCatalog(catalog: unknown, { now, imageExists }: SeedOptions): SeedResult {
  if (!Array.isArray(catalog)) return { ok: false, errors: ["The legacy catalog must be a JSON array of meals."] };

  const errors: string[] = [];
  const recipes: Recipe[] = [];
  const namesById = new Map<string, string>();

  catalog.forEach((entry: unknown, index) => {
    const label = `meals[${index}]`;
    if (!isRecord(entry) || typeof entry.name !== "string" || !entry.name.trim()) {
      errors.push(`${label}: needs a name.`);
      return;
    }
    const name = entry.name.trim();
    const where = `${label} (${name})`;

    const id = legacyRecipeId(name);
    if (!id) errors.push(`${where}: the name must contain a letter or digit to form an ID.`);
    const clash = namesById.get(id);
    if (clash !== undefined) errors.push(`${where}: has the same ID "${id}" as "${clash}".`);
    namesById.set(id, name);

    let difficulty: Difficulty = "easy";
    if (difficulties.includes(entry.difficulty as never)) difficulty = entry.difficulty as Difficulty;
    else if (entry.difficulty !== undefined && entry.difficulty !== "") {
      errors.push(`${where}: difficulty must be easy, medium, or hard.`);
    }

    const dislikedBy = entry.disliked_by ?? [];
    if (!Array.isArray(dislikedBy) || !dislikedBy.every((person) => typeof person === "string")) {
      errors.push(`${where}: disliked_by must be a list of names.`);
    }

    const recipe: Recipe = {
      id,
      name,
      cuisine: typeof entry.ethnicity === "string" && entry.ethnicity.trim() ? entry.ethnicity.trim() : "Various",
      difficulty,
      dislikedBy: Array.isArray(dislikedBy) ? [...new Set(dislikedBy.map((person) => String(person).trim()))] : [],
    };

    if (typeof entry.seasonal === "string" && entry.seasonal.trim()) recipe.seasonal = entry.seasonal.trim();

    if (typeof entry.image === "string" && entry.image) {
      recipe.image = legacyImagePath(entry.image);
      if (imageExists && !imageExists(recipe.image)) {
        errors.push(`${where}: image ${recipe.image} does not exist.`);
      }
    } else if (entry.image !== undefined && entry.image !== "") {
      errors.push(`${where}: image must be a file path.`);
    }

    recipes.push(recipe);
  });

  if (errors.length > 0) return { ok: false, errors };

  const validation = validateStore(
    { schemaVersion: SCHEMA_VERSION, rev: 0, settings: { ...DEFAULT_SETTINGS }, recipes, preparations: [] },
    { now },
  );
  return validation.ok ? validation : { ok: false, errors: validation.errors };
}
