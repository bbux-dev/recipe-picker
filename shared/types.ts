export const difficulties = ["easy", "medium", "hard"] as const;

export type Difficulty = (typeof difficulties)[number];

export const SCHEMA_VERSION = 1;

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

/** One actual cooking occurrence. Several may share a recipe and date. */
export type Preparation = {
  /** Operation ID, reused when a save is retried. */
  id: string;
  recipeId: string;
  /** Label preserved after the recipe is renamed. */
  recipeNameAtTime: string;
  /** Household calendar date, `YYYY-MM-DD`. Not a UTC instant. */
  preparedOn: string;
  /** UTC timestamp. */
  recordedAt: string;
  notes?: string;
};

export type HouseholdSettings = {
  /** IANA time zone that defines the household calendar. */
  timeZone: string;
  repeatCooldownDays: number;
};

export type Store = {
  schemaVersion: typeof SCHEMA_VERSION;
  /** Storage concurrency revision; unrelated to `schemaVersion`. */
  rev: number;
  settings: HouseholdSettings;
  recipes: Recipe[];
  preparations: Preparation[];
};

export const DEFAULT_SETTINGS: HouseholdSettings = {
  timeZone: "America/Los_Angeles",
  repeatCooldownDays: 7,
};
