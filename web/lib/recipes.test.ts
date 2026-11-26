import { describe, expect, it } from "vitest";
import type { Recipe, Store } from "@shared/types.ts";
import { validateStore } from "@shared/validation.ts";
import {
  addRecipe,
  archivedRecipes,
  archiveRecipe,
  checkRecipeForm,
  EMPTY_RECIPE_FORM,
  filterRecipes,
  formFromRecipe,
  isRecipeForm,
  knownCuisines,
  knownPeople,
  newRecipeId,
  recipeFromForm,
  restoreRecipe,
  sameRecipeForm,
  updateRecipe,
  type RecipeForm,
} from "@/lib/recipes";

const NOW = new Date("2026-11-25T02:30:00Z");

const tacos: Recipe = { id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [] };
const curry: Recipe = {
  id: "curry",
  name: "Curry",
  cuisine: "Indian",
  difficulty: "hard",
  dislikedBy: ["Sam"],
  seasonal: "Winter",
  image: "/assets/curry.webp",
  sourceUrl: "https://example.com/curry",
  ingredients: ["1 onion", "2 tbsp curry paste"],
  instructions: "Fry the onion.\nAdd the paste.",
  notes: "Double it",
};
const stew: Recipe = { ...tacos, id: "stew", name: "Stew", cuisine: "Irish", archivedAt: "2026-10-01T00:00:00.000Z" };

const store: Store = {
  schemaVersion: 1,
  rev: 3,
  settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7 },
  recipes: [tacos, curry, stew],
  preparations: [
    { id: "p1", recipeId: "curry", recipeNameAtTime: "Curry", preparedOn: "2026-11-20", recordedAt: "2026-11-21T03:00:00Z" },
  ],
};

const form = (overrides: Partial<RecipeForm> = {}): RecipeForm => ({ ...EMPTY_RECIPE_FORM, name: "Soup", ...overrides });
const valid = (candidate: Store) => validateStore(candidate, { now: NOW });

describe("the recipe form", () => {
  it("starts a new recipe as an easy meal of various cuisine that needs only a name", () => {
    expect(checkRecipeForm(form(), store.recipes)).toEqual({});
    expect(recipeFromForm(form(), "soup-1")).toEqual({
      id: "soup-1",
      name: "Soup",
      cuisine: "Various",
      difficulty: "easy",
      dislikedBy: [],
    });
  });

  it("reproduces a full recipe exactly when nothing is changed", () => {
    expect(recipeFromForm(formFromRecipe(curry), curry.id)).toEqual(curry);
    expect(recipeFromForm(formFromRecipe(stew), stew.id, stew.archivedAt)).toEqual(stew);
  });

  it("tidies what was typed", () => {
    const typed = form({
      name: "  Lentil soup ",
      cuisine: " French ",
      dislikedBy: ["Sam", " Sam ", ""],
      seasonal: "  ",
      sourceUrl: " example.com/soup ",
      ingredients: " 1 cup lentils \n\n  water\n",
      instructions: "\nSimmer.\n",
      notes: " ",
    });

    expect(recipeFromForm(typed, "x")).toEqual({
      id: "x",
      name: "Lentil soup",
      cuisine: "French",
      difficulty: "easy",
      dislikedBy: ["Sam"],
      sourceUrl: "https://example.com/soup",
      ingredients: ["1 cup lentils", "water"],
      instructions: "Simmer.",
    });
  });

  it("names the field for each thing that would not save", () => {
    expect(checkRecipeForm(form({ name: " " }), [])).toEqual({ name: "Give the recipe a name." });
    expect(checkRecipeForm(form({ cuisine: "" }), [])).toHaveProperty("cuisine");
    expect(checkRecipeForm(form({ sourceUrl: "javascript:alert(1)" }), [])).toHaveProperty("sourceUrl");
    expect(checkRecipeForm(form({ sourceUrl: "not a link" }), [])).toHaveProperty("sourceUrl");
    expect(checkRecipeForm(form({ ingredients: "x".repeat(301) }), [])).toHaveProperty("ingredients");
    expect(checkRecipeForm(form({ ingredients: "salt\n".repeat(101) }), [])).toHaveProperty("ingredients");
    expect(checkRecipeForm(form({ notes: "x".repeat(2001) }), [])).toHaveProperty("notes");
    expect(checkRecipeForm(form({ instructions: "x".repeat(20_001) }), [])).toHaveProperty("instructions");
  });

  it("refuses a second recipe with the same name, pointing to the archive when it is there", () => {
    expect(checkRecipeForm(form({ name: "tacos" }), store.recipes).name).toContain("already a recipe called “Tacos”");
    expect(checkRecipeForm(form({ name: "Stew" }), store.recipes).name).toContain("archived");
    // A recipe keeps its own name when edited.
    expect(checkRecipeForm(formFromRecipe(tacos), [curry, stew])).toEqual({});
  });

  it("accepts every form that passes its checks as valid household data", () => {
    const accepted = form({ sourceUrl: "example.com/a b", ingredients: "x".repeat(300), notes: "x".repeat(2000) });
    expect(checkRecipeForm(accepted, store.recipes)).toEqual({});
    expect(valid(addRecipe(store, recipeFromForm(accepted, "soup-1"))).ok).toBe(true);
  });

  it("compares drafts by what they would save and recognizes stored drafts", () => {
    expect(sameRecipeForm(form(), form({ name: "Soup ", notes: "  " }))).toBe(true);
    expect(sameRecipeForm(form(), form({ notes: "More salt" }))).toBe(false);
    expect(isRecipeForm(JSON.parse(JSON.stringify(formFromRecipe(curry))))).toBe(true);
    expect(isRecipeForm({ ...form(), difficulty: "extreme" })).toBe(false);
    expect(isRecipeForm({ name: "Soup" })).toBe(false);
    expect(isRecipeForm(null)).toBe(false);
  });
});

