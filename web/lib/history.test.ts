import { describe, expect, it } from "vitest";
import type { Week } from "@shared/types.ts";
import { household, recipe, RECIPES, week } from "@/test/household";
import {
  activeRecipes,
  describeLastCooked,
  formatCalendarDate,
  historyGrid,
  lastCookedByRecipe,
  lastPlannedByRecipe,
  mostCooked,
  pastWeeks,
} from "./history";

// 2026-11-16 and 2026-11-23 are Mondays.
const weeks: Week[] = [
  week("2026-11-23", { mon: "tacos", wed: "pasta", sun: "ramen" }, { fri: "Andy's Sushi" }),
  week("2026-11-16", { tue: "pasta", thu: "tacos" }, { fri: true }),
];

describe("activeRecipes", () => {
  it("leaves out archived recipes", () => {
    const archived = recipe("stew", "Stew", "Irish", { archivedAt: "2026-11-01T00:00:00Z" });
    expect(activeRecipes(household({ recipes: [...RECIPES, archived] }))).toEqual(RECIPES);
  });
});

describe("lastPlannedByRecipe", () => {
  it("finds each recipe's latest day before the given date, whatever order the weeks are in", () => {
    expect(Object.fromEntries(lastPlannedByRecipe(weeks, "2026-11-30"))).toEqual({
      tacos: "2026-11-23",
      pasta: "2026-11-25",
      ramen: "2026-11-29",
    });
    expect(Object.fromEntries(lastPlannedByRecipe([...weeks].reverse(), "2026-11-30"))).toEqual({
      tacos: "2026-11-23",
      pasta: "2026-11-25",
      ramen: "2026-11-29",
    });
  });

  it("does not count the given date itself or anything after it", () => {
    // Looking back from Monday the 23rd, that week's own dinners are not history yet.
    expect(Object.fromEntries(lastPlannedByRecipe(weeks, "2026-11-23"))).toEqual({ pasta: "2026-11-17", tacos: "2026-11-19" });
    expect(lastPlannedByRecipe(weeks, "2026-11-16").size).toBe(0);
  });

  it("ignores dinners out", () => {
    expect(lastPlannedByRecipe([week("2026-11-23", {}, { mon: "Andy's Sushi", fri: true })], "2027-01-01").size).toBe(0);
  });
});

describe("lastCookedByRecipe", () => {
  it("counts today's dinner as cooked, and tomorrow's as not yet", () => {
    expect(lastCookedByRecipe(weeks, "2026-11-25").get("pasta")).toBe("2026-11-25");
    expect(lastCookedByRecipe(weeks, "2026-11-24").get("pasta")).toBe("2026-11-17");
    expect(lastCookedByRecipe(weeks, "2026-11-24").has("ramen")).toBe(false);
  });
});

describe("describeLastCooked", () => {
  it("describes recent days in words and older ones by date", () => {
    const today = "2026-11-25";
    expect(describeLastCooked(undefined, today)).toBe("Not cooked yet");
    expect(describeLastCooked("2026-11-25", today)).toBe("Cooked today");
    expect(describeLastCooked("2026-11-24", today)).toBe("Cooked yesterday");
    expect(describeLastCooked("2026-11-12", today)).toBe("Cooked 13 days ago");
    expect(describeLastCooked("2026-11-11", today)).toBe("Last cooked Nov 11");
    expect(describeLastCooked("2025-12-30", today)).toBe("Last cooked Dec 30, 2025");
  });

  it("says when a dinner is planned but has not happened", () => {
    expect(describeLastCooked("2026-11-29", "2026-11-25")).toBe("Planned for Nov 29");
  });
});

describe("formatCalendarDate", () => {
  it("never shifts the day through a time zone", () => {
    expect(formatCalendarDate("2026-11-01", "2026-11-25")).toBe("Sunday, November 1");
    expect(formatCalendarDate("2026-01-01", "2026-11-25", "short")).toBe("Jan 1");
  });
});

