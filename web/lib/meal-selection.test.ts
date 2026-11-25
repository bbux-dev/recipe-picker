import { describe, expect, it } from "vitest";
import { limitConflicts, selectPlan, type PlanOptions } from "@/lib/meal-selection";
import type { Difficulty, Recipe } from "@shared/types.ts";

const TODAY = "2026-11-24";
const SEEDS = Array.from({ length: 40 }, (_, index) => index + 1);

function meal(id: string, cuisine: string, difficulty: Difficulty = "easy", dislikedBy: string[] = []): Recipe {
  return { id, name: id, cuisine, difficulty, dislikedBy };
}

/** A reproducible random source (mulberry32). */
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

const catalog = [
  meal("tacos", "Mexican"),
  meal("enchiladas", "Mexican"),
  meal("pasta", "Italian"),
  meal("risotto", "Italian", "hard", ["Jane"]),
  meal("burger", "American"),
  meal("potato", "American"),
  meal("curry", "Indian", "hard"),
  meal("ramen", "Japanese", "medium"),
  meal("salad", "Salad", "easy", ["Lena"]),
];
const byId = (id: string) => catalog.find((entry) => entry.id === id)!;

function pick(recipes: readonly Recipe[], options: Partial<PlanOptions> = {}, seed = 1) {
  return selectPlan(recipes, { today: TODAY, cooldownDays: 7, random: seeded(seed), ...options });
}
const ids = (meals: readonly Recipe[]) => meals.map((entry) => entry.id);

/** The largest number of these meals that fit the limits together, by trying every subset. */
function largestValidSet(recipes: readonly Recipe[], kept: readonly Recipe[] = []) {
  let largest = 0;
  for (let mask = 0; mask < 1 << recipes.length; mask += 1) {
    const subset = recipes.filter((_, index) => mask & (1 << index));
    if (subset.length > largest && limitConflicts([...kept, ...subset]).length === 0) largest = subset.length;
  }
  return largest;
}

