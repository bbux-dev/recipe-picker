import { difficulties, type Difficulty, type Recipe, type Store } from "@shared/types.ts";
import { isSourceUrl, LIMITS } from "@shared/validation.ts";

/** What the recipe form edits. Text fields hold what was typed; `recipeFromForm` tidies them. */
export type RecipeForm = {
  name: string;
  cuisine: string;
  difficulty: Difficulty;
  dislikedBy: string[];
  seasonal: string;
  sourceUrl: string;
  /** One ingredient per line. */
  ingredients: string;
  instructions: string;
  notes: string;
  /** A saved image path. A newly chosen photo is uploaded first and its path placed here. */
  image?: string;
};

type RecipeFormField = "name" | "cuisine" | "sourceUrl" | "ingredients" | "instructions" | "notes";
export type RecipeFormErrors = Partial<Record<RecipeFormField, string>>;

export const EMPTY_RECIPE_FORM: RecipeForm = {
  name: "",
  cuisine: "Various",
  difficulty: "easy",
  dislikedBy: [],
  seasonal: "",
  sourceUrl: "",
  ingredients: "",
  instructions: "",
  notes: "",
};

export function formFromRecipe(recipe: Recipe): RecipeForm {
  return {
    name: recipe.name,
    cuisine: recipe.cuisine,
    difficulty: recipe.difficulty,
    dislikedBy: [...recipe.dislikedBy],
    seasonal: recipe.seasonal ?? "",
    sourceUrl: recipe.sourceUrl ?? "",
    ingredients: (recipe.ingredients ?? []).join("\n"),
    instructions: recipe.instructions ?? "",
    notes: recipe.notes ?? "",
    image: recipe.image,
  };
}

/** Whether a value read back from device storage is a usable form draft. */
export function isRecipeForm(value: unknown): value is RecipeForm {
  if (value === null || typeof value !== "object") return false;
  const form = value as Record<string, unknown>;
  const text = ["name", "cuisine", "seasonal", "sourceUrl", "ingredients", "instructions", "notes"];
  return (
    text.every((key) => typeof form[key] === "string") &&
    difficulties.includes(form.difficulty as never) &&
    Array.isArray(form.dislikedBy) &&
    form.dislikedBy.every((person) => typeof person === "string") &&
    (form.image === undefined || typeof form.image === "string")
  );
}

/** Whether two forms would save the same recipe. */
export function sameRecipeForm(a: RecipeForm, b: RecipeForm) {
  return JSON.stringify(recipeFromForm(a, "x")) === JSON.stringify(recipeFromForm(b, "x"));
}

const ingredientLines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** A link typed without its scheme, such as `example.com/soup`, is taken as https. */
function normalizeSourceUrl(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * Problems to show beside the form's fields. `others` are the household's other recipes, so a
 * second recipe with the same name is caught before it confuses the catalog and history.
 */
export function checkRecipeForm(form: RecipeForm, others: readonly Recipe[]): RecipeFormErrors {
  const errors: RecipeFormErrors = {};
  const name = form.name.trim();

  if (!name) errors.name = "Give the recipe a name.";
  else if (name.length > LIMITS.name) errors.name = `Use ${LIMITS.name} characters or fewer.`;
  else {
    const clash = others.find((recipe) => recipe.name.toLowerCase() === name.toLowerCase());
    if (clash?.archivedAt) errors.name = `“${clash.name}” is in your archived recipes. Restore it instead.`;
    else if (clash) errors.name = `There is already a recipe called “${clash.name}”.`;
  }

  if (!form.cuisine.trim()) errors.cuisine = "Choose or enter a cuisine.";
  else if (form.cuisine.trim().length > LIMITS.cuisine) errors.cuisine = `Use ${LIMITS.cuisine} characters or fewer.`;

  const sourceUrl = normalizeSourceUrl(form.sourceUrl);
  if (sourceUrl && !isSourceUrl(sourceUrl)) errors.sourceUrl = "Enter a web link, such as https://example.com/recipe.";

  const lines = ingredientLines(form.ingredients);
  if (lines.length > LIMITS.ingredients) errors.ingredients = `List ${LIMITS.ingredients} ingredients or fewer.`;
  else if (lines.some((line) => line.length > LIMITS.ingredient)) {
    errors.ingredients = `Keep each ingredient to ${LIMITS.ingredient} characters or fewer.`;
  }

  if (form.instructions.trim().length > LIMITS.instructions) {
    errors.instructions = `Use ${LIMITS.instructions.toLocaleString("en-US")} characters or fewer.`;
  }
  if (form.notes.trim().length > LIMITS.notes) errors.notes = `Use ${LIMITS.notes.toLocaleString("en-US")} characters or fewer.`;

  return errors;
}

/** The stored recipe for a form: text trimmed, and optional fields left out when empty. */
export function recipeFromForm(form: RecipeForm, id: string, archivedAt?: string): Recipe {
  const recipe: Recipe = {
    id,
    name: form.name.trim(),
    cuisine: form.cuisine.trim(),
    difficulty: form.difficulty,
    dislikedBy: [...new Set(form.dislikedBy.map((person) => person.trim()).filter(Boolean))],
  };
  const ingredients = ingredientLines(form.ingredients);
  const sourceUrl = normalizeSourceUrl(form.sourceUrl);

  if (form.seasonal.trim()) recipe.seasonal = form.seasonal.trim();
  if (form.image) recipe.image = form.image;
  if (sourceUrl) recipe.sourceUrl = sourceUrl;
  if (ingredients.length > 0) recipe.ingredients = ingredients;
  if (form.instructions.trim()) recipe.instructions = form.instructions.trim();
  if (form.notes.trim()) recipe.notes = form.notes.trim();
  if (archivedAt !== undefined) recipe.archivedAt = archivedAt;
  return recipe;
}

/**
 * An ID for a new recipe: readable, and unique through `unique`, which the caller creates when
 * the form is submitted (for example `crypto.randomUUID()`). IDs never change afterwards.
 */
export function newRecipeId(name: string, unique: string) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 40)
    .replace(/-$/, "");
  const suffix = unique.replace(/[^A-Za-z0-9]/g, "").slice(0, 8);
  return slug ? `${slug}-${suffix}` : `recipe-${suffix}`;
}