describe("pastWeeks", () => {
  it("lists dinners up to today, newest week and newest day first", () => {
    expect(pastWeeks(weeks, "2026-11-25")).toEqual([
      {
        weekOf: "2026-11-23",
        dinners: [
          { day: "wed", date: "2026-11-25", dinner: { kind: "recipe", recipeId: "pasta" } },
          { day: "mon", date: "2026-11-23", dinner: { kind: "recipe", recipeId: "tacos" } },
        ],
      },
      {
        weekOf: "2026-11-16",
        dinners: [
          { day: "fri", date: "2026-11-20", dinner: { kind: "out" } },
          { day: "thu", date: "2026-11-19", dinner: { kind: "recipe", recipeId: "tacos" } },
          { day: "tue", date: "2026-11-17", dinner: { kind: "recipe", recipeId: "pasta" } },
        ],
      },
    ]);
  });

  it("leaves out weeks that have not started, and includes dinners out with their place", () => {
    expect(pastWeeks(weeks, "2026-11-15")).toEqual([]);
    expect(pastWeeks(weeks, "2026-11-27")[0].dinners[0]).toEqual({
      day: "fri",
      date: "2026-11-27",
      dinner: { kind: "out", place: "Andy's Sushi" },
    });
  });
});

describe("historyGrid", () => {
  it("gives the last weeks newest first, seven days each, with unplanned weeks left empty", () => {
    const grid = historyGrid(weeks, "2026-11-25", 3);

    expect(grid.map((row) => row.weekOf)).toEqual(["2026-11-23", "2026-11-16", "2026-11-09"]);
    expect(grid.every((row) => row.days.length === 7)).toBe(true);
    expect(grid[0].days.map((entry) => entry.date)).toEqual([
      "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29",
    ]);
    expect(grid[0].days[2]).toEqual({ day: "wed", date: "2026-11-25", dinner: { kind: "recipe", recipeId: "pasta" }, upcoming: false });
    expect(grid[0].days[4]).toEqual({ day: "fri", date: "2026-11-27", dinner: { kind: "out", place: "Andy's Sushi" }, upcoming: true });
    expect(grid[2].days.every((entry) => entry.dinner === undefined)).toBe(true);
  });

  it("ends with the week containing today even on a Sunday, and leaves out weeks still to come", () => {
    const next = week("2026-11-30", { mon: "curry" });
    expect(historyGrid([...weeks, next], "2026-11-29", 2).map((row) => row.weekOf)).toEqual(["2026-11-23", "2026-11-16"]);
  });

  it("goes back to the earliest saved week for all, or shows just this week when nothing is saved", () => {
    const old = week("2026-10-05", { mon: "quiche" });
    expect(historyGrid([...weeks, old], "2026-11-25", "all")).toHaveLength(8);
    expect(historyGrid([...weeks, old], "2026-11-25", "all").at(-1)?.weekOf).toBe("2026-10-05");
    expect(historyGrid([], "2026-11-25", "all").map((row) => row.weekOf)).toEqual(["2026-11-23"]);
    // A week saved only for the future does not stretch the grid forward.
    expect(historyGrid([week("2026-12-07", { mon: "tacos" })], "2026-11-25", "all")).toHaveLength(1);
  });
});

describe("mostCooked", () => {
  const names = new Map(RECIPES.map((entry) => [entry.id, entry.name]));

  it("counts recipes up to today, most often first and then by name, ignoring dinners out", () => {
    const grid = historyGrid(weeks, "2026-11-29", 2);
    expect(mostCooked(grid, names)).toEqual([
      { id: "pasta", name: "Pasta", times: 2 },
      { id: "tacos", name: "Tacos", times: 2 },
      { id: "ramen", name: "Ramen", times: 1 },
    ]);
    expect(mostCooked(grid, names, 1)).toHaveLength(1);
  });

  it("does not count dinners that are still ahead", () => {
    expect(mostCooked(historyGrid(weeks, "2026-11-23", 1), names)).toEqual([{ id: "tacos", name: "Tacos", times: 1 }]);
  });
});