describe("a new plan", () => {
  it("picks four different meals within the limits, the same way for the same random source", () => {
    const before = ids(catalog);
    for (const seed of SEEDS) {
      const { meals, shortage, recentRepeatIds } = pick(catalog, {}, seed);

      expect(meals).toHaveLength(4);
      expect(new Set(ids(meals)).size).toBe(4);
      expect(limitConflicts(meals)).toEqual([]);
      expect(shortage).toBeNull();
      expect(recentRepeatIds).toEqual([]);
      expect(ids(pick(catalog, {}, seed).meals)).toEqual(ids(meals));
    }
    expect(ids(catalog)).toEqual(before);
    expect(new Set(SEEDS.map((seed) => ids(pick(catalog, {}, seed).meals).join())).size).toBeGreaterThan(5);
  });

  it("returns nothing for an empty catalog or a count of zero", () => {
    expect(pick([])).toEqual({ meals: [], recentRepeatIds: [], shortage: "catalog" });
    expect(pick(catalog, { count: 0 })).toEqual({ meals: [], recentRepeatIds: [], shortage: null });
  });

  it("returns every recipe of a small catalog and says the catalog is short", () => {
    const small = [byId("tacos"), byId("pasta"), byId("burger")];
    const { meals, shortage } = pick(small);

    expect(ids(meals).sort()).toEqual(["burger", "pasta", "tacos"]);
    expect(shortage).toBe("catalog");
  });

  it("comes back short rather than break a limit, and says the limits are why", () => {
    const mexican = [meal("a", "Mexican"), meal("b", "Mexican"), meal("c", "Mexican"), meal("d", "Mexican"), meal("e", "Thai")];
    const { meals, shortage } = pick(mexican);

    expect(meals).toHaveLength(2);
    expect(limitConflicts(meals)).toEqual([]);
    expect(shortage).toBe("limits");
  });

  it("finds the one valid plan even when most first picks lead nowhere", () => {
    // Only one of the three hard meals and one of the three disliked meals can appear, so a full
    // plan needs both easy, liked recipes.
    const tight = [
      meal("h1", "American", "hard"),
      meal("h2", "American", "hard"),
      meal("h3", "American", "hard"),
      meal("d1", "American", "easy", ["Sam"]),
      meal("d2", "American", "easy", ["Sam"]),
      meal("d3", "American", "easy", ["Sam"]),
      meal("plain1", "American"),
      meal("plain2", "American"),
    ];
    for (const seed of SEEDS) {
      const { meals, shortage } = pick(tight, {}, seed);
      expect(meals).toHaveLength(4);
      expect(ids(meals)).toEqual(expect.arrayContaining(["plain1", "plain2"]));
      expect(limitConflicts(meals)).toEqual([]);
      expect(shortage).toBeNull();
    }
  });

  it("always fills as many slots as any valid combination could", () => {
    const cuisines = ["American", "Mexican", "Italian", "Thai"];
    for (const seed of SEEDS) {
      const random = seeded(seed * 7919);
      const recipes = Array.from({ length: 3 + Math.floor(random() * 7) }, (_, index) =>
        meal(
          `r${index}`,
          cuisines[Math.floor(random() * cuisines.length)],
          random() < 0.4 ? "hard" : "easy",
          random() < 0.4 ? ["Sam"] : [],
        ),
      );
      const locked = random() < 0.5 ? recipes.slice(0, 1) : [];
      const { meals } = pick(recipes, { current: locked, lockedIds: new Set(ids(locked)) }, seed);
      const open = recipes.filter((entry) => !locked.includes(entry));

      expect(meals.length - locked.length).toBe(Math.min(4 - locked.length, largestValidSet(open, locked)));
      expect(limitConflicts(meals)).toEqual([]);
    }
  });

  it("stays quick for a large catalog with no valid full plan", () => {
    const large = Array.from({ length: 600 }, (_, index) => meal(`m${index}`, ["Mexican", "Thai", "Greek"][index % 3]));
    const started = performance.now();

    expect(pick(large).meals).toHaveLength(3);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("recently cooked meals", () => {
  it("leaves out anything cooked inside the cooldown while enough other meals fit", () => {
    const lastPrepared = new Map([
      ["tacos", "2026-11-23"],
      ["burger", "2026-11-18"],
      ["ramen", "2026-11-24"],
    ]);
    for (const seed of SEEDS) {
      const { meals, recentRepeatIds } = pick(catalog, { lastPrepared }, seed);

      expect(meals).toHaveLength(4);
      expect(ids(meals)).not.toContain("tacos");
      expect(ids(meals)).not.toContain("burger");
      expect(ids(meals)).not.toContain("ramen");
      expect(recentRepeatIds).toEqual([]);
    }
  });

  it("treats a meal cooked exactly the cooldown ago, or never, as available again", () => {
    const five = [byId("tacos"), byId("pasta"), byId("burger"), byId("ramen"), byId("potato")];
    const lastPrepared = new Map([
      ["tacos", "2026-11-17"], // seven days ago
      ["potato", "2026-11-18"], // six days ago
    ]);
    const { meals, recentRepeatIds } = pick(five, { lastPrepared });

    expect(ids(meals).sort()).toEqual(["burger", "pasta", "ramen", "tacos"]);
    expect(recentRepeatIds).toEqual([]);
  });

  it("falls back to the meals cooked longest ago, and marks them, when the rest cannot fill the plan", () => {
    const five = [byId("tacos"), byId("pasta"), byId("burger"), byId("ramen"), byId("potato")];
    const lastPrepared = new Map([
      ["tacos", "2026-11-23"],
      ["pasta", "2026-11-20"],
      ["burger", "2026-11-22"],
    ]);
    for (const seed of SEEDS) {
      const { meals, recentRepeatIds, shortage } = pick(five, { lastPrepared }, seed);

      expect(ids(meals).sort()).toEqual(["burger", "pasta", "potato", "ramen"]);
      expect(recentRepeatIds.sort()).toEqual(["burger", "pasta"]);
      expect(shortage).toBeNull();
    }
  });

  it("uses a recent meal rather than leave a slot empty when the limits rule out the alternatives", () => {
    // The only meals outside the cooldown are Mexican, so one recent meal is needed for a second slot.
    const recipes = [meal("a", "Mexican"), meal("b", "Mexican"), meal("thai", "Thai"), meal("greek", "Greek")];
    const lastPrepared = new Map([
      ["thai", "2026-11-23"],
      ["greek", "2026-11-19"],
    ]);
    const { meals, recentRepeatIds } = pick(recipes, { lastPrepared, count: 2 });

    expect(ids(meals)).toContain("greek");
    expect(recentRepeatIds).toEqual(["greek"]);
  });

  it("ignores the cooldown entirely when it is zero days", () => {
    const { meals, recentRepeatIds } = pick([byId("tacos")], { lastPrepared: new Map([["tacos", TODAY]]), cooldownDays: 0 });

    expect(ids(meals)).toEqual(["tacos"]);
    expect(recentRepeatIds).toEqual([]);
  });
});

describe("shuffling a plan", () => {
  const current = [byId("tacos"), byId("pasta"), byId("burger"), byId("ramen")];

  it("keeps locked meals in their slots and replaces every other meal", () => {
    for (const seed of SEEDS) {
      const { meals } = pick(catalog, { current, lockedIds: new Set(["pasta", "ramen"]) }, seed);

      expect(meals).toHaveLength(4);
      expect(meals[1]).toBe(current[1]);
      expect(meals[3]).toBe(current[3]);
      expect(["tacos", "burger"]).not.toContain(meals[0].id);
      expect(["tacos", "burger"]).not.toContain(meals[2].id);
      expect(limitConflicts(meals)).toEqual([]);
    }
  });

  it("counts locked meals toward every limit", () => {
    const plan = [byId("risotto"), byId("tacos"), byId("burger"), byId("ramen")];
    for (const seed of SEEDS) {
      const { meals } = pick(catalog, { current: plan, lockedIds: new Set(["risotto", "tacos"]) }, seed);
      const picked = meals.filter((entry) => !["risotto", "tacos"].includes(entry.id));

      expect(picked).toHaveLength(2);
      // Risotto is hard, disliked, and Italian; tacos are Mexican.
      expect(ids(picked)).not.toContain("curry");
      expect(ids(picked)).not.toContain("salad");
      expect(ids(picked)).not.toContain("pasta");
      expect(ids(picked)).not.toContain("enchiladas");
    }
  });

  it("keeps a locked meal that was cooked recently without calling it a fallback", () => {
    const { meals, recentRepeatIds } = pick(catalog, {
      current,
      lockedIds: new Set(["tacos"]),
      lastPrepared: new Map([["tacos", "2026-11-23"]]),
    });

    expect(meals[0].id).toBe("tacos");
    expect(recentRepeatIds).toEqual([]);
  });

  it("keeps locks that already break a limit and adds no further violation", () => {
    const plan = [byId("risotto"), byId("curry"), byId("burger"), byId("ramen")];
    const { meals } = pick(catalog, { current: plan, lockedIds: new Set(["risotto", "curry"]) });
    const picked = meals.slice(2);

    expect(ids(meals.slice(0, 2))).toEqual(["risotto", "curry"]);
    expect(limitConflicts(meals)).toEqual(["hard"]);
    expect(picked).toHaveLength(2);
    expect(picked.every((entry) => entry.difficulty !== "hard" && entry.dislikedBy.length === 0)).toBe(true);
  });

  it("reuses the meals already shown only when the others cannot fill the plan", () => {
    const five = [byId("tacos"), byId("pasta"), byId("burger"), byId("ramen"), byId("potato")];
    for (const seed of SEEDS) {
      const { meals, shortage } = pick(five, { current, lockedIds: new Set() }, seed);

      expect(meals).toHaveLength(4);
      expect(ids(meals)).toContain("potato");
      expect(new Set(ids(meals)).size).toBe(4);
      expect(shortage).toBeNull();
    }
  });

  it("prefers a recently cooked alternative over showing the same meal again", () => {
    const five = [byId("tacos"), byId("pasta"), byId("burger"), byId("ramen"), byId("potato")];
    const { meals, recentRepeatIds } = pick(five, {
      current,
      lockedIds: new Set(["tacos", "pasta", "burger"]),
      lastPrepared: new Map([["potato", "2026-11-23"]]),
    });

    expect(ids(meals)).toEqual(["tacos", "pasta", "burger", "potato"]);
    expect(recentRepeatIds).toEqual(["potato"]);
  });

  it("changes nothing when every slot is locked", () => {
    const { meals, shortage } = pick(catalog, { current, lockedIds: new Set(ids(current)) });

    expect(meals).toEqual(current);
    expect(shortage).toBeNull();
  });

  it("keeps a lock and reports the shortage when nothing else is left", () => {
    const { meals, shortage } = pick([byId("tacos")], { current: [byId("tacos")], lockedIds: new Set(["tacos"]) });

    expect(ids(meals)).toEqual(["tacos"]);
    expect(shortage).toBe("catalog");
  });
});

describe("limitConflicts", () => {
  it("names each limit a set of meals breaks", () => {
    expect(limitConflicts([byId("burger"), byId("potato"), byId("tacos")])).toEqual([]);
    expect(limitConflicts([byId("risotto"), byId("curry")])).toEqual(["hard"]);
    expect(limitConflicts([byId("risotto"), byId("salad"), byId("pasta")])).toEqual(["disliked", "cuisine"]);
  });
});