/** Add a recipe. A retried save carrying the same ID does not add it twice. */
export function addRecipe(store: Store, recipe: Recipe): Store {
  if (store.recipes.some((entry) => entry.id === recipe.id)) return store;
  return { ...store, recipes: [...store.recipes, recipe] };
}

/** Replace a recipe's details by ID. Its ID, archived state, and cooking history are untouched. */
export function updateRecipe(store: Store, id: string, form: RecipeForm): Store {
  return {
    ...store,
    recipes: store.recipes.map((entry) => (entry.id === id ? recipeFromForm(form, id, entry.archivedAt) : entry)),
  };
}

/** Take a recipe out of suggestions and the everyday catalog. Its history stays readable. */
export function archiveRecipe(store: Store, id: string, archivedAt: string): Store {
  return {
    ...store,
    recipes: store.recipes.map((entry) => (entry.id === id && !entry.archivedAt ? { ...entry, archivedAt } : entry)),
  };
}

export function restoreRecipe(store: Store, id: string): Store {
  return {
    ...store,
    recipes: store.recipes.map((entry) => {
      if (entry.id !== id || entry.archivedAt === undefined) return entry;
      const restored = { ...entry };
      delete restored.archivedAt;
      return restored;
    }),
  };
}

export function archivedRecipes(store: Store): Recipe[] {
  return store.recipes
    .filter((recipe) => recipe.archivedAt !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Cuisines already in use, most common first, for one-tap choices in the form. */
export function knownCuisines(recipes: readonly Recipe[]) {
  const counts = new Map<string, number>();
  for (const recipe of recipes) counts.set(recipe.cuisine, (counts.get(recipe.cuisine) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([cuisine]) => cuisine);
}

/** Everyone named as disliking some recipe. */
export function knownPeople(recipes: readonly Recipe[]) {
  return [...new Set(recipes.flatMap((recipe) => recipe.dislikedBy))].sort((a, b) => a.localeCompare(b));
}

export type DifficultyFilter = "all" | Difficulty;

/** Recipes matching a search over name and cuisine, sorted by name. */
export function filterRecipes(recipes: readonly Recipe[], query: string, difficulty: DifficultyFilter) {
  const term = query.trim().toLowerCase();
  return recipes
    .filter(
      (recipe) =>
        (difficulty === "all" || recipe.difficulty === difficulty) &&
        (!term || `${recipe.name} ${recipe.cuisine}`.toLowerCase().includes(term)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** How much effort a recipe is, in the words shown beside it. */
export const difficultyLabels = {
  easy: "Easy night",
  medium: "A little cooking",
  hard: "Weekend energy",
} as const satisfies Record<Difficulty, string>;
