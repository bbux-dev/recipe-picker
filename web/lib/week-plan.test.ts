import { describe, expect, it } from "vitest";
import type { Store } from "@shared/types.ts";
import { validateStore } from "@shared/validation.ts";
import { household, recipe, RECIPES, week } from "@/test/household";
import { limitConflicts } from "./meal-selection";
import {
  addPlace,
  draftWeek,
  findWeek,
  planningWeek,
  recipesOn,
  removePlace,
  sameDinner,
  saveWeek,
  setDinner,
  setDraftDinner,
  setDraftLock,
  setUsualDinner,
  shuffledDays,
  shuffleDraft,
  suggestDinner,
  type WeekDraft,
} from "./week-plan";

/** A small repeatable random source, so a failing case can be replayed from its seed. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

// 2026-11-30 is a Monday. "Today" is the Saturday before, when the week is planned.
const WEEK = "2026-11-30";
const SATURDAY = "2026-11-28";
const salmon = recipe("salmon", "Salmon with Veggie", "American");
const usual = { mon: { kind: "recipe", recipeId: "salmon" }, fri: { kind: "out" } } as const;

function home(overrides: Partial<Store> = {}): Store {
  return household({
    recipes: [...RECIPES, salmon],
    settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners: usual },
    ...overrides,
  });
}

const ids = (store: Store, draft: WeekDraft) => recipesOn(store, draft.days).map((entry) => entry.id);

describe("planningWeek", () => {
  it("is this week from Monday to Friday", () => {
    for (const today of ["2026-11-23", "2026-11-25", "2026-11-27"]) expect(planningWeek(today)).toBe("2026-11-23");
  });

  it("is the coming week on Saturday and Sunday, when the shopping is done", () => {
    expect(planningWeek("2026-11-28")).toBe("2026-11-30");
    expect(planningWeek("2026-11-29")).toBe("2026-11-30");
    expect(planningWeek("2026-12-31")).toBe("2026-12-28");
    expect(planningWeek("2027-01-02")).toBe("2027-01-04");
  });
});

describe("draftWeek", () => {
  it("starts with the usual dinners, kept, and suggests the other nights from Monday to Thursday", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const store = home();
      const draft = draftWeek(store, WEEK, SATURDAY, seeded(seed));

      expect(draft.weekOf).toBe(WEEK);
      expect(draft.days.mon, `seed ${seed}`).toEqual({ kind: "recipe", recipeId: "salmon" });
      expect(draft.days.fri).toEqual({ kind: "out" });
      expect(draft.lockedDays).toEqual(["mon", "fri"]);
      expect(Object.keys(draft.days).sort()).toEqual(["fri", "mon", "thu", "tue", "wed"]);
      // Three different suggestions, none of them the Monday regular.
      const suggested = [draft.days.tue, draft.days.wed, draft.days.thu].map((dinner) => dinner?.kind === "recipe" && dinner.recipeId);
      expect(new Set(suggested).size).toBe(3);
      expect(suggested).not.toContain("salmon");
      expect(limitConflicts(recipesOn(store, draft.days))).toEqual([]);
    }
  });

  it("leaves Saturday and Sunday empty unless they have a usual dinner", () => {
    const draft = draftWeek(home(), WEEK, SATURDAY, seeded(1));
    expect(draft.days.sat).toBeUndefined();
    expect(draft.days.sun).toBeUndefined();

    const sundayRoast = home({
      settings: { ...home().settings, usualDinners: { ...usual, sun: { kind: "recipe", recipeId: "quiche" } } },
    });
    expect(draftWeek(sundayRoast, WEEK, SATURDAY, seeded(1))).toMatchObject({
      days: { sun: { kind: "recipe", recipeId: "quiche" } },
      lockedDays: ["mon", "fri", "sun"],
    });
  });

  it("suggests four nights when no day has a usual dinner", () => {
    const store = home({ settings: { ...home().settings, usualDinners: {} } });
    const draft = draftWeek(store, WEEK, SATURDAY, seeded(3));
    expect(Object.keys(draft.days).sort()).toEqual(["mon", "thu", "tue", "wed"]);
    expect(draft.lockedDays).toEqual([]);
  });

  it("counts the usual dinners toward the week's balance", () => {
    // The Monday regular is the week's one hard meal, so no hard meal may be suggested beside it.
    const recipes = [
      recipe("salmon", "Salmon with Veggie", "American", { difficulty: "hard" }),
      recipe("roast", "Roast", "British", { difficulty: "hard" }),
      recipe("tacos", "Tacos", "Mexican"),
      recipe("pasta", "Pasta", "Italian"),
      recipe("ramen", "Ramen", "Japanese"),
    ];
    for (let seed = 1; seed <= 25; seed += 1) {
      const store = home({ recipes });
      expect(ids(store, draftWeek(store, WEEK, SATURDAY, seeded(seed))).sort(), `seed ${seed}`).toEqual(["pasta", "ramen", "salmon", "tacos"]);
    }
  });

  it("avoids what was cooked in the week before, measured from the week being planned", () => {
    // Tacos, pasta and ramen were last week's dinners; curry and quiche were not. Burgers fill the third night.
    const recipes = [...RECIPES, salmon, recipe("burgers", "Burgers", "American")];
    const weeks = [week("2026-11-23", { mon: "salmon", tue: "tacos", wed: "pasta", thu: "ramen" })];
    for (let seed = 1; seed <= 25; seed += 1) {
      const store = home({ recipes, weeks });
      const draft = draftWeek(store, WEEK, SATURDAY, seeded(seed));
      expect(ids(store, draft).sort(), `seed ${seed}`).toEqual(["burgers", "curry", "quiche", "salmon"]);
      expect(draft.repeatIds).toEqual([]);
    }
  });

  it("falls back to a recent meal, marked as a repeat, when nothing else fits", () => {
    const weeks = [week("2026-11-23", { tue: "tacos", wed: "pasta", thu: "ramen" })];
    const store = home({ recipes: [RECIPES[0], RECIPES[1], RECIPES[2], RECIPES[3], salmon], weeks });
    const draft = draftWeek(store, WEEK, SATURDAY, seeded(2));

    expect(ids(store, draft)).toContain("curry");
    expect(draft.repeatIds).toHaveLength(2);
    expect(draft.repeatIds.every((id) => ["tacos", "pasta", "ramen"].includes(id))).toBe(true);
  });

  it("leaves a night empty, rather than break the balance, when too few recipes fit", () => {
    const store = home({ recipes: [salmon, RECIPES[0]] });
    const draft = draftWeek(store, WEEK, SATURDAY, seeded(1));
    expect(draft.days).toEqual({
      mon: { kind: "recipe", recipeId: "salmon" },
      tue: { kind: "recipe", recipeId: "tacos" },
      fri: { kind: "out" },
    });
  });

  it("skips a usual recipe that has been archived, and suggests that night instead", () => {
    const archived = { ...salmon, archivedAt: "2026-11-01T00:00:00Z" };
    const store = home({ recipes: [...RECIPES, archived] });
    const draft = draftWeek(store, WEEK, SATURDAY, seeded(4));
    expect(draft.lockedDays).toEqual(["fri"]);
    expect(ids(store, draft)).toHaveLength(4);
    expect(ids(store, draft)).not.toContain("salmon");
  });

  it("starts a week that is already over empty, to be filled in by hand", () => {
    expect(draftWeek(home(), "2026-11-16", SATURDAY, seeded(1))).toEqual({
      weekOf: "2026-11-16",
      days: {},
      lockedDays: [],
      repeatIds: [],
    });
    // The week in progress still gets suggestions.
    expect(Object.keys(draftWeek(home(), "2026-11-23", SATURDAY, seeded(1)).days)).toHaveLength(5);
  });
});

describe("shuffleDraft", () => {
  it("replaces unlocked suggestions and leaves kept days, dinners out, and empty weekend days alone", () => {
    const store = home({ recipes: [...RECIPES, salmon, recipe("burgers", "Burgers", "American"), recipe("stew", "Stew", "Irish")] });
    const draft: WeekDraft = {
      weekOf: WEEK,
      days: {
        mon: { kind: "recipe", recipeId: "salmon" },
        tue: { kind: "recipe", recipeId: "tacos" },
        wed: { kind: "recipe", recipeId: "pasta" },
        thu: { kind: "recipe", recipeId: "ramen" },
        fri: { kind: "out", place: "Andy's Sushi" },
      },
      lockedDays: ["mon", "wed", "fri"],
      repeatIds: [],
    };

    for (let seed = 1; seed <= 30; seed += 1) {
      const next = shuffleDraft(store, draft, seeded(seed));
      expect(next.days.mon).toEqual(draft.days.mon);
      expect(next.days.wed).toEqual(draft.days.wed);
      expect(next.days.fri).toEqual(draft.days.fri);
      expect(next.days.sat).toBeUndefined();
      expect(next.lockedDays).toEqual(["mon", "wed", "fri"]);
      // With enough alternatives, both unlocked nights change.
      const [tue, thu] = [next.days.tue, next.days.thu].map((dinner) => dinner?.kind === "recipe" && dinner.recipeId);
      expect(["curry", "quiche", "burgers", "stew"], `seed ${seed}`).toEqual(expect.arrayContaining([tue, thu]));
      expect(tue).not.toBe(thu);
    }
  });

  it("refills an unlocked empty weeknight but not one cleared by hand", () => {
    const store = home();
    const empty: WeekDraft = { weekOf: WEEK, days: { mon: usual.mon, fri: usual.fri }, lockedDays: ["mon", "fri"], repeatIds: [] };
    expect(shuffledDays(empty)).toEqual(["tue", "wed", "thu"]);
    expect(Object.keys(shuffleDraft(store, empty, seeded(1)).days).sort()).toEqual(["fri", "mon", "thu", "tue", "wed"]);

    const cleared = setDraftDinner(empty, "wed", undefined);
    expect(shuffledDays(cleared)).toEqual(["tue", "thu"]);
    expect(shuffleDraft(store, cleared, seeded(1)).days.wed).toBeUndefined();
  });

  it("replaces a hand-picked weekend recipe only once it is unlocked", () => {
    const picked = setDraftDinner(draftWeek(home(), WEEK, SATURDAY, seeded(1)), "sat", { kind: "recipe", recipeId: "quiche" });
    expect(shuffledDays(picked)).not.toContain("sat");
    expect(shuffledDays(setDraftLock(picked, "sat", false))).toContain("sat");
  });

  it("keeps the mark on a kept recent repeat and drops it for ones that were replaced", () => {
    const weeks = [week("2026-11-23", { tue: "tacos", wed: "pasta" })];
    const store = home({ recipes: [...RECIPES, salmon, recipe("burgers", "Burgers", "American")], weeks });
    const draft: WeekDraft = {
      weekOf: WEEK,
      days: { mon: usual.mon, tue: { kind: "recipe", recipeId: "tacos" }, wed: { kind: "recipe", recipeId: "pasta" }, fri: usual.fri },
      lockedDays: ["mon", "tue", "fri"],
      repeatIds: ["tacos", "pasta"],
    };

    const next = shuffleDraft(store, draft, seeded(5));
    expect(next.days.tue).toEqual({ kind: "recipe", recipeId: "tacos" });
    expect(next.days.wed).not.toEqual({ kind: "recipe", recipeId: "pasta" });
    expect(next.repeatIds).toEqual(["tacos"]);
  });
});

describe("suggestDinner", () => {
  it("offers a recipe that is not already in the week and keeps the balance", () => {
    const store = home();
    const days = { mon: usual.mon, tue: { kind: "recipe", recipeId: "tacos" }, wed: { kind: "recipe", recipeId: "pasta" } } as const;
    for (let seed = 1; seed <= 20; seed += 1) {
      const dinner = suggestDinner(store, WEEK, days, "thu", seeded(seed));
      expect(["ramen", "curry", "quiche"], `seed ${seed}`).toContain(dinner?.kind === "recipe" && dinner.recipeId);
    }
  });

  it("offers something different from what the day already has, when it can", () => {
    const store = home({ recipes: [salmon, RECIPES[0], RECIPES[1]] });
    const days = { mon: usual.mon, tue: { kind: "recipe", recipeId: "tacos" } } as const;
    expect(suggestDinner(store, WEEK, days, "tue", seeded(1))).toEqual({ kind: "recipe", recipeId: "pasta" });
  });

  it("offers nothing when no recipe fits", () => {
    const store = home({ recipes: [salmon] });
    expect(suggestDinner(store, WEEK, { mon: usual.mon }, "tue", seeded(1))).toBeUndefined();
  });
});

describe("draft edits", () => {
  const draft: WeekDraft = { weekOf: WEEK, days: { tue: { kind: "recipe", recipeId: "tacos" } }, lockedDays: [], repeatIds: [] };

  it("keeps a day chosen by hand through later shuffles", () => {
    const next = setDraftDinner(draft, "sat", { kind: "out", place: "Thai Palace" });
    expect(next.days).toEqual({ ...draft.days, sat: { kind: "out", place: "Thai Palace" } });
    expect(next.lockedDays).toEqual(["sat"]);
    expect(draft.days.sat).toBeUndefined();
  });

  it("locks and unlocks a day without duplicates, in weekday order", () => {
    const locked = setDraftLock(setDraftLock(setDraftLock(draft, "thu", true), "tue", true), "thu", true);
    expect(locked.lockedDays).toEqual(["tue", "thu"]);
    expect(setDraftLock(locked, "tue", false).lockedDays).toEqual(["thu"]);
  });
});

describe("saved weeks", () => {
  it("saves a week, replaces it when saved again, and keeps weeks in date order", () => {
    const first = saveWeek(home(), "2026-12-07", { mon: usual.mon });
    const second = saveWeek(first, WEEK, { tue: { kind: "recipe", recipeId: "tacos" } });
    const replaced = saveWeek(second, "2026-12-07", { fri: { kind: "out" } });

    expect(replaced.weeks).toEqual([
      { weekOf: WEEK, days: { tue: { kind: "recipe", recipeId: "tacos" } } },
      { weekOf: "2026-12-07", days: { fri: { kind: "out" } } },
    ]);
    expect(validateStore(replaced).ok).toBe(true);
    expect(home().weeks).toEqual([]);
  });

  it("sets and clears one day, creating the week if needed and leaving other days alone", () => {
    const store = home({ weeks: [week(WEEK, { mon: "salmon", tue: "tacos" })] });

    const changed = setDinner(store, WEEK, "tue", { kind: "out", place: "Andy's Sushi" });
    expect(findWeek(changed, WEEK)?.days).toEqual({ mon: { kind: "recipe", recipeId: "salmon" }, tue: { kind: "out", place: "Andy's Sushi" } });

    const cleared = setDinner(changed, WEEK, "mon", undefined);
    expect(findWeek(cleared, WEEK)?.days).toEqual({ tue: { kind: "out", place: "Andy's Sushi" } });
    // A week with every day cleared stays saved as an empty plan.
    expect(findWeek(setDinner(cleared, WEEK, "tue", undefined), WEEK)).toEqual({ weekOf: WEEK, days: {} });

    expect(findWeek(setDinner(store, "2026-12-07", "sat", { kind: "out" }), "2026-12-07")?.days).toEqual({ sat: { kind: "out" } });
    expect(findWeek(store, WEEK)?.days).toEqual({ mon: { kind: "recipe", recipeId: "salmon" }, tue: { kind: "recipe", recipeId: "tacos" } });
  });

  it("sets and clears a usual dinner without touching saved weeks", () => {
    const store = home({ weeks: [week(WEEK, { mon: "tacos" })] });
    const changed = setUsualDinner(store, "wed", { kind: "recipe", recipeId: "pasta" });
    expect(changed.settings.usualDinners).toEqual({ ...usual, wed: { kind: "recipe", recipeId: "pasta" } });
    expect(setUsualDinner(changed, "mon", undefined).settings.usualDinners).toEqual({ fri: { kind: "out" }, wed: { kind: "recipe", recipeId: "pasta" } });
    expect(changed.weeks).toEqual(store.weeks);
    expect(validateStore(changed).ok).toBe(true);
  });
});

describe("places", () => {
  it("remembers a new place once, trimmed, in alphabetical order", () => {
    const store = addPlace(addPlace(home(), "  Thai Palace "), "Andy's Sushi");
    expect(store.places).toEqual(["Andy's Sushi", "Thai Palace"]);
    expect(addPlace(store, "andy's sushi")).toBe(store);
    expect(addPlace(store, "   ")).toBe(store);
    expect(validateStore(store).ok).toBe(true);
  });

  it("removes a place without changing dinners already planned there", () => {
    const store = home({ places: ["Andy's Sushi", "Thai Palace"], weeks: [week(WEEK, {}, { fri: "Andy's Sushi" })] });
    const next = removePlace(store, "ANDY'S SUSHI");
    expect(next.places).toEqual(["Thai Palace"]);
    expect(next.weeks).toEqual(store.weeks);
    expect(validateStore(next).ok).toBe(true);
  });
});

describe("sameDinner", () => {
  it("compares recipes by ID and dinners out by place", () => {
    expect(sameDinner({ kind: "recipe", recipeId: "tacos" }, { kind: "recipe", recipeId: "tacos" })).toBe(true);
    expect(sameDinner({ kind: "recipe", recipeId: "tacos" }, { kind: "recipe", recipeId: "pasta" })).toBe(false);
    expect(sameDinner({ kind: "out" }, { kind: "out" })).toBe(true);
    expect(sameDinner({ kind: "out", place: "Andy's Sushi" }, { kind: "out" })).toBe(false);
    expect(sameDinner({ kind: "out" }, { kind: "recipe", recipeId: "tacos" })).toBe(false);
    expect(sameDinner(undefined, undefined)).toBe(true);
    expect(sameDinner(undefined, { kind: "out" })).toBe(false);
  });
});