describe("recipe IDs", () => {
  it("are readable, valid, and distinct for the same name", () => {
    const first = newRecipeId("Mom's Chili & Cornbread!", "3f2a9c1e-0000-4000-8000-000000000000");
    const second = newRecipeId("Mom's Chili & Cornbread!", "77b0d2aa-0000-4000-8000-000000000000");

    expect(first).toBe("mom-s-chili-cornbread-3f2a9c1e");
    expect(second).not.toBe(first);
    expect(newRecipeId("餃子", "3f2a9c1e-0000")).toBe("recipe-3f2a9c1e");
    expect(newRecipeId("x".repeat(120), "3f2a9c1e-0000").length).toBeLessThanOrEqual(100);
    for (const id of [first, second, newRecipeId("餃子", "3f2a9c1e-0000")]) {
      expect(valid(addRecipe(store, recipeFromForm(form(), id))).ok).toBe(true);
    }
  });
});

describe("catalog edits", () => {
  it("adds a recipe once, even when the same save is applied again", () => {
    const soup = recipeFromForm(form(), "soup-1");
    const added = addRecipe(store, soup);

    expect(added.recipes.map((recipe) => recipe.id)).toEqual(["tacos", "curry", "stew", "soup-1"]);
    expect(addRecipe(added, soup)).toBe(added);
    expect(store.recipes).toHaveLength(3);
    expect(valid(added).ok).toBe(true);
  });

  it("renames by ID, leaving history, other recipes, and archived state alone", () => {
    const renamed = updateRecipe(store, "curry", { ...formFromRecipe(curry), name: "Green curry", notes: "" });

    expect(renamed.recipes[1]).toEqual({ ...curry, name: "Green curry", notes: undefined });
    expect("notes" in renamed.recipes[1]).toBe(false);
    expect(renamed.recipes[0]).toBe(tacos);
    expect(renamed.preparations).toBe(store.preparations);
    expect(updateRecipe(store, "stew", formFromRecipe(stew)).recipes[2]).toEqual(stew);
    expect(valid(renamed).ok).toBe(true);
  });

  it("archives and restores without losing the recipe or its history", () => {
    const archived = archiveRecipe(store, "curry", "2026-11-25T02:30:00.000Z");

    expect(archived.recipes[1]).toEqual({ ...curry, archivedAt: "2026-11-25T02:30:00.000Z" });
    expect(archivedRecipes(archived).map((recipe) => recipe.name)).toEqual(["Curry", "Stew"]);
    expect(archived.preparations).toBe(store.preparations);
    expect(valid(archived).ok).toBe(true);
    // Archiving again keeps the first date.
    expect(archiveRecipe(archived, "curry", "2027-01-01T00:00:00.000Z").recipes[1].archivedAt).toBe("2026-11-25T02:30:00.000Z");

    const restored = restoreRecipe(archived, "curry");
    expect(restored.recipes[1]).toEqual(curry);
    expect(restoreRecipe(restored, "curry").recipes[1]).toEqual(curry);
  });
});

describe("browsing", () => {
  it("offers cuisines by popularity and everyone named in a dislike", () => {
    const recipes = [tacos, { ...tacos, id: "t2" }, curry, { ...curry, id: "c2", dislikedBy: ["Lena", "Sam"] }, stew];

    expect(knownCuisines(recipes)).toEqual(["Indian", "Mexican", "Irish"]);
    expect(knownPeople(recipes)).toEqual(["Lena", "Sam"]);
  });

  it("searches name and cuisine, filters by difficulty, and sorts by name", () => {
    const recipes = [tacos, curry, { ...tacos, id: "dal", name: "Dal", cuisine: "Indian" }];

    expect(filterRecipes(recipes, "", "all").map((recipe) => recipe.name)).toEqual(["Curry", "Dal", "Tacos"]);
    expect(filterRecipes(recipes, " INDIAN ", "all").map((recipe) => recipe.name)).toEqual(["Curry", "Dal"]);
    expect(filterRecipes(recipes, "indian", "hard").map((recipe) => recipe.name)).toEqual(["Curry"]);
    expect(filterRecipes(recipes, "pizza", "all")).toEqual([]);
  });
});
