// Renders the app against the real API handler and in-memory storage, as one device.
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Recipe, Store, Week, Weekday } from "@shared/types.ts";
import type { MemoryStorage } from "../../server/memory-storage.ts";
import { createDraftStorage, createSnapshotStorage } from "@/lib/draft-storage";
import { HouseholdContext } from "@/lib/household-context";
import { createStoreClient } from "@/lib/store-client";
import { connect } from "./support";

export function recipe(id: string, name: string, cuisine: string, overrides: Partial<Recipe> = {}): Recipe {
  return { id, name, cuisine, difficulty: "easy", dislikedBy: [], image: `/assets/${id}.webp`, ...overrides };
}

export const RECIPES = [
  recipe("tacos", "Tacos", "Mexican"),
  recipe("pasta", "Pasta", "Italian"),
  recipe("ramen", "Ramen", "Japanese"),
  recipe("curry", "Curry", "Indian"),
  recipe("quiche", "Quiche", "French"),
];

export function household(overrides: Partial<Store> = {}): Store {
  return {
    schemaVersion: 2,
    rev: 4,
    settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners: {} },
    recipes: RECIPES,
    places: [],
    weeks: [],
    ...overrides,
  };
}

/** A saved week of recipe dinners, such as `week("2026-11-23", { mon: "tacos" })`. */
export function week(weekOf: string, recipeByDay: Partial<Record<Weekday, string>>, out: Partial<Record<Weekday, string | true>> = {}): Week {
  const days: Week["days"] = {};
  for (const [day, recipeId] of Object.entries(recipeByDay)) days[day as Weekday] = { kind: "recipe", recipeId };
  for (const [day, place] of Object.entries(out)) days[day as Weekday] = place === true ? { kind: "out" } : { kind: "out", place };
  return { weekOf, days };
}

/** Put an unsaved plan for a week on this device, as if it had just been suggested. */
export function showDraft(weekOf: string, recipeByDay: Partial<Record<Weekday, string>>, lockedDays: Weekday[] = []) {
  window.localStorage.setItem(
    "recipe-picker-plan-v2",
    JSON.stringify({ ...week(weekOf, recipeByDay), lockedDays, repeatIds: [], cachedAt: Date.now() }),
  );
}

/** One device (browser) talking to the household in `storage`. */
export function createDevice(storage: MemoryStorage, local: Pick<Storage, "getItem" | "setItem" | "removeItem"> = window.localStorage) {
  const connection = connect(storage);
  const client = createStoreClient({
    fetcher: connection.fetcher,
    persistence: createDraftStorage(local),
    snapshot: createSnapshotStorage(local),
  });
  const wrap = (ui: ReactNode) => <HouseholdContext value={client}>{ui}</HouseholdContext>;
  return { client, connection, render: (ui: ReactNode) => render(wrap(ui)) };
}
