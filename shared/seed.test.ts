import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { convertLegacyCatalog, legacyRecipeId } from "./seed.ts";
import { validateStore } from "./validation.ts";

const catalogPath = fileURLToPath(new URL("../web/data/meals.json", import.meta.url));
const publicPath = fileURLToPath(new URL("../web/public", import.meta.url));
const catalog = JSON.parse(readFileSync(catalogPath, "utf8")) as Record<string, unknown>[];
const imageExists = (path: string) => existsSync(`${publicPath}${path}`);

function convert(value: unknown, exists?: (path: string) => boolean) {
  const result = convertLegacyCatalog(value, { imageExists: exists });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.store;
}

function errorsFor(value: unknown, exists?: (path: string) => boolean) {
  const result = convertLegacyCatalog(value, { imageExists: exists });
  return result.ok ? [] : result.errors;
}

describe("convertLegacyCatalog with the shipped catalog", () => {
  const store = convert(catalog, imageExists);

  it("converts every recipe in order with no planned weeks and the default settings", () => {
    expect(store.recipes.map((recipe) => recipe.name)).toEqual(catalog.map((meal) => meal.name));
    expect(store.recipes).toHaveLength(44);
    expect(store.weeks).toEqual([]);
    expect(store.places).toEqual([]);
    expect(store).toMatchObject({
      schemaVersion: 2,
      rev: 0,
      // Friday starts as a dinner out; a household sets its other usual dinners in the app.
      settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners: { fri: { kind: "out" } } },
    });
  });

  it("retains each recipe's cuisine, difficulty, dislikes, and season", () => {
    store.recipes.forEach((recipe, index) => {
      const legacy = catalog[index];
      expect(recipe.cuisine).toBe(legacy.ethnicity);
      expect(recipe.difficulty).toBe(legacy.difficulty);
      expect(recipe.dislikedBy).toEqual(legacy.disliked_by);
      expect(recipe.seasonal).toBe(legacy.seasonal);
    });
    expect(store.recipes.find((recipe) => recipe.name === "Soup")?.seasonal).toBe("Sept-Mar");
    expect(store.recipes.find((recipe) => recipe.name === "Risotto")?.dislikedBy).toEqual(["Jane"]);
  });

  it("stores exact image paths that all exist as shipped files", () => {
    for (const recipe of store.recipes) {
      expect(recipe.image, recipe.name).toMatch(/^\/assets\/[^/]+\.webp$/);
      expect(imageExists(recipe.image!), `${recipe.name}: ${recipe.image}`).toBe(true);
    }
    expect(store.recipes.find((recipe) => recipe.id === "tacos")?.image).toBe("/assets/tacos.webp");
  });

  it("persists the IDs the current app derives, all distinct", () => {
    const ids = store.recipes.map((recipe) => recipe.id);
    expect(new Set(ids).size).toBe(44);
    expect(ids).toEqual(catalog.map((meal) => legacyRecipeId(String(meal.name))));
    expect(ids).toContain("mash-potato-tacos");
  });

  it("is repeatable, and each result has its own settings object", () => {
    const later = convertLegacyCatalog(catalog, { imageExists });
    expect(later.ok && later.store.settings.usualDinners).not.toBe(store.settings.usualDinners);
    expect(JSON.stringify(later.ok && later.store)).toBe(JSON.stringify(store));
  });

  it("produces a document the store validator accepts", () => {
    expect(validateStore(JSON.parse(JSON.stringify(store))).ok).toBe(true);
  });
});

describe("convertLegacyCatalog", () => {
  it("applies the legacy loader's defaults and image conventions", () => {
    const store = convert([
      { name: "Plain" },
      { name: "Doubled", image: "assets/doubled.png.png", ethnicity: "", difficulty: "" },
      { name: "Modern", image: "assets/modern-123.webp", disliked_by: ["Jane", "Jane"], seasonal: " Summer " },
    ]);

    expect(store.recipes).toEqual([
      { id: "plain", name: "Plain", cuisine: "Various", difficulty: "easy", dislikedBy: [] },
      {
        id: "doubled",
        name: "Doubled",
        cuisine: "Various",
        difficulty: "easy",
        dislikedBy: [],
        image: "/assets/doubled.webp",
      },
      {
        id: "modern",
        name: "Modern",
        cuisine: "Various",
        difficulty: "easy",
        dislikedBy: ["Jane"],
        seasonal: "Summer",
        image: "/assets/modern-123.webp",
      },
    ]);
  });

  it("keeps a persisted ID when the recipe is later renamed in the store", () => {
    const store = convert([{ name: "Tacos" }]);
    const renamed = {
      ...store,
      recipes: [{ ...store.recipes[0], name: "Street Tacos" }],
      weeks: [{ weekOf: "2026-11-16", days: { fri: { kind: "recipe", recipeId: store.recipes[0].id } } }],
    };

    const result = validateStore(renamed);

    expect(result.ok && result.store.recipes[0]).toMatchObject({ id: "tacos", name: "Street Tacos" });
  });

  it("explains what is wrong with an unusable catalog", () => {
    expect(errorsFor({ meals: [] })).toEqual(["The legacy catalog must be a JSON array of meals."]);
    expect(errorsFor([{ ethnicity: "Mexican" }, "Tacos"])).toEqual(["meals[0]: needs a name.", "meals[1]: needs a name."]);
    expect(errorsFor([{ name: "Tacos" }, { name: "tacos!" }])).toEqual([
      'meals[1] (tacos!): has the same ID "tacos" as "Tacos".',
    ]);
    expect(errorsFor([{ name: "???" }])).toEqual([
      "meals[0] (???): the name must contain a letter or digit to form an ID.",
    ]);
    expect(errorsFor([{ name: "Tacos", difficulty: "tricky" }])).toEqual([
      "meals[0] (Tacos): difficulty must be easy, medium, or hard.",
    ]);
    expect(errorsFor([{ name: "Tacos", disliked_by: "Jane" }])).toEqual([
      "meals[0] (Tacos): disliked_by must be a list of names.",
    ]);
  });

  it("reports images that are missing or outside the allowed folders", () => {
    expect(errorsFor([{ name: "Tacos", image: "assets/tacos.png" }], () => false)).toEqual([
      "meals[0] (Tacos): image /assets/tacos.webp does not exist.",
    ]);
    expect(errorsFor([{ name: "Tacos", image: "../secrets/tacos.png" }])).toEqual([
      "recipes[0].image: must be an image path under /assets/ or /media/.",
    ]);
  });
});
