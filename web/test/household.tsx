// Renders the app against the real API handler and in-memory storage, as one device.
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Preparation, Recipe, Store } from "@shared/types.ts";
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
    schemaVersion: 1,
    rev: 4,
    settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7 },
    recipes: RECIPES,
    preparations: [],
    ...overrides,
  };
}

export function cooked(id: string, recipeId: string, preparedOn: string, overrides: Partial<Preparation> = {}): Preparation {
  const name = RECIPES.find((entry) => entry.id === recipeId)?.name ?? recipeId;
  return { id, recipeId, recipeNameAtTime: name, preparedOn, recordedAt: `${preparedOn}T20:00:00Z`, ...overrides };
}

/** Show these four meals as the device's current suggestions. */
export function showPlan(mealIds: string[], lockedIds: string[] = []) {
  window.localStorage.setItem("recipe-picker-plan-v1", JSON.stringify({ mealIds, lockedIds, cachedAt: Date.now() }));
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
