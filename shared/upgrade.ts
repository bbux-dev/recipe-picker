import { isCalendarDate, weekdayOf, weekStart } from "./dates.ts";
import { DEFAULT_SETTINGS, SCHEMA_VERSION, type Dinner, type Weekday } from "./types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Bring a document written by an earlier schema up to the current one. Anything that is not a
 * recognized earlier version is returned unchanged, for validation to accept or explain.
 *
 * Version 1 kept a list of "cooked" records. Each becomes that day's dinner in its week, since a
 * planned dinner now counts as eaten. A day holds one dinner, so when several were recorded on
 * one date the most recently recorded is kept. Notes on those records are not carried over.
 */
export function upgradeStore(value: unknown): unknown {
  if (!isRecord(value) || value.schemaVersion !== 1) return value;

  const records = Array.isArray(value.preparations) ? value.preparations.filter(isRecord) : [];
  const byRecordedAt = [...records].sort((a, b) => String(a.recordedAt).localeCompare(String(b.recordedAt)));

  const weeks = new Map<string, Partial<Record<Weekday, Dinner>>>();
  for (const record of byRecordedAt) {
    if (!isCalendarDate(record.preparedOn) || typeof record.recipeId !== "string") continue;
    const weekOf = weekStart(record.preparedOn);
    const days = weeks.get(weekOf) ?? {};
    days[weekdayOf(record.preparedOn)] = { kind: "recipe", recipeId: record.recipeId };
    weeks.set(weekOf, days);
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    rev: value.rev,
    settings: {
      ...(isRecord(value.settings) ? value.settings : {}),
      usualDinners: structuredClone(DEFAULT_SETTINGS.usualDinners),
    },
    recipes: value.recipes,
    places: [],
    weeks: [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([weekOf, days]) => ({ weekOf, days })),
  };
}
