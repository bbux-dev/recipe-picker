import { daysBetween } from "@shared/dates.ts";
import type { Preparation, Recipe, Store } from "@shared/types.ts";

/** Recipes offered for suggestions and the everyday catalog. Archived ones stay in history only. */
export function activeRecipes(store: Store): Recipe[] {
  return store.recipes.filter((recipe) => recipe.archivedAt === undefined);
}

/** The most recent `preparedOn` date for each recipe that has been cooked. */
export function lastPreparedByRecipe(preparations: readonly Preparation[]) {
  const latest = new Map<string, string>();
  for (const { recipeId, preparedOn } of preparations) {
    const known = latest.get(recipeId);
    if (known === undefined || preparedOn > known) latest.set(recipeId, preparedOn);
  }
  return latest;
}

/** Format a `YYYY-MM-DD` calendar date without shifting it through a time zone. */
export function formatCalendarDate(date: string, today: string, style: "short" | "long" = "long") {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: style === "long" ? "long" : undefined,
    month: style === "long" ? "long" : "short",
    day: "numeric",
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function describeLastCooked(lastPreparedOn: string | undefined, today: string) {
  if (lastPreparedOn === undefined) return "Not cooked yet";
  const days = daysBetween(lastPreparedOn, today);
  if (days <= 0) return "Cooked today";
  if (days === 1) return "Cooked yesterday";
  if (days < 14) return `Cooked ${days} days ago`;
  return `Last cooked ${formatCalendarDate(lastPreparedOn, today, "short")}`;
}

export type HistoryDay = { date: string; preparations: Preparation[] };

/** Preparations grouped by day, newest day first; within a day, most recently recorded first. */
export function groupByDay(preparations: readonly Preparation[], recipeId?: string): HistoryDay[] {
  const days = new Map<string, Preparation[]>();
  for (const preparation of preparations) {
    if (recipeId !== undefined && preparation.recipeId !== recipeId) continue;
    const day = days.get(preparation.preparedOn) ?? [];
    day.push(preparation);
    days.set(preparation.preparedOn, day);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([date, entries]) => ({
      date,
      preparations: entries.sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : a.recordedAt > b.recordedAt ? -1 : 0)),
    }));
}

export type PreparationDetails = { preparedOn: string; notes: string };

function withNotes<T extends { notes?: string }>(entry: T, notes: string): T {
  const next = { ...entry };
  const trimmed = notes.trim();
  if (trimmed) next.notes = trimmed;
  else delete next.notes;
  return next;
}

/**
 * Record one actual cooking occurrence. `id` and `recordedAt` are created by the caller at the
 * moment of the action, so a retried save carries the same record rather than a second one.
 */
export function addPreparation(
  store: Store,
  recipe: Recipe,
  details: PreparationDetails,
  operation: { id: string; recordedAt: string },
): Store {
  const preparation = withNotes<Preparation>(
    {
      id: operation.id,
      recipeId: recipe.id,
      recipeNameAtTime: recipe.name,
      preparedOn: details.preparedOn,
      recordedAt: operation.recordedAt,
    },
    details.notes,
  );
  return { ...store, preparations: [...store.preparations, preparation] };
}

export function updatePreparation(store: Store, id: string, details: PreparationDetails): Store {
  return {
    ...store,
    preparations: store.preparations.map((entry) =>
      entry.id === id ? withNotes({ ...entry, preparedOn: details.preparedOn }, details.notes) : entry,
    ),
  };
}

export function removePreparation(store: Store, id: string): Store {
  return { ...store, preparations: store.preparations.filter((entry) => entry.id !== id) };
}

/** Put back a removed record unchanged, unless it is already present. */
export function restorePreparation(store: Store, preparation: Preparation): Store {
  if (store.preparations.some((entry) => entry.id === preparation.id)) return store;
  return { ...store, preparations: [...store.preparations, preparation] };
}
