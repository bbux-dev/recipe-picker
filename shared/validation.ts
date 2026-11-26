import { isCalendarDate, isTimeZone, isUtcTimestamp, weekdayOf } from "./dates.ts";
import { difficulties, SCHEMA_VERSION, weekdays, type Store } from "./types.ts";

export const LIMITS = {
  id: 100,
  name: 120,
  cuisine: 80,
  person: 60,
  dislikedBy: 20,
  seasonal: 80,
  imagePath: 240,
  sourceUrl: 2000,
  ingredients: 100,
  ingredient: 300,
  instructions: 20_000,
  notes: 2000,
  cooldownDays: 365,
  recipes: 2000,
  place: 80,
  places: 200,
  weeks: 5000,
} as const;

export type StoreFailureReason = "not-a-store" | "incompatible-version" | "invalid";

export type StoreValidation =
  | { ok: true; store: Store }
  | { ok: false; reason: StoreFailureReason; errors: string[] };

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const IMAGE_PATTERN = /^\/(assets|media)\/[A-Za-z0-9][A-Za-z0-9._-]*\.(webp|png|jpe?g)$/;
const MAX_REPORTED_ERRORS = 25;

const RECIPE_KEYS = [
  "id",
  "name",
  "cuisine",
  "difficulty",
  "dislikedBy",
  "seasonal",
  "image",
  "sourceUrl",
  "ingredients",
  "instructions",
  "notes",
  "archivedAt",
];
const SETTINGS_KEYS = ["timeZone", "repeatCooldownDays", "usualDinners"];
const WEEK_KEYS = ["weekOf", "days"];
const STORE_KEYS = ["schemaVersion", "rev", "settings", "recipes", "places", "weeks"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isImagePath(value: unknown): value is string {
  return typeof value === "string" && value.length <= LIMITS.imagePath && IMAGE_PATTERN.test(value);
}

export function isSourceUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > LIMITS.sourceUrl || value !== value.trim()) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

class Problems {
  readonly errors: string[] = [];

  add(path: string, message: string) {
    this.errors.push(`${path}: ${message}`);
  }

  unknownKeys(path: string, value: Record<string, unknown>, allowed: readonly string[]) {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) this.add(`${path}.${key}`, "is not a recognized field.");
    }
  }

  /** Required single-line text without surrounding whitespace. */
  text(path: string, value: unknown, maxLength: number) {
    if (typeof value !== "string" || !value.trim()) return this.add(path, "is required.");
    if (value !== value.trim()) return this.add(path, "must not start or end with whitespace.");
    if (value.length > maxLength) this.add(path, `must be ${maxLength} characters or fewer.`);
  }

  optionalText(path: string, value: unknown, maxLength: number) {
    if (value === undefined) return;
    if (typeof value !== "string" || !value.trim()) return this.add(path, "must be non-empty text when present.");
    if (value.length > maxLength) this.add(path, `must be ${maxLength} characters or fewer.`);
  }

  id(path: string, value: unknown): value is string {
    if (typeof value !== "string" || !value) {
      this.add(path, "is required.");
      return false;
    }
    if (value.length > LIMITS.id || !ID_PATTERN.test(value)) {
      this.add(path, `must be at most ${LIMITS.id} letters, digits, hyphens, or underscores.`);
      return false;
    }
    return true;
  }
}

