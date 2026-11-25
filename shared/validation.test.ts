import { describe, expect, it } from "vitest";
import type { Preparation, Recipe, Store } from "./types.ts";
import { LIMITS, validateStore } from "./validation.ts";

// 6:30 pm on 2026-11-24 in Los Angeles; already 2026-11-25 in UTC.
const now = new Date("2026-11-25T02:30:00Z");

function recipe(overrides: Partial<Recipe> = {}): Recipe {
  return { id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [], ...overrides };
}

function preparation(overrides: Partial<Preparation> = {}): Preparation {
  return {
    id: "3f2b8c0e-6f0a-4c1d-9a51-0d6a4a3f7b10",
    recipeId: "tacos",
    recipeNameAtTime: "Tacos",
    preparedOn: "2026-11-23",
    recordedAt: "2026-11-24T03:10:00Z",
    ...overrides,
  };
}

function store(overrides: Partial<Store> = {}): Store {
  return {
    schemaVersion: 1,
    rev: 3,
    settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7 },
    recipes: [recipe()],
    preparations: [preparation()],
    ...overrides,
  };
}

function errorsFor(value: unknown) {
  const result = validateStore(value, { now });
  return result.ok ? [] : result.errors;
}

describe("validateStore", () => {
  it("accepts a complete store and returns it unchanged", () => {
    const value = store({
      recipes: [
        recipe({
          seasonal: "Sept-Mar",
          image: "/assets/tacos.webp",
          sourceUrl: "https://example.com/tacos?serves=4",
          ingredients: ["8 tortillas", "1 can black beans"],
          instructions: "Warm the tortillas.\nFill and serve.",
          notes: "Double the salsa.",
          archivedAt: "2026-11-01T12:00:00.000Z",
        }),
        recipe({ id: "0b1f6c1e-8a55-4f0e-b3a8-2f4f4a2f9c11", name: "Pasta", image: "/media/k3Jd9-xQ.webp" }),
      ],
    });
    const snapshot = structuredClone(value);

    const result = validateStore(value, { now });

    expect(result).toEqual({ ok: true, store: snapshot });
  });

  it("accepts an empty household", () => {
    expect(validateStore(store({ rev: 0, recipes: [], preparations: [] }), { now }).ok).toBe(true);
  });

  it.each([null, "store", 42, []])("reports %j as not a store", (value) => {
    expect(validateStore(value, { now })).toMatchObject({ ok: false, reason: "not-a-store" });
  });

  it("distinguishes an incompatible schema version from invalid content", () => {
    expect(validateStore({ ...store(), schemaVersion: 2 }, { now })).toMatchObject({
      ok: false,
      reason: "incompatible-version",
      errors: [expect.stringContaining("expected 1 but found 2")],
    });
    // The legacy catalog shape has no version at all.
    expect(validateStore({ recipes: [] }, { now })).toMatchObject({ ok: false, reason: "incompatible-version" });
    expect(validateStore(store({ rev: -1 }), { now })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it.each([-1, 1.5, "3", null])("rejects rev %j", (rev) => {
    expect(errorsFor({ ...store(), rev })).toEqual(["rev: must be a whole number of zero or more."]);
  });

  it("rejects unusable settings", () => {
    expect(errorsFor(store({ settings: { timeZone: "Pacific", repeatCooldownDays: 7 } }))).toEqual([
      "settings.timeZone: must be a time zone such as America/Los_Angeles.",
    ]);
    for (const repeatCooldownDays of [-1, 2.5, LIMITS.cooldownDays + 1]) {
      expect(errorsFor(store({ settings: { timeZone: "UTC", repeatCooldownDays } }))).toEqual([
        "settings.repeatCooldownDays: must be a whole number from 0 to 365.",
      ]);
    }
    expect(errorsFor({ ...store(), settings: undefined })).toEqual(["settings: is required."]);
  });

  it("names the recipe field that is wrong", () => {
    const cases: [Partial<Record<keyof Recipe, unknown>>, string][] = [
      [{ name: "  " }, "recipes[0].name: is required."],
      [{ name: " Tacos" }, "recipes[0].name: must not start or end with whitespace."],
      [{ name: "x".repeat(121) }, "recipes[0].name: must be 120 characters or fewer."],
      [{ cuisine: "" }, "recipes[0].cuisine: is required."],
      [{ difficulty: "extreme" }, "recipes[0].difficulty: must be easy, medium, or hard."],
      [{ dislikedBy: "Jane" }, "recipes[0].dislikedBy: must be a list of people."],
      [{ dislikedBy: ["Jane", "Jane"] }, "recipes[0].dislikedBy: must not repeat a person."],
      [{ dislikedBy: [""] }, "recipes[0].dislikedBy[0]: is required."],
      [{ seasonal: "" }, "recipes[0].seasonal: must be non-empty text when present."],
      [{ ingredients: "beans" }, "recipes[0].ingredients: must be a list of text lines."],
      [{ ingredients: ["beans", 3] }, "recipes[0].ingredients[1]: is required."],
      [{ instructions: 5 }, "recipes[0].instructions: must be non-empty text when present."],
      [{ notes: "x".repeat(2001) }, "recipes[0].notes: must be 2000 characters or fewer."],
      [{ archivedAt: "2026-11-01" }, "recipes[0].archivedAt: must be a UTC timestamp such as 2026-01-31T18:30:00Z."],
    ];

    for (const [overrides, message] of cases) {
      expect(errorsFor(store({ recipes: [{ ...recipe(), ...overrides } as Recipe] }))).toEqual([message]);
    }
  });

  it.each([
    "assets/tacos.webp",
    "/assets/../secret.webp",
    "/assets/nested/tacos.webp",
    "/other/tacos.webp",
    "/media/tacos.svg",
    "https://example.com/tacos.webp",
    "//example.com/assets/tacos.webp",
    "data:image/webp;base64,AAAA",
  ])("rejects image path %j", (image) => {
    expect(errorsFor(store({ recipes: [recipe({ image })] }))).toEqual([
      "recipes[0].image: must be an image path under /assets/ or /media/.",
    ]);
  });

  it.each(["javascript:alert(1)", "ftp://example.com/recipe", "example.com/recipe", "/recipes/tacos", " https://example.com"])(
    "rejects source link %j",
    (sourceUrl) => {
      expect(errorsFor(store({ recipes: [recipe({ sourceUrl })] }))).toEqual([
        "recipes[0].sourceUrl: must be an http or https link.",
      ]);
    },
  );

  it("rejects missing, malformed, and repeated IDs", () => {
    expect(errorsFor(store({ recipes: [recipe(), recipe({ name: "Other tacos" })] }))).toEqual([
      'recipes[1].id: repeats the ID "tacos".',
    ]);
    expect(errorsFor(store({ recipes: [recipe(), recipe({ id: "fish tacos" })] }))).toEqual([
      "recipes[1].id: must be at most 100 letters, digits, hyphens, or underscores.",
    ]);
    expect(errorsFor(store({ recipes: [recipe(), { ...recipe(), id: undefined } as unknown as Recipe] }))).toEqual([
      "recipes[1].id: is required.",
    ]);
    expect(errorsFor(store({ preparations: [preparation(), preparation()] }))).toEqual([
      'preparations[1].id: repeats the ID "3f2b8c0e-6f0a-4c1d-9a51-0d6a4a3f7b10".',
    ]);
  });

  it("allows two recipes to share a name, because the ID is the identity", () => {
    expect(validateStore(store({ recipes: [recipe(), recipe({ id: "tacos-2" })] }), { now }).ok).toBe(true);
  });

  it("rejects fields it does not recognize, such as legacy catalog names", () => {
    const legacy = { ...recipe(), ethnicity: "Mexican", disliked_by: [] };
    expect(errorsFor(store({ recipes: [legacy as Recipe] }))).toEqual([
      "recipes[0].ethnicity: is not a recognized field.",
      "recipes[0].disliked_by: is not a recognized field.",
    ]);
    expect(errorsFor({ ...store(), people: [] })).toEqual(["store.people: is not a recognized field."]);
  });

  it("requires each preparation to refer to a catalog recipe", () => {
    expect(errorsFor(store({ preparations: [preparation({ recipeId: "pasta" })] }))).toEqual([
      "preparations[0].recipeId: must refer to a recipe in the catalog.",
    ]);
  });

  it("keeps history valid when its recipe is renamed or archived", () => {
    const renamed = recipe({ name: "Street Tacos", archivedAt: "2026-11-20T00:00:00Z" });
    const result = validateStore(store({ recipes: [renamed] }), { now });

    expect(result.ok).toBe(true);
    expect(result.ok && result.store.preparations[0]).toMatchObject({ recipeId: "tacos", recipeNameAtTime: "Tacos" });
  });

  it("allows several preparations of one recipe on the same date", () => {
    const second = preparation({ id: "second", notes: "Lunch leftovers remade for dinner" });
    expect(validateStore(store({ preparations: [preparation(), second] }), { now }).ok).toBe(true);
  });

  it.each(["2026-02-30", "11/23/2026", "2026-11-23T00:00:00Z", ""])("rejects preparation date %j", (preparedOn) => {
    expect(errorsFor(store({ preparations: [preparation({ preparedOn })] }))).toEqual([
      "preparations[0].preparedOn: must be a real calendar date written as YYYY-MM-DD.",
    ]);
  });

  it("judges future dates by the household calendar, not UTC", () => {
    const today = store({ preparations: [preparation({ preparedOn: "2026-11-24" })] });
    const tomorrow = store({ preparations: [preparation({ preparedOn: "2026-11-25" })] });

    expect(validateStore(today, { now }).ok).toBe(true);
    expect(errorsFor(tomorrow)).toEqual(["preparations[0].preparedOn: must not be after today (2026-11-24)."]);
    // The same document is acceptable for a household whose calendar has already rolled over.
    const utcHousehold = { ...tomorrow, settings: { timeZone: "UTC", repeatCooldownDays: 7 } };
    expect(validateStore(utcHousehold, { now }).ok).toBe(true);
  });

  it("rejects a recordedAt that is not a UTC timestamp", () => {
    expect(errorsFor(store({ preparations: [preparation({ recordedAt: "2026-11-24T03:10:00-08:00" })] }))).toEqual([
      "preparations[0].recordedAt: must be a UTC timestamp such as 2026-01-31T18:30:00Z.",
    ]);
  });

  it("rejects non-list collections and non-object entries", () => {
    expect(errorsFor({ ...store(), recipes: {}, preparations: [] })).toEqual(["recipes: must be a list."]);
    expect(errorsFor({ ...store(), preparations: null })).toEqual(["preparations: must be a list."]);
    expect(errorsFor({ ...store(), recipes: [recipe(), null] })).toEqual(["recipes[1]: must be a recipe object."]);
  });

  it("summarizes a badly broken document instead of listing every problem", () => {
    const recipes = Array.from({ length: 40 }, (_, index) => recipe({ id: `r${index}`, name: "" }));
    const errors = errorsFor(store({ recipes, preparations: [] }));

    expect(errors).toHaveLength(26);
    expect(errors.at(-1)).toBe("…and 15 more problems.");
  });
});
