import { addDays, weekdayOf, weekStart } from "@shared/dates.ts";
import { weekdays, type Dinner, type Recipe, type Store, type Week, type Weekday } from "@shared/types.ts";
import { activeRecipes, lastPlannedByRecipe } from "@/lib/history";
import { selectPlan } from "@/lib/meal-selection";

export type WeekDays = Partial<Record<Weekday, Dinner>>;

/** The nights a new week gets suggestions for. Other days start with their usual dinner or empty. */
export const SUGGESTED_DAYS: readonly Weekday[] = ["mon", "tue", "wed", "thu"];

export const weekdayNames: Record<Weekday, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

/**
 * A week's plan while it is still being worked out on one device. Nothing here is saved to the
 * household, and none of it counts as history, until the plan is saved.
 */
export type WeekDraft = {
  weekOf: string;
  days: WeekDays;
  /** Days that a shuffle leaves alone: usual dinners, kept suggestions, and anything chosen by hand. */
  lockedDays: Weekday[];
  /** Suggested recipes that were cooked recently, picked because nothing else fit. */
  repeatIds: string[];
};

/**
 * The week the household is planning: this week from Monday to Friday, and the coming week on
 * Saturday and Sunday, when the shopping for it is done.
 */
export function planningWeek(today: string) {
  const day = weekdayOf(today);
  const monday = weekStart(today);
  return day === "sat" || day === "sun" ? addDays(monday, 7) : monday;
}

export function findWeek(store: Store, weekOf: string): Week | undefined {
  return store.weeks.find((week) => week.weekOf === weekOf);
}

export function sameDinner(a: Dinner | undefined, b: Dinner | undefined) {
  if (a === undefined || b === undefined) return a === b;
  if (a.kind === "recipe") return b.kind === "recipe" && a.recipeId === b.recipeId;
  return b.kind === "out" && (a.place ?? "") === (b.place ?? "");
}

function withDinner(days: WeekDays, day: Weekday, dinner: Dinner | undefined): WeekDays {
  const rest: WeekDays = Object.fromEntries(Object.entries(days).filter(([key]) => key !== day));
  return dinner ? { ...rest, [day]: dinner } : rest;
}

/** Save a whole week's plan, replacing whatever was saved for that week. */
export function saveWeek(store: Store, weekOf: string, days: WeekDays): Store {
  const weeks = [...store.weeks.filter((week) => week.weekOf !== weekOf), { weekOf, days: { ...days } }];
  return { ...store, weeks: weeks.sort((a, b) => a.weekOf.localeCompare(b.weekOf)) };
}

/** Set or clear one day's dinner in a saved week. */
export function setDinner(store: Store, weekOf: string, day: Weekday, dinner: Dinner | undefined): Store {
  return saveWeek(store, weekOf, withDinner(findWeek(store, weekOf)?.days ?? {}, day, dinner));
}

/** Set or clear the dinner every new week starts with on `day`. Saved weeks are not changed. */
export function setUsualDinner(store: Store, day: Weekday, dinner: Dinner | undefined): Store {
  return { ...store, settings: { ...store.settings, usualDinners: withDinner(store.settings.usualDinners, day, dinner) } };
}

const samePlace = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Remember a place to eat out. A name already on the list, in any letter case, is left as it is. */
export function addPlace(store: Store, name: string): Store {
  const place = name.trim();
  if (!place || store.places.some((known) => samePlace(known, place))) return store;
  return { ...store, places: [...store.places, place].sort((a, b) => a.localeCompare(b)) };
}

/** Drop a place from the list. Dinners already planned there keep its name. */
export function removePlace(store: Store, name: string): Store {
  return { ...store, places: store.places.filter((known) => !samePlace(known, name)) };
}

/** The recipes on a week's days, in weekday order, skipping any that no longer exist. */
export function recipesOn(store: Store, days: WeekDays, only: readonly Weekday[] = weekdays): Recipe[] {
  return only.flatMap((day) => {
    const dinner = days[day];
    const recipe = dinner?.kind === "recipe" ? store.recipes.find((entry) => entry.id === dinner.recipeId) : undefined;
    return recipe ? [recipe] : [];
  });
}

