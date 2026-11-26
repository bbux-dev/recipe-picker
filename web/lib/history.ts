import { addDays, dateOfWeekday, daysBetween } from "@shared/dates.ts";
import { weekdays, type Dinner, type Recipe, type Store, type Week, type Weekday } from "@shared/types.ts";

/** Recipes offered for suggestions and the everyday catalog. Archived ones stay in history only. */
export function activeRecipes(store: Store): Recipe[] {
  return store.recipes.filter((recipe) => recipe.archivedAt === undefined);
}

/**
 * The latest date each recipe is on the plan, counting only days before `before`. A planned
 * dinner is taken as cooked, so this is "last cooked" as of that date.
 */
export function lastPlannedByRecipe(weeks: readonly Week[], before: string) {
  const latest = new Map<string, string>();
  for (const week of weeks) {
    for (const day of weekdays) {
      const dinner = week.days[day];
      if (dinner?.kind !== "recipe") continue;
      const date = dateOfWeekday(week.weekOf, day);
      const known = latest.get(dinner.recipeId);
      if (date < before && (known === undefined || date > known)) latest.set(dinner.recipeId, date);
    }
  }
  return latest;
}

/** Last cooked as of today, with today's own dinner included. */
export function lastCookedByRecipe(weeks: readonly Week[], today: string) {
  return lastPlannedByRecipe(weeks, addDays(today, 1));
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

export function describeLastCooked(lastOn: string | undefined, today: string) {
  if (lastOn === undefined) return "Not cooked yet";
  const days = daysBetween(lastOn, today);
  if (days < 0) return `Planned for ${formatCalendarDate(lastOn, today, "short")}`;
  if (days === 0) return "Cooked today";
  if (days === 1) return "Cooked yesterday";
  if (days < 14) return `Cooked ${days} days ago`;
  return `Last cooked ${formatCalendarDate(lastOn, today, "short")}`;
}

export type PastDinner = { day: Weekday; date: string; dinner: Dinner };
export type PastWeek = { weekOf: string; dinners: PastDinner[] };

/** Dinners up to and including today, newest week first and newest day first within a week. */
export function pastWeeks(weeks: readonly Week[], today: string): PastWeek[] {
  return [...weeks]
    .sort((a, b) => (a.weekOf < b.weekOf ? 1 : -1))
    .map((week) => ({
      weekOf: week.weekOf,
      dinners: weekdays
        .flatMap((day) => {
          const dinner = week.days[day];
          const date = dateOfWeekday(week.weekOf, day);
          return dinner && date <= today ? [{ day, date, dinner }] : [];
        })
        .reverse(),
    }))
    .filter((week) => week.dinners.length > 0);
}