function checkRecipe(problems: Problems, path: string, recipe: unknown) {
  if (!isRecord(recipe)) return problems.add(path, "must be a recipe object.");
  problems.unknownKeys(path, recipe, RECIPE_KEYS);
  problems.text(`${path}.name`, recipe.name, LIMITS.name);
  problems.text(`${path}.cuisine`, recipe.cuisine, LIMITS.cuisine);

  if (!difficulties.includes(recipe.difficulty as never)) {
    problems.add(`${path}.difficulty`, "must be easy, medium, or hard.");
  }

  const dislikedBy = recipe.dislikedBy;
  if (!Array.isArray(dislikedBy)) {
    problems.add(`${path}.dislikedBy`, "must be a list of people.");
  } else {
    if (dislikedBy.length > LIMITS.dislikedBy) {
      problems.add(`${path}.dislikedBy`, `must list ${LIMITS.dislikedBy} people or fewer.`);
    }
    dislikedBy.forEach((person, index) => problems.text(`${path}.dislikedBy[${index}]`, person, LIMITS.person));
    if (new Set(dislikedBy).size !== dislikedBy.length) {
      problems.add(`${path}.dislikedBy`, "must not repeat a person.");
    }
  }

  problems.optionalText(`${path}.seasonal`, recipe.seasonal, LIMITS.seasonal);
  problems.optionalText(`${path}.instructions`, recipe.instructions, LIMITS.instructions);
  problems.optionalText(`${path}.notes`, recipe.notes, LIMITS.notes);

  if (recipe.image !== undefined && !isImagePath(recipe.image)) {
    problems.add(`${path}.image`, "must be an image path under /assets/ or /media/.");
  }
  if (recipe.sourceUrl !== undefined && !isSourceUrl(recipe.sourceUrl)) {
    problems.add(`${path}.sourceUrl`, "must be an http or https link.");
  }

  if (recipe.ingredients !== undefined) {
    if (!Array.isArray(recipe.ingredients)) {
      problems.add(`${path}.ingredients`, "must be a list of text lines.");
    } else {
      if (recipe.ingredients.length > LIMITS.ingredients) {
        problems.add(`${path}.ingredients`, `must have ${LIMITS.ingredients} lines or fewer.`);
      }
      recipe.ingredients.forEach((line, index) =>
        problems.text(`${path}.ingredients[${index}]`, line, LIMITS.ingredient),
      );
    }
  }

  if (recipe.archivedAt !== undefined && !isUtcTimestamp(recipe.archivedAt)) {
    problems.add(`${path}.archivedAt`, "must be a UTC timestamp such as 2026-01-31T18:30:00Z.");
  }
}

function checkDinner(problems: Problems, path: string, dinner: unknown, recipeIds: ReadonlySet<string>) {
  if (!isRecord(dinner)) return problems.add(path, "must be a dinner object.");
  if (dinner.kind === "recipe") {
    problems.unknownKeys(path, dinner, ["kind", "recipeId"]);
    if (typeof dinner.recipeId !== "string" || !recipeIds.has(dinner.recipeId)) {
      problems.add(`${path}.recipeId`, "must refer to a recipe in the catalog.");
    }
  } else if (dinner.kind === "out") {
    problems.unknownKeys(path, dinner, ["kind", "place"]);
    if (dinner.place !== undefined) problems.text(`${path}.place`, dinner.place, LIMITS.place);
  } else {
    problems.add(`${path}.kind`, 'must be "recipe" or "out".');
  }
}

/** A dinner for some or all of the days Monday to Sunday. */
function checkDays(problems: Problems, path: string, days: unknown, recipeIds: ReadonlySet<string>) {
  if (!isRecord(days)) return problems.add(path, "must be an object of dinners by weekday.");
  for (const [day, dinner] of Object.entries(days)) {
    if (!weekdays.includes(day as never)) problems.add(`${path}.${day}`, "is not a weekday (mon to sun).");
    else checkDinner(problems, `${path}.${day}`, dinner, recipeIds);
  }
}

function checkWeeks(problems: Problems, weeks: readonly unknown[], recipeIds: ReadonlySet<string>) {
  const seen = new Set<unknown>();
  weeks.forEach((week, index) => {
    const path = `weeks[${index}]`;
    if (!isRecord(week)) return problems.add(path, "must be a week object.");
    problems.unknownKeys(path, week, WEEK_KEYS);
    if (!isCalendarDate(week.weekOf) || weekdayOf(week.weekOf) !== "mon") {
      problems.add(`${path}.weekOf`, "must be the Monday the week starts on, written as YYYY-MM-DD.");
    } else if (seen.has(week.weekOf)) {
      problems.add(`${path}.weekOf`, `repeats the week of ${week.weekOf}.`);
    }
    seen.add(week.weekOf);
    checkDays(problems, `${path}.days`, week.days, recipeIds);
  });
}