/**
 * Suggest recipes for `open` days of a week, balanced against the recipes on its other days and
 * preferring ones not cooked in the cooldown before the week starts. A day that nothing fits is
 * left empty. Returns the new days and which picks are recent repeats.
 */
function fill(store: Store, weekOf: string, days: WeekDays, open: readonly Weekday[], random: () => number) {
  const kept = recipesOn(store, days, weekdays.filter((day) => !open.includes(day)));
  const shown = recipesOn(store, days, open);
  const keptIds = new Set(kept.map((recipe) => recipe.id));

  const picked = selectPlan(activeRecipes(store), {
    // Recency is measured from the week being planned, not from the day it is planned on.
    today: weekOf,
    cooldownDays: store.settings.repeatCooldownDays,
    lastPrepared: lastPlannedByRecipe(store.weeks, weekOf),
    current: [...kept, ...shown.filter((recipe) => !keptIds.has(recipe.id))],
    lockedIds: keptIds,
    count: kept.length + open.length,
    random,
  });
  const picks = picked.meals.filter((recipe) => !keptIds.has(recipe.id));

  let next = days;
  open.forEach((day, index) => {
    const recipe = picks.at(index);
    next = withDinner(next, day, recipe ? { kind: "recipe", recipeId: recipe.id } : undefined);
  });
  return { days: next, repeatIds: picked.recentRepeatIds };
}

/**
 * A first plan for a week nobody has saved yet: the usual dinners, kept, and suggestions for the
 * other nights from Monday to Thursday. A week already in the past starts empty instead, to be
 * filled in by hand with what was actually eaten.
 */
export function draftWeek(store: Store, weekOf: string, today: string, random: () => number = Math.random): WeekDraft {
  if (weekOf < weekStart(today)) return { weekOf, days: {}, lockedDays: [], repeatIds: [] };

  let days: WeekDays = {};
  for (const day of weekdays) {
    const usual = store.settings.usualDinners[day];
    // A usual recipe that has since been archived is skipped rather than planned.
    const available = usual?.kind !== "recipe" || activeRecipes(store).some((recipe) => recipe.id === usual.recipeId);
    if (usual && available) days = withDinner(days, day, usual);
  }
  const lockedDays = weekdays.filter((day) => days[day] !== undefined);
  const open = SUGGESTED_DAYS.filter((day) => days[day] === undefined);
  return { weekOf, lockedDays, ...fill(store, weekOf, days, open, random) };
}

/** Days a shuffle replaces: unlocked suggestions, and unlocked empty nights from Monday to Thursday. */
export function shuffledDays(draft: WeekDraft): Weekday[] {
  return weekdays.filter((day) => {
    if (draft.lockedDays.includes(day)) return false;
    const dinner = draft.days[day];
    return dinner ? dinner.kind === "recipe" : SUGGESTED_DAYS.includes(day);
  });
}

export function shuffleDraft(store: Store, draft: WeekDraft, random: () => number = Math.random): WeekDraft {
  const filled = fill(store, draft.weekOf, draft.days, shuffledDays(draft), random);
  const keptIds = new Set(recipesOn(store, filled.days, draft.lockedDays).map((recipe) => recipe.id));
  return {
    ...draft,
    days: filled.days,
    // A kept recent repeat keeps its mark; the unlocked ones were just replaced.
    repeatIds: [...draft.repeatIds.filter((id) => keptIds.has(id)), ...filled.repeatIds],
  };
}

/** One suggested recipe for `day`, balanced against the rest of the week. `undefined` when nothing fits. */
export function suggestDinner(store: Store, weekOf: string, days: WeekDays, day: Weekday, random: () => number = Math.random) {
  return fill(store, weekOf, days, [day], random).days[day];
}

/** Set one day in a draft by hand. A day chosen by hand, even to be empty, is kept through shuffles. */
export function setDraftDinner(draft: WeekDraft, day: Weekday, dinner: Dinner | undefined): WeekDraft {
  return {
    ...draft,
    days: withDinner(draft.days, day, dinner),
    lockedDays: weekdays.filter((entry) => entry === day || draft.lockedDays.includes(entry)),
  };
}

export function setDraftLock(draft: WeekDraft, day: Weekday, locked: boolean): WeekDraft {
  return { ...draft, lockedDays: weekdays.filter((entry) => (entry === day ? locked : draft.lockedDays.includes(entry))) };
}
