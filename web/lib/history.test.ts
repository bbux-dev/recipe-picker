import { describe, expect, it } from "vitest";
import type { Preparation, Recipe, Store } from "@shared/types.ts";
import { validateStore } from "@shared/validation.ts";
import {
  activeRecipes,
  addPreparation,
  describeLastCooked,
  formatCalendarDate,
  groupByDay,
  lastPreparedByRecipe,
  removePreparation,
  restorePreparation,
  updatePreparation,
} from "./history";

const tacos: Recipe = { id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [] };
const pasta: Recipe = { id: "pasta", name: "Pasta", cuisine: "Italian", difficulty: "easy", dislikedBy: [] };

function store(preparations: Preparation[] = [], recipes: Recipe[] = [tacos, pasta]): Store {
  return {
    schemaVersion: 1,
    rev: 2,
    settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7 },
    recipes,
    preparations,
  };
}

function cooked(id: string, recipeId: string, preparedOn: string, recordedAt = "2026-11-25T02:30:00Z"): Preparation {
  return { id, recipeId, recipeNameAtTime: recipeId, preparedOn, recordedAt };
}

describe("activeRecipes", () => {
  it("leaves archived recipes out of the everyday catalog", () => {
    const archived = { ...pasta, archivedAt: "2026-11-01T00:00:00Z" };
    expect(activeRecipes(store([], [tacos, archived]))).toEqual([tacos]);
  });
});

describe("lastPreparedByRecipe", () => {
  it("finds each recipe's latest date regardless of the order records were entered", () => {
    const latest = lastPreparedByRecipe([
      cooked("a", "tacos", "2026-11-20"),
      cooked("b", "tacos", "2026-11-03"),
      cooked("c", "pasta", "2026-10-01"),
      cooked("d", "tacos", "2026-11-22"),
    ]);

    expect(Object.fromEntries(latest)).toEqual({ tacos: "2026-11-22", pasta: "2026-10-01" });
  });
});

describe("describeLastCooked", () => {
  it.each([
    [undefined, "Not cooked yet"],
    ["2026-11-24", "Cooked today"],
    ["2026-11-23", "Cooked yesterday"],
    ["2026-11-22", "Cooked 2 days ago"],
    ["2026-11-11", "Cooked 13 days ago"],
    ["2026-11-10", "Last cooked Nov 10"],
    ["2025-12-31", "Last cooked Dec 31, 2025"],
  ])("describes %s", (date, label) => {
    expect(describeLastCooked(date, "2026-11-24")).toBe(label);
  });

  it("counts calendar days across a daylight saving change", () => {
    expect(describeLastCooked("2026-10-31", "2026-11-02")).toBe("Cooked 2 days ago");
  });
});

describe("formatCalendarDate", () => {
  it("shows the stored day, never the day before", () => {
    expect(formatCalendarDate("2026-11-01", "2026-11-24")).toBe("Sunday, November 1");
    expect(formatCalendarDate("2025-01-01", "2026-11-24")).toBe("Wednesday, January 1, 2025");
  });
});

describe("groupByDay", () => {
  const preparations = [
    cooked("a", "tacos", "2026-11-20", "2026-11-21T02:00:00Z"),
    cooked("b", "pasta", "2026-11-22", "2026-11-23T02:00:00Z"),
    cooked("c", "pasta", "2026-11-20", "2026-11-21T03:00:00Z"),
    cooked("d", "tacos", "2026-11-20", "2026-11-24T09:00:00Z"),
  ];

  it("lists the newest day first and the latest entry first within a day", () => {
    expect(groupByDay(preparations).map((day) => [day.date, day.preparations.map((entry) => entry.id)])).toEqual([
      ["2026-11-22", ["b"]],
      ["2026-11-20", ["d", "c", "a"]],
    ]);
  });

  it("filters to one recipe and omits days without it", () => {
    expect(groupByDay(preparations, "pasta").map((day) => day.preparations.map((entry) => entry.id))).toEqual([["b"], ["c"]]);
    expect(groupByDay(preparations, "soup")).toEqual([]);
  });

  it("does not reorder the caller's list", () => {
    const before = preparations.map((entry) => entry.id);
    groupByDay(preparations);
    expect(preparations.map((entry) => entry.id)).toEqual(before);
  });
});

describe("history edits", () => {
  const operation = { id: "p1", recordedAt: "2026-11-25T02:30:00Z" };
  const now = new Date("2026-11-25T02:30:00Z");

  it("records a preparation with the recipe's current name and trimmed notes", () => {
    const next = addPreparation(store(), tacos, { preparedOn: "2026-11-24", notes: "  Extra salsa " }, operation);

    expect(next.preparations).toEqual([
      {
        id: "p1",
        recipeId: "tacos",
        recipeNameAtTime: "Tacos",
        preparedOn: "2026-11-24",
        recordedAt: "2026-11-25T02:30:00Z",
        notes: "Extra salsa",
      },
    ]);
    expect(validateStore(next, { now }).ok).toBe(true);
  });

  it("omits empty notes so the saved document stays valid", () => {
    const next = addPreparation(store(), tacos, { preparedOn: "2026-11-24", notes: "   " }, operation);

    expect("notes" in next.preparations[0]).toBe(false);
    expect(validateStore(next, { now }).ok).toBe(true);
  });

  it("allows the same recipe twice on one day as separate records", () => {
    const once = addPreparation(store(), tacos, { preparedOn: "2026-11-24", notes: "" }, operation);
    const twice = addPreparation(once, tacos, { preparedOn: "2026-11-24", notes: "" }, { ...operation, id: "p2" });

    expect(twice.preparations.map((entry) => entry.id)).toEqual(["p1", "p2"]);
    expect(validateStore(twice, { now }).ok).toBe(true);
  });

  it("corrects the date and notes of one record, keeping its identity", () => {
    const initial = store([{ ...cooked("p1", "tacos", "2026-11-24"), notes: "Old" }, cooked("p2", "pasta", "2026-11-24")]);

    const next = updatePreparation(initial, "p1", { preparedOn: "2026-11-22", notes: "" });

    expect(next.preparations[0]).toEqual(cooked("p1", "tacos", "2026-11-22"));
    expect(next.preparations[1]).toEqual(initial.preparations[1]);
  });

  it("removes one record and can put the identical record back once", () => {
    const record = cooked("p1", "tacos", "2026-11-24");
    const initial = store([record, cooked("p2", "pasta", "2026-11-24")]);

    const removed = removePreparation(initial, "p1");
    expect(removed.preparations.map((entry) => entry.id)).toEqual(["p2"]);

    const restored = restorePreparation(removed, record);
    expect(restored.preparations).toContainEqual(record);
    expect(restorePreparation(restored, record).preparations).toHaveLength(2);
  });

  it("never changes the store it was given", () => {
    const initial = store([cooked("p1", "tacos", "2026-11-24")]);
    const snapshot = structuredClone(initial);

    addPreparation(initial, pasta, { preparedOn: "2026-11-24", notes: "" }, { ...operation, id: "p2" });
    updatePreparation(initial, "p1", { preparedOn: "2026-11-20", notes: "x" });
    removePreparation(initial, "p1");

    expect(initial).toEqual(snapshot);
  });
});
