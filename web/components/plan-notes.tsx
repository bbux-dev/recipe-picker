import type { Recipe } from "@shared/types.ts";
import { limitConflicts, type PlanLimit } from "@/lib/meal-selection";

type PlanNotesProps = {
  /** The recipes on the week's days. */
  recipes: Recipe[];
  /** Suggested recipes that were cooked recently, picked because nothing else fit. */
  repeatIds: ReadonlySet<string>;
  cooldownDays: number;
  /** True when suggestions could not fill every weeknight. */
  hasUnfilledNights: boolean;
  /** True when the household has no recipes to suggest at all. */
  noRecipes: boolean;
  isDraft: boolean;
};

const limitDescriptions: Record<PlanLimit, string> = {
  hard: "more than one hard meal",
  disliked: "more than one meal that someone dislikes",
  cuisine: "the same cuisine twice",
};

const list = new Intl.ListFormat("en-US");

/** Explains anything about the week's plan that might surprise: gaps, recent repeats, and broken balance rules. */
export function PlanNotes({ recipes, repeatIds, cooldownDays, hasUnfilledNights, noRecipes, isDraft }: PlanNotesProps) {
  const repeats = recipes.filter((recipe) => repeatIds.has(recipe.id));
  const conflicts = limitConflicts(recipes);

  return (
    <div className="mx-auto mt-6 max-w-2xl space-y-2 text-pretty text-center text-sm text-[#765d68] empty:hidden">
      {hasUnfilledNights && (
        <p>
          {noRecipes
            ? "There are no recipes to suggest yet."
            : "There were not enough recipes that fit together to fill every night. A week has at most one hard meal, one meal that someone dislikes, and one meal from each cuisine other than American."}
        </p>
      )}
      {repeats.length > 0 && (
        <p>
          {list.format(repeats.map((recipe) => recipe.name))} {repeats.length === 1 ? "was" : "were"} cooked in the {cooldownDays}{" "}
          days before this week. There were not enough other meals to fill the plan.
        </p>
      )}
      {conflicts.length > 0 && (
        <p>
          This week includes {list.format(conflicts.map((limit) => limitDescriptions[limit]))}.
          {isDraft ? " Shuffling will not add to it." : ""}
        </p>
      )}
    </div>
  );
}
