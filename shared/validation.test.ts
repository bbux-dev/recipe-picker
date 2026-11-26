import { describe, expect, it } from "vitest";
import type { Recipe, Store, Week } from "./types.ts";
import { LIMITS, validateStore } from "./validation.ts";

function recipe(overrides: Partial<Recipe> = {}): Recipe {
  return { id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [], ...overrides };
}

// 2026-11-23 is a Monday.
function week(overrides: Partial<Week> = {}): Week {
  return { weekOf: "2026-11-23", days: { mon: { kind: "recipe", recipeId: "tacos" }, fri: { kind: "out", place: "Andy's Sushi" } }, ...overrides };
}

function store(overrides: Partial<Store> = {}): Store {
  return {
    schemaVersion: 2,
    rev: 3,
    settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners: { fri: { kind: "out" } } },
    recipes: [recipe()],
    places: ["Andy's Sushi"],
    weeks: [week()],
    ...overrides,
  };
}

function errorsFor(value: unknown) {
  const result = validateStore(value);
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

    const result = validateStore(value);

    expect(result).toEqual({ ok: true, store: snapshot });
  });

  it("accepts an empty household", () => {
    expect(validateStore(store({ rev: 0, recipes: [], places: [], weeks: [] })).ok).toBe(true);
  });

  it.each([null, "store", 42, []])("reports %j as not a store", (value) => {
    expect(validateStore(value)).toMatchObject({ ok: false, reason: "not-a-store" });
  });

  it("distinguishes an incompatible schema version from invalid content", () => {
    expect(validateStore({ ...store(), schemaVersion: 3 })).toMatchObject({
      ok: false,
      reason: "incompatible-version",
      errors: [expect.stringContaining("expected 2 but found 3")],
    });
    // The legacy catalog shape has no version at all.
    expect(validateStore({ recipes: [] })).toMatchObject({ ok: false, reason: "incompatible-version" });
    expect(validateStore(store({ rev: -1 }))).toMatchObject({ ok: false, reason: "invalid" });
  });

  it.each([-1, 1.5, "3", null])("rejects rev %j", (rev) => {
    expect(errorsFor({ ...store(), rev })).toEqual(["rev: must be a whole number of zero or more."]);
  });

  it("rejects unusable settings", () => {
    expect(errorsFor(store({ settings: { timeZone: "Pacific", repeatCooldownDays: 7, usualDinners: {} } }))).toEqual([
      "settings.timeZone: must be a time zone such as America/Los_Angeles.",
    ]);
    for (const repeatCooldownDays of [-1, 2.5, LIMITS.cooldownDays + 1]) {
      expect(errorsFor(store({ settings: { timeZone: "UTC", repeatCooldownDays, usualDinners: {} } }))).toEqual([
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
  });

  it("allows two recipes to share a name, because the ID is the identity", () => {
    expect(validateStore(store({ recipes: [recipe(), recipe({ id: "tacos-2" })] })).ok).toBe(true);
  });

  it("rejects fields it does not recognize, such as legacy catalog names", () => {
    const legacy = { ...recipe(), ethnicity: "Mexican", disliked_by: [] };
    expect(errorsFor(store({ recipes: [legacy as Recipe] }))).toEqual([
      "recipes[0].ethnicity: is not a recognized field.",
      "recipes[0].disliked_by: is not a recognized field.",
    ]);
    expect(errorsFor({ ...store(), people: [] })).toEqual(["store.people: is not a recognized field."]);
  });

  it("requires each planned recipe to be in the catalog", () => {
    expect(errorsFor(store({ weeks: [week({ days: { tue: { kind: "recipe", recipeId: "pasta" } } })] }))).toEqual([
      "weeks[0].days.tue.recipeId: must refer to a recipe in the catalog.",
    ]);
  });

  it("keeps a planned week valid when its recipe is renamed or archived", () => {
    const renamed = recipe({ name: "Street Tacos", archivedAt: "2026-11-20T00:00:00Z" });
    expect(validateStore(store({ recipes: [renamed] })).ok).toBe(true);
  });

  it("accepts weeks in the past and the future, with any of the seven days planned or none", () => {
    const weeks = [
      week({ weekOf: "2020-01-06", days: {} }),
      week({ weekOf: "2031-03-03", days: { sat: { kind: "out" }, sun: { kind: "recipe", recipeId: "tacos" } } }),
    ];
    expect(validateStore(store({ weeks })).ok).toBe(true);
  });

  it.each(["2026-11-24", "2026-02-30", "11/23/2026", ""])("rejects %j as the start of a week", (weekOf) => {
    expect(errorsFor(store({ weeks: [week({ weekOf })] }))).toEqual([
      "weeks[0].weekOf: must be the Monday the week starts on, written as YYYY-MM-DD.",
    ]);
  });

  it("rejects a second plan for the same week", () => {
    expect(errorsFor(store({ weeks: [week(), week({ days: {} })] }))).toEqual([
      "weeks[1].weekOf: repeats the week of 2026-11-23.",
    ]);
  });

  it("names the dinner that is wrong", () => {
    const cases: [unknown, string][] = [
      [{ funday: { kind: "out" } }, "weeks[0].days.funday: is not a weekday (mon to sun)."],
      [{ mon: "tacos" }, "weeks[0].days.mon: must be a dinner object."],
      [{ mon: { kind: "takeaway" } }, 'weeks[0].days.mon.kind: must be "recipe" or "out".'],
      [{ mon: { kind: "out", place: "" } }, "weeks[0].days.mon.place: is required."],
      [{ mon: { kind: "out", place: "x".repeat(81) } }, "weeks[0].days.mon.place: must be 80 characters or fewer."],
      [{ mon: { kind: "out", recipeId: "tacos" } }, "weeks[0].days.mon.recipeId: is not a recognized field."],
      [{ mon: { kind: "recipe", recipeId: "tacos", notes: "x" } }, "weeks[0].days.mon.notes: is not a recognized field."],
    ];
    for (const [days, message] of cases) {
      expect(errorsFor(store({ weeks: [{ weekOf: "2026-11-23", days } as Week] }))).toEqual([message]);
    }
    expect(errorsFor(store({ weeks: [{ weekOf: "2026-11-23" } as Week] }))).toEqual([
      "weeks[0].days: must be an object of dinners by weekday.",
    ]);
  });

  it("checks the usual dinners the same way as planned ones", () => {
    const settings = (usualDinners: unknown) => ({ timeZone: "UTC", repeatCooldownDays: 7, usualDinners }) as Store["settings"];

    expect(validateStore(store({ settings: settings({ mon: { kind: "recipe", recipeId: "tacos" }, fri: { kind: "out", place: "Andy's Sushi" } }) })).ok).toBe(true);
    expect(errorsFor(store({ settings: settings({ mon: { kind: "recipe", recipeId: "gone" } }) }))).toEqual([
      "settings.usualDinners.mon.recipeId: must refer to a recipe in the catalog.",
    ]);
    expect(errorsFor(store({ settings: settings(undefined) }))).toEqual([
      "settings.usualDinners: must be an object of dinners by weekday.",
    ]);
  });

  it("keeps the list of places free of blanks and repeats, whatever the letter case", () => {
    expect(errorsFor(store({ places: ["Andy's Sushi", "andy's sushi"] }))).toEqual([
      'places[1]: repeats the place "andy\'s sushi".',
    ]);
    expect(errorsFor(store({ places: [" Thai Palace"] }))).toEqual(["places[0]: must not start or end with whitespace."]);
    expect(errorsFor(store({ places: [3 as unknown as string] }))).toEqual(["places[0]: is required."]);
    // A dinner may name a place that is no longer on the list.
    expect(validateStore(store({ places: [] })).ok).toBe(true);
  });

  it("rejects non-list collections and non-object entries", () => {
    expect(errorsFor({ ...store(), recipes: {}, weeks: [] })).toEqual(["recipes: must be a list."]);
    expect(errorsFor({ ...store(), weeks: null })).toEqual(["weeks: must be a list."]);
    expect(errorsFor({ ...store(), places: "Andy's Sushi" })).toEqual(["places: must be a list."]);
    expect(errorsFor({ ...store(), weeks: [null] })).toEqual(["weeks[0]: must be a week object."]);
    expect(errorsFor({ ...store(), recipes: [recipe(), null] })).toEqual(["recipes[1]: must be a recipe object."]);
  });

  it("summarizes a badly broken document instead of listing every problem", () => {
    const recipes = Array.from({ length: 40 }, (_, index) => recipe({ id: `r${index}`, name: "" }));
    const errors = errorsFor(store({ recipes, weeks: [] }));

    expect(errors).toHaveLength(26);
    expect(errors.at(-1)).toBe("…and 15 more problems.");
  });
});
