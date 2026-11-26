export const difficulties = ["easy", "medium", "hard"] as const;

export type Difficulty = (typeof difficulties)[number];

export const SCHEMA_VERSION = 2;

/** Days of a planning week, which always starts on Monday. */
export const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

export type Weekday = (typeof weekdays)[number];

/** A catalog entry. `id` is opaque: never recompute it from the name. */
export type Recipe = {
  id: string;
  name: string;
  cuisine: string;
  difficulty: Difficulty;
  dislikedBy: string[];
  seasonal?: string;
  /** Exact same-origin path: `/assets/<file>` or `/media/<file>.webp`. */
  image?: string;
  /** Ordinary http(s) link; never fetched server-side. */
  sourceUrl?: string;
  ingredients?: string[];
  instructions?: string;
  notes?: string;
  /** UTC timestamp. Archived recipes stay readable in history. */
  archivedAt?: string;
};

/** What the household has for dinner on one day: a recipe from the catalog, or eating out. */
export type Dinner =
  | { kind: "recipe"; recipeId: string }
  /** `place` is free text such as "Andy's Sushi"; it may be left out until it is known. */
  | { kind: "out"; place?: string };

/**
 * One week's dinner plan. A planned dinner is taken as eaten once its day arrives, so past
 * weeks are the household's history. A day without an entry has nothing planned.
 */
export type Week = {
  /** The Monday the week starts on, `YYYY-MM-DD` in the household calendar. */
  weekOf: string;
  days: Partial<Record<Weekday, Dinner>>;
};

export type HouseholdSettings = {
  /** IANA time zone that defines the household calendar. */
  timeZone: string;
  repeatCooldownDays: number;
  /** Dinners a new week starts with, such as the same recipe every Monday or eating out on Friday. */
  usualDinners: Partial<Record<Weekday, Dinner>>;
};

export type Store = {
  schemaVersion: typeof SCHEMA_VERSION;
  /** Storage concurrency revision; unrelated to `schemaVersion`. */
  rev: number;
  settings: HouseholdSettings;
  recipes: Recipe[];
  /** Names of places the household eats out at, offered when planning a dinner out. */
  places: string[];
  /** At most one entry per week, in any order. */
  weeks: Week[];
};

export const DEFAULT_SETTINGS: HouseholdSettings = {
  timeZone: "America/Los_Angeles",
  repeatCooldownDays: 7,
  usualDinners: { fri: { kind: "out" } },
};