function checkPlaces(problems: Problems, places: readonly unknown[]) {
  const seen = new Set<string>();
  places.forEach((place, index) => {
    problems.text(`places[${index}]`, place, LIMITS.place);
    if (typeof place !== "string") return;
    if (seen.has(place.toLowerCase())) problems.add(`places[${index}]`, `repeats the place "${place}".`);
    seen.add(place.toLowerCase());
  });
}

function checkUniqueIds(problems: Problems, path: string, items: readonly unknown[]) {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (!isRecord(item) || !problems.id(`${path}[${index}].id`, item.id)) return;
    if (seen.has(item.id)) problems.add(`${path}[${index}].id`, `repeats the ID "${item.id}".`);
    seen.add(item.id);
  });
  return seen;
}

/**
 * Validate untrusted JSON (API bodies, imports, stored documents) as a household store.
 * The input is never modified; TypeScript types alone do not validate JSON.
 */
export function validateStore(value: unknown): StoreValidation {
  if (!isRecord(value)) {
    return { ok: false, reason: "not-a-store", errors: ["The data is not a Recipe Picker store document."] };
  }
  if (value.schemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      reason: "incompatible-version",
      errors: [
        `schemaVersion: expected ${SCHEMA_VERSION} but found ${JSON.stringify(value.schemaVersion) ?? "nothing"}.`,
      ],
    };
  }

  const problems = new Problems();
  problems.unknownKeys("store", value, STORE_KEYS);

  if (!Number.isSafeInteger(value.rev) || (value.rev as number) < 0) {
    problems.add("rev", "must be a whole number of zero or more.");
  }

  const settings = value.settings;
  if (!isRecord(settings)) {
    problems.add("settings", "is required.");
  } else {
    problems.unknownKeys("settings", settings, SETTINGS_KEYS);
    if (!isTimeZone(settings.timeZone)) problems.add("settings.timeZone", "must be a time zone such as America/Los_Angeles.");

    const cooldown = settings.repeatCooldownDays;
    if (!Number.isInteger(cooldown) || (cooldown as number) < 0 || (cooldown as number) > LIMITS.cooldownDays) {
      problems.add("settings.repeatCooldownDays", `must be a whole number from 0 to ${LIMITS.cooldownDays}.`);
    }
  }

  let recipeIds: ReadonlySet<string> = new Set();
  if (!Array.isArray(value.recipes)) {
    problems.add("recipes", "must be a list.");
  } else if (value.recipes.length > LIMITS.recipes) {
    problems.add("recipes", `must have ${LIMITS.recipes} entries or fewer.`);
  } else {
    recipeIds = checkUniqueIds(problems, "recipes", value.recipes);
    value.recipes.forEach((recipe, index) => checkRecipe(problems, `recipes[${index}]`, recipe));
  }

  // Checked after the recipes, which the dinners refer to.
  if (isRecord(settings)) checkDays(problems, "settings.usualDinners", settings.usualDinners, recipeIds);

  if (!Array.isArray(value.places)) {
    problems.add("places", "must be a list.");
  } else if (value.places.length > LIMITS.places) {
    problems.add("places", `must have ${LIMITS.places} entries or fewer.`);
  } else {
    checkPlaces(problems, value.places);
  }

  if (!Array.isArray(value.weeks)) {
    problems.add("weeks", "must be a list.");
  } else if (value.weeks.length > LIMITS.weeks) {
    problems.add("weeks", `must have ${LIMITS.weeks} entries or fewer.`);
  } else {
    checkWeeks(problems, value.weeks, recipeIds);
  }

  if (problems.errors.length === 0) return { ok: true, store: value as Store };

  const errors = problems.errors.slice(0, MAX_REPORTED_ERRORS);
  const hidden = problems.errors.length - errors.length;
  if (hidden > 0) errors.push(`…and ${hidden} more problem${hidden === 1 ? "" : "s"}.`);
  return { ok: false, reason: "invalid", errors };
}
