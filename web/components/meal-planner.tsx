import { useMemo, useRef, useState } from "react";
import { UtensilsCrossed } from "lucide-react";
import { dateOfWeekday } from "@shared/dates.ts";
import { weekdays, type Store, type Weekday } from "@shared/types.ts";
import { AppMenu } from "@/components/app-menu";
import { DayCard, type DayDinner } from "@/components/day-card";
import { DinnerDialog } from "@/components/dinner-dialog";
import { PlanNotes } from "@/components/plan-notes";
import { RecipeDialogs } from "@/components/recipe-dialogs";
import { ErrorNote } from "@/components/shared/notes";
import { WeekHeader } from "@/components/week-header";
import { useHouseholdEdit } from "@/hooks/use-household-edit";
import { useHouseholdToday } from "@/hooks/use-household-today";
import { useMealPlannerTools } from "@/hooks/use-meal-planner-tools";
import { useRecipeDialogState } from "@/hooks/use-recipe-dialog-state";
import { useWeekPlan } from "@/hooks/use-week-plan";
import { activeRecipes, describeLastCooked, formatCalendarDate, lastCookedByRecipe } from "@/lib/history";
import { useHouseholdState } from "@/lib/household-context";
import { recipesOn, sameDinner, weekdayNames } from "@/lib/week-plan";
import { version } from "@/package.json";

type MealPlannerProps = {
  /** The loaded household. A week's plan stays on this device as a draft until it is saved. */
  store: Store;
};

/** The planning screen: one week of dinners, the menu, and the dialogs opened from them. */
export function MealPlanner({ store }: MealPlannerProps) {
  const { save } = useHouseholdState();
  const { canSave, error, clearError, edit } = useHouseholdEdit();
  const today = useHouseholdToday(store.settings.timeZone);
  const plan = useWeekPlan({ store, today, canSave, edit });
  const { weekOf, days, isDraft } = plan;

  const menuButton = useRef<HTMLButtonElement>(null);
  const recipeDialog = useRecipeDialogState(menuButton);
  const [choosing, setChoosing] = useState<Weekday | null>(null);

  const meals = useMemo(() => activeRecipes(store), [store]);
  const lastCooked = useMemo(() => lastCookedByRecipe(store.weeks, today), [store.weeks, today]);
  const weekRecipes = useMemo(() => recipesOn(store, days), [days, store]);

  const dinnerOn = (day: Weekday): DayDinner => {
    const dinner = days[day];
    if (!dinner) return null;
    if (dinner.kind === "out") return dinner;
    const recipe = store.recipes.find((entry) => entry.id === dinner.recipeId);
    return recipe ? { kind: "recipe", recipe } : { kind: "missing" };
  };

  const showWeek = (next: string) => {
    clearError();
    plan.showWeek(next);
  };

  useMealPlannerTools({
    weekOf,
    saved: !isDraft,
    days: weekdays.map((day) => {
      const dinner = dinnerOn(day);
      return {
        day,
        date: dateOfWeekday(weekOf, day),
        dinner:
          dinner?.kind === "recipe"
            ? { kind: "recipe" as const, recipeId: dinner.recipe.id, name: dinner.recipe.name }
            : dinner?.kind === "out"
              ? { kind: "out" as const, place: dinner.place ?? null }
              : null,
        locked: plan.lockedDays.includes(day),
      };
    }),
    onShuffle: plan.shuffle,
    onSetLocks: plan.setLocks,
  });

  return (
    <main className="min-h-screen overflow-hidden bg-[#f7eee8] text-[#321827]">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[34rem] bg-[radial-gradient(circle_at_12%_0%,rgba(245,183,110,0.38),transparent_42%),radial-gradient(circle_at_88%_8%,rgba(163,74,91,0.28),transparent_38%)]" />

      <div className="relative mx-auto max-w-[90rem] px-4 pb-12 pt-6 sm:px-8 sm:pt-9 lg:px-12">
        <header className="mb-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-[#321827] text-[#ffd88d] shadow-lg shadow-[#6d3b4b]/20">
              <UtensilsCrossed aria-hidden="true" className="size-5" />
            </span>
            <div>
              <p className="font-serif text-xl font-bold tracking-[-0.03em]">Recipe Picker</p>
              <p className="text-sm text-[#765d68]">The week&apos;s dinner plan</p>
            </div>
          </div>
          <AppMenu
            store={store}
            today={today}
            lastCooked={lastCooked}
            menuButton={menuButton}
            onOpenWeek={showWeek}
            onView={recipeDialog.view}
            onEdit={recipeDialog.edit}
            onAdd={recipeDialog.add}
          />
        </header>

        <WeekHeader
          weekOf={weekOf}
          today={today}
          status={isDraft ? (plan.isPastWeek ? "past-draft" : "draft") : save === "saved" || save === "saving" ? save : "unsaved"}
          canSave={canSave}
          canShuffle={plan.canShuffle}
          onShowWeek={showWeek}
          onSave={() => void plan.savePlan()}
          onShuffle={plan.shuffle}
        />

        {error && <ErrorNote className="mb-5">{error}</ErrorNote>}

        <section aria-label="Dinner plan for the week" className="grid gap-2.5 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
          {weekdays.map((day) => {
            const dinner = dinnerOn(day);
            const date = dateOfWeekday(weekOf, day);
            const recipeId = dinner?.kind === "recipe" ? dinner.recipe.id : undefined;
            return (
              <DayCard
                key={day}
                dayName={weekdayNames[day]}
                dateLabel={formatCalendarDate(date, today, "short")}
                isToday={date === today}
                dinner={dinner}
                lock={isDraft ? { locked: plan.lockedDays.includes(day), onChange: (locked) => plan.setLock(day, locked) } : undefined}
                lastCooked={recipeId ? describeLastCooked(plan.lastBeforeWeek.get(recipeId), today) : undefined}
                recentRepeat={recipeId !== undefined && plan.repeatIds.has(recipeId)}
                usual={days[day] !== undefined && sameDinner(days[day], store.settings.usualDinners[day])}
                canSave={canSave}
                onUsualChange={(usual) => plan.setUsual(day, usual)}
                onChange={() => setChoosing(day)}
                onView={recipeDialog.view}
              />
            );
          })}
        </section>

        <PlanNotes
          recipes={weekRecipes}
          repeatIds={plan.repeatIds}
          cooldownDays={store.settings.repeatCooldownDays}
          hasUnfilledNights={plan.unfilledDays.length > 0}
          noRecipes={meals.length === 0}
          isDraft={isDraft}
        />

        <footer className="mt-10 pb-16 text-center text-xs text-[#765d68]">Recipe Picker v{version}</footer>
      </div>

      {choosing && (
        <DinnerDialog
          key={choosing}
          dayName={weekdayNames[choosing]}
          dateLabel={formatCalendarDate(dateOfWeekday(weekOf, choosing), today)}
          current={days[choosing]}
          recipes={meals}
          places={store.places}
          lastCooked={lastCooked}
          today={today}
          onChoose={(dinner) => {
            plan.setDayDinner(choosing, dinner);
            setChoosing(null);
          }}
          onSuggest={() => {
            const found = plan.suggestFor(choosing);
            if (found) setChoosing(null);
            return found;
          }}
          onClose={() => setChoosing(null)}
        />
      )}

      <RecipeDialogs
        store={store}
        dialog={recipeDialog.dialog}
        lastCooked={lastCooked}
        today={today}
        canSave={canSave}
        onEdit={recipeDialog.edit}
        onClose={recipeDialog.close}
        onCloseAutoFocus={recipeDialog.returnFocus}
      />
    </main>
  );
}
