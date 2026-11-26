import { describe, expect, it } from "vitest";
import { upgradeStore } from "./upgrade.ts";
import { validateStore } from "./validation.ts";

const recipes = [
  { id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [] },
  { id: "pasta", name: "Pasta", cuisine: "Italian", difficulty: "easy", dislikedBy: [] },
];

function cooked(id: string, recipeId: string, preparedOn: string, recordedAt: string) {
  return { id, recipeId, recipeNameAtTime: recipeId, preparedOn, recordedAt, notes: "Good" };
}

function versionOne(preparations: unknown[]) {
  return {
    schemaVersion: 1,
    rev: 12,
    settings: { timeZone: "America/Chicago", repeatCooldownDays: 10 },
    recipes,
    preparations,
  };
}

describe("upgradeStore", () => {
  it("turns each cooked record into that day's dinner in its week", () => {
    const upgraded = upgradeStore(
      versionOne([
        // Sunday 2026-11-22 belongs to the week of Monday the 16th; the 23rd starts the next week.
        cooked("a", "tacos", "2026-11-22", "2026-11-23T02:00:00Z"),
        cooked("b", "pasta", "2026-11-23", "2026-11-24T02:00:00Z"),
        cooked("c", "tacos", "2026-11-27", "2026-11-28T02:00:00Z"),
      ]),
    );

    expect(upgraded).toEqual({
      schemaVersion: 2,
      rev: 12,
      settings: { timeZone: "America/Chicago", repeatCooldownDays: 10, usualDinners: { fri: { kind: "out" } } },
      recipes,
      places: [],
      weeks: [
        { weekOf: "2026-11-16", days: { sun: { kind: "recipe", recipeId: "tacos" } } },
        { weekOf: "2026-11-23", days: { mon: { kind: "recipe", recipeId: "pasta" }, fri: { kind: "recipe", recipeId: "tacos" } } },
      ],
    });
    expect(validateStore(upgraded).ok).toBe(true);
  });

  it("keeps the most recently recorded meal when a date had several", () => {
    const upgraded = upgradeStore(
      versionOne([
        cooked("late", "pasta", "2026-11-24", "2026-11-25T05:00:00Z"),
        cooked("early", "tacos", "2026-11-24", "2026-11-25T01:00:00Z"),
      ]),
    ) as { weeks: unknown[] };

    expect(upgraded.weeks).toEqual([{ weekOf: "2026-11-23", days: { tue: { kind: "recipe", recipeId: "pasta" } } }]);
  });

  it("upgrades a household with no history, and does not change its input", () => {
    const original = versionOne([]);
    const snapshot = structuredClone(original);

    expect(validateStore(upgradeStore(original))).toMatchObject({ ok: true, store: { rev: 12, weeks: [], places: [] } });
    expect(original).toEqual(snapshot);
  });

  it("leaves current documents and things that are not stores for validation to judge", () => {
    const current = { schemaVersion: 2, rev: 1 };
    expect(upgradeStore(current)).toBe(current);
    expect(upgradeStore(null)).toBeNull();
    expect(upgradeStore([1])).toEqual([1]);
    expect(validateStore(upgradeStore({ schemaVersion: 3 }))).toMatchObject({ ok: false, reason: "incompatible-version" });
  });

  it("still reports a version 1 document that was damaged", () => {
    const damaged = { ...versionOne([]), recipes: "none" };
    expect(validateStore(upgradeStore(damaged))).toMatchObject({ ok: false, reason: "invalid", errors: ["recipes: must be a list."] });
  });
});
