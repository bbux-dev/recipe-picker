import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Sparkles, UtensilsCrossed } from "lucide-react";
import type { Recipe, Store } from "@shared/types.ts";
import { AppMenu } from "@/components/app-menu";
import { CookedDialog } from "@/components/cooked-dialog";
import { MealCard } from "@/components/meal-card";
import { Button } from "@/components/ui/button";
import { useHouseholdToday } from "@/hooks/use-household-today";
import { useMealPlannerTools } from "@/hooks/use-meal-planner-tools";
import { activeRecipes, addPreparation, describeLastCooked, lastPreparedByRecipe, type PreparationDetails } from "@/lib/history";
import { useHouseholdClient, useHouseholdState } from "@/lib/household-context";
import { refreshMealPlan, selectMeals } from "@/lib/meal-selection";
import { version } from "@/package.json";

const STORAGE_KEY = "recipe-picker-plan-v1";
const STORAGE_TTL_MS = 60 * 60 * 1000;

type StoredPlan = {
  mealIds: string[];
  lockedIds: string[];
  cachedAt: number;
};

type MealPlannerProps = {
  /** The loaded household. Suggestions and locks stay on this device; only cooking records are saved to it. */
  store: Store;
};

function readStoredPlan(meals: Recipe[]): {
  plan?: string[];
  lockedIds: Set<string>;
  cachedAt?: number;
} {
  try {
    const navigation = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (navigation?.type === "reload") {
      localStorage.removeItem(STORAGE_KEY);
      return { lockedIds: new Set() };
    }

    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { lockedIds: new Set() };

    const parsed = JSON.parse(stored) as StoredPlan;
    if (!parsed.cachedAt || Date.now() - parsed.cachedAt >= STORAGE_TTL_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return { lockedIds: new Set() };
    }

    const restoredPlan = parsed.mealIds.filter((id) => meals.some((meal) => meal.id === id));
    return {
      plan: restoredPlan.length === 4 ? restoredPlan : undefined,
      lockedIds: new Set(parsed.lockedIds),
      cachedAt: parsed.cachedAt,
    };
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return { lockedIds: new Set() };
  }
}

export function MealPlanner({ store }: MealPlannerProps) {
  const client = useHouseholdClient();
  const { offline, save } = useHouseholdState();
  const meals = useMemo(() => activeRecipes(store), [store]);
  const today = useHouseholdToday(store.settings.timeZone);
  const lastPrepared = useMemo(() => lastPreparedByRecipe(store.preparations), [store.preparations]);

  const [stored] = useState(() => readStoredPlan(meals));
  // The plan holds IDs so a renamed recipe shows its new name and keeps its slot and lock.
  const [planIds, setPlanIds] = useState(() => stored.plan ?? selectMeals(meals).map((meal) => meal.id));
  const [lockedIds, setLockedIds] = useState<Set<string>>(stored.lockedIds);
  const [cachedAt] = useState(() => stored.cachedAt ?? Date.now());
  const [cooking, setCooking] = useState<Recipe | null>(null);
  const catalogIds = useMemo(() => new Set(meals.map((meal) => meal.id)), [meals]);
  const plan = useMemo(
    () => planIds.map((id) => meals.find((meal) => meal.id === id)).filter((meal): meal is Recipe => Boolean(meal)),
    [meals, planIds],
  );
  const canRecord = !offline && save !== "conflict";

  useEffect(() => {
    const stored: StoredPlan = {
      mealIds: planIds,
      lockedIds: [...lockedIds],
      cachedAt,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  }, [cachedAt, lockedIds, planIds]);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {
        // Local previews may not serve public assets until their first full reload.
      });
    }
  }, []);

  const handleRefresh = useCallback(() => {
    setPlanIds(refreshMealPlan(meals, plan, lockedIds).map((meal) => meal.id));
  }, [lockedIds, meals, plan]);

  // The record's ID and timestamp are fixed when the form is submitted, so a retried save
  // carries the same record instead of adding another.
  const handleCookedSubmit = useCallback(
    (recipe: Recipe, details: PreparationDetails) => {
      const operation = { id: crypto.randomUUID(), recordedAt: new Date().toISOString() };
      return client.update((current) => addPreparation(current, recipe, details, operation));
    },
    [client],
  );

  const handleLockChange = useCallback((mealId: string, locked: boolean) => {
    setLockedIds((current) => {
      const next = new Set(current);
      if (locked) next.add(mealId);
      else next.delete(mealId);
      return next;
    });
  }, []);

  const handleSetLocks = useCallback((mealIds: string[]) => {
    setLockedIds(new Set(mealIds));
  }, []);

  useMealPlannerTools({
    plan,
    lockedIds,
    catalogIds,
    onShuffle: handleRefresh,
    onSetLocks: handleSetLocks,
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
              <p className="text-sm text-[#765d68]">This week&apos;s dinner plan</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-[#d7bbb4] bg-white/45 px-4 py-2 text-sm font-semibold text-[#765d68] backdrop-blur sm:block">
              {lockedIds.size} of 4 saved
            </span>
            <AppMenu
              recipes={meals}
              lastPrepared={lastPrepared}
              preparationCount={store.preparations.length}
              today={today}
              canRecord={canRecord}
              onCooked={setCooking}
            />
          </div>
        </header>

        <section className="mb-8 grid items-end gap-6 lg:grid-cols-[1fr_auto]">
          <div className="max-w-3xl">
            <p className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-[0.16em] text-[#9b4e5b]">
              <Sparkles aria-hidden="true" className="size-4" />
              Four balanced picks
            </p>
            <h1 className="text-balance font-serif text-[clamp(2.8rem,7vw,5.8rem)] font-semibold leading-[0.9] tracking-[-0.055em]">
              Dinner, decided.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-[#6c5260] sm:text-lg">
              Lock the meals you want to keep, then shuffle the rest. We&apos;ll balance cuisine, effort, and household favorites.
            </p>
          </div>

          <Button
            type="button"
            size="lg"
            onClick={handleRefresh}
            className="h-14 w-full rounded-2xl bg-[#8d4050] px-6 text-base font-bold text-white shadow-[0_14px_30px_-14px_rgba(83,32,51,0.8)] hover:bg-[#753344] lg:w-auto"
          >
            <RefreshCw aria-hidden="true" className="size-5" />
            Shuffle unlocked meals
          </Button>
        </section>

        <section aria-label="Weekly meal suggestions" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {plan.map((meal, index) => (
            <MealCard
              key={`${index}-${meal.id}`}
              meal={meal}
              index={index}
              locked={lockedIds.has(meal.id)}
              lastCooked={describeLastCooked(lastPrepared.get(meal.id), today)}
              canRecord={canRecord}
              onLockChange={handleLockChange}
              onCooked={setCooking}
            />
          ))}
        </section>

        {plan.length < 4 && (
          <p className="mt-6 text-center text-sm text-[#765d68]">
            {plan.length === 0 ? "There are no recipes to suggest yet." : "There are not enough recipes to fill four nights."}
          </p>
        )}

        <footer className="mt-10 pb-16 text-center text-xs text-[#765d68]">Recipe Picker v{version}</footer>
      </div>

      {cooking && (
        <CookedDialog
          key={cooking.id}
          title="Cooked this"
          recipeName={cooking.name}
          today={today}
          submitLabel="Save to history"
          onSubmit={(details) => handleCookedSubmit(cooking, details)}
          onClose={() => setCooking(null)}
        />
      )}
    </main>
  );
}
