import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Sparkles, UtensilsCrossed } from "lucide-react";
import type { Recipe, Store } from "@shared/types.ts";
import { AppMenu } from "@/components/app-menu";
import { CookedDialog } from "@/components/cooked-dialog";
import { MealCard } from "@/components/meal-card";
import { RecipeDetailsDialog } from "@/components/recipe-details-dialog";
import { RecipeDialog } from "@/components/recipe-dialog";
import { Button } from "@/components/ui/button";
import { useHouseholdToday } from "@/hooks/use-household-today";
import { useMealPlannerTools } from "@/hooks/use-meal-planner-tools";
import { activeRecipes, addPreparation, describeLastCooked, lastPreparedByRecipe, type PreparationDetails } from "@/lib/history";
import { clearDeviceData, downloadJson, PLAN_STORAGE_KEY } from "@/lib/device-data";
import { useHouseholdClient, useHouseholdState } from "@/lib/household-context";
import { prepareImage } from "@/lib/image";
import { isWithinCooldown, limitConflicts, PLAN_SIZE, selectPlan, type PlanLimit } from "@/lib/meal-selection";
import {
  addRecipe,
  archivedRecipes,
  archiveRecipe,
  newRecipeId,
  recipeFromForm,
  restoreRecipe,
  updateRecipe,
  type RecipeForm,
} from "@/lib/recipes";
import { version } from "@/package.json";

const STORAGE_KEY = PLAN_STORAGE_KEY;
const STORAGE_TTL_MS = 60 * 60 * 1000;

type StoredPlan = {
  mealIds: string[];
  lockedIds: string[];
  /** Suggestions that were picked despite being cooked recently, because nothing else fit. */
  repeatIds?: string[];
  cachedAt: number;
};

const limitDescriptions: Record<PlanLimit, string> = {
  hard: "more than one hard meal",
  disliked: "more than one meal that someone dislikes",
  cuisine: "the same cuisine twice",
};

type MealPlannerProps = {
  /** The loaded household. Suggestions and locks stay on this device; only cooking records are saved to it. */
  store: Store;
};

function readStoredPlan(meals: Recipe[]): {
  plan?: string[];
  lockedIds: Set<string>;
  repeatIds?: string[];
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
    // Locks belong to the plan they were set on, so they are dropped with a plan that cannot be restored.
    if (restoredPlan.length !== PLAN_SIZE) return { lockedIds: new Set(), cachedAt: parsed.cachedAt };
    return {
      plan: restoredPlan,
      lockedIds: new Set(parsed.lockedIds),
      repeatIds: Array.isArray(parsed.repeatIds) ? parsed.repeatIds : [],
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

  const cooldownDays = store.settings.repeatCooldownDays;

  const [stored] = useState(() => readStoredPlan(meals));
  // The plan holds IDs so a renamed recipe shows its new name and keeps its slot and lock. It is
  // chosen once from the history known at that moment; later history changes update the labels
  // but never reshuffle what is on screen.
  const [suggestion, setSuggestion] = useState(() => {
    if (stored.plan) return { mealIds: stored.plan, repeatIds: stored.repeatIds ?? [] };
    const picked = selectPlan(meals, { today, cooldownDays, lastPrepared });
    return { mealIds: picked.meals.map((meal) => meal.id), repeatIds: picked.recentRepeatIds };
  });
  const planIds = suggestion.mealIds;
  const [lockedIds, setLockedIds] = useState<Set<string>>(stored.lockedIds);
  const [cachedAt] = useState(() => stored.cachedAt ?? Date.now());
  const [cooking, setCooking] = useState<Recipe | null>(null);
  // Dialogs are tracked by recipe ID so they follow a rename and close if the recipe goes away.
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const archived = useMemo(() => archivedRecipes(store), [store]);
  const viewing = viewingId === null ? undefined : store.recipes.find((recipe) => recipe.id === viewingId);
  const editing = editingId === null || editingId === "new" ? undefined : store.recipes.find((recipe) => recipe.id === editingId);
  const menuButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const catalogIds = useMemo(() => new Set(meals.map((meal) => meal.id)), [meals]);
  const plan = useMemo(
    () => planIds.map((id) => meals.find((meal) => meal.id === id)).filter((meal): meal is Recipe => Boolean(meal)),
    [meals, planIds],
  );
  const canRecord = !offline && save !== "conflict";
  const lockedMeals = useMemo(() => plan.filter((meal) => lockedIds.has(meal.id)), [lockedIds, plan]);
  const lockConflicts = useMemo(() => limitConflicts(lockedMeals), [lockedMeals]);
  // A fallback pick stops being a repeat if the record that made it one is corrected or removed.
  const repeatIds = useMemo(
    () =>
      new Set(suggestion.repeatIds.filter((id) => isWithinCooldown(lastPrepared.get(id), today, cooldownDays))),
    [cooldownDays, lastPrepared, suggestion.repeatIds, today],
  );
  const shownRepeats = plan.filter((meal) => repeatIds.has(meal.id));

  useEffect(() => {
    const stored: StoredPlan = {
      mealIds: planIds,
      lockedIds: [...lockedIds],
      repeatIds: suggestion.repeatIds,
      cachedAt,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  }, [cachedAt, lockedIds, planIds, suggestion.repeatIds]);

  const handleRefresh = useCallback(() => {
    const picked = selectPlan(meals, { today, cooldownDays, lastPrepared, current: plan, lockedIds });
    setSuggestion({
      mealIds: picked.meals.map((meal) => meal.id),
      // A locked fallback pick keeps its mark; unlocked ones were just replaced.
      repeatIds: [...suggestion.repeatIds.filter((id) => lockedIds.has(id)), ...picked.recentRepeatIds],
    });
  }, [cooldownDays, lastPrepared, lockedIds, meals, plan, suggestion.repeatIds, today]);

  // The record's ID and timestamp are fixed when the form is submitted, so a retried save
  // carries the same record instead of adding another.
  const handleCookedSubmit = useCallback(
    (recipe: Recipe, details: PreparationDetails) => {
      const operation = { id: crypto.randomUUID(), recordedAt: new Date().toISOString() };
      return client.update((current) => addPreparation(current, recipe, details, operation));
    },
    [client],
  );

  // The recipe dialogs open from controls that may be gone by the time they close (a menu item,
  // or a button in another dialog), so focus is sent back by hand: to the control that started
  // it while that still exists, otherwise to the menu button.
  const rememberOpener = useCallback(() => {
    if (viewingId === null && editingId === null) opener.current = document.activeElement;
  }, [editingId, viewingId]);
  const returnFocus = useCallback((event: Event) => {
    event.preventDefault();
    const target = opener.current instanceof HTMLElement && opener.current.isConnected ? opener.current : menuButton.current;
    target?.focus();
  }, []);

  const handleView = useCallback(
    (recipe: Recipe) => {
      rememberOpener();
      setViewingId(recipe.id);
    },
    [rememberOpener],
  );
  const handleEdit = useCallback(
    (recipe: Recipe) => {
      rememberOpener();
      setViewingId(null);
      setEditingId(recipe.id);
    },
    [rememberOpener],
  );
  const handleAdd = useCallback(() => {
    rememberOpener();
    setEditingId("new");
  }, [rememberOpener]);

  // A new recipe's ID is fixed when the form is submitted, so a retried save carries the same
  // recipe instead of adding another.
  const handleRecipeSubmit = useCallback(
    (form: RecipeForm) => {
      if (editingId === null) return client.update((current) => current);
      if (editingId !== "new") return client.update((current) => updateRecipe(current, editingId, form));
      const recipe = recipeFromForm(form, newRecipeId(form.name, crypto.randomUUID()));
      return client.update((current) => addRecipe(current, recipe));
    },
    [client, editingId],
  );

  const handleUploadPhoto = useCallback(
    async (photo: File) => {
      try {
        return await client.uploadImage(await prepareImage(photo));
      } catch (reason) {
        return { ok: false as const, error: reason instanceof Error ? reason.message : "The photo could not be prepared." };
      }
    },
    [client],
  );

  const handleArchive = useCallback(() => {
    const archivedAt = new Date().toISOString();
    return client.update((current) => (editingId ? archiveRecipe(current, editingId, archivedAt) : current));
  }, [client, editingId]);

  const handleRestore = useCallback(
    async (recipe: Recipe) => {
      const result = await client.update((current) => restoreRecipe(current, recipe.id));
      return result.ok || result.reason === "unsaved" ? null : (result.errors[0] ?? "That recipe could not be restored.");
    },
    [client],
  );

  // The whole household document as this device has it, for safekeeping or moving elsewhere.
  // Uploaded photos are separate files and are not inside it.
  const handleExport = useCallback(() => {
    downloadJson(`recipe-picker-household-rev-${store.rev}${save === "saved" ? "" : "-unsaved"}.json`, store);
  }, [save, store]);
  const handleClearDevice = useCallback(() => clearDeviceData(client), [client]);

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
    lastPrepared,
    repeatIds,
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
              {lockedMeals.length} of {PLAN_SIZE} saved
            </span>
            <AppMenu
              recipes={meals}
              archived={archived}
              menuButton={menuButton}
              lastPrepared={lastPrepared}
              preparationCount={store.preparations.length}
              today={today}
              canRecord={canRecord}
              onCooked={setCooking}
              onView={handleView}
              onEdit={handleEdit}
              onAdd={handleAdd}
              onRestore={handleRestore}
              hasUnsavedChanges={save !== "saved"}
              onExport={handleExport}
              onClearDevice={handleClearDevice}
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
              recentRepeat={repeatIds.has(meal.id)}
              canRecord={canRecord}
              onLockChange={handleLockChange}
              onCooked={setCooking}
              onView={handleView}
            />
          ))}
        </section>

        <div className="mx-auto mt-6 max-w-2xl space-y-2 text-pretty text-center text-sm text-[#765d68] empty:hidden">
          {plan.length < planIds.length && (
            <p>
              {planIds.length - plan.length === 1 ? "A meal in this plan is" : "Some meals in this plan are"} no longer
              in your recipes. Shuffle to fill the gap.
            </p>
          )}
          {plan.length === planIds.length && plan.length < PLAN_SIZE && (
            <p>
              {plan.length === 0 && meals.length === 0
                ? "There are no recipes to suggest yet."
                : meals.length < PLAN_SIZE
                  ? "There are not enough recipes to fill four nights."
                  : `Only ${plan.length} of your recipes fit together. A plan has at most one hard meal, one meal that someone dislikes, and one meal from each cuisine other than American.`}
            </p>
          )}
          {shownRepeats.length > 0 && (
            <p>
              {new Intl.ListFormat("en-US").format(shownRepeats.map((meal) => meal.name))}{" "}
              {shownRepeats.length === 1 ? "was" : "were"} cooked in the last {cooldownDays} days. There were not
              enough other meals to fill the plan.
            </p>
          )}
          {lockConflicts.length > 0 && (
            <p>
              The meals you kept include {new Intl.ListFormat("en-US").format(lockConflicts.map((limit) => limitDescriptions[limit]))}
              . They stay until you unlock them; shuffling will not add to it.
            </p>
          )}
        </div>

        <footer className="mt-10 pb-16 text-center text-xs text-[#765d68]">Recipe Picker v{version}</footer>
      </div>

      {viewing && (
        <RecipeDetailsDialog
          recipe={viewing}
          lastCooked={describeLastCooked(lastPrepared.get(viewing.id), today)}
          canRecord={canRecord && viewing.archivedAt === undefined}
          onCooked={setCooking}
          onEdit={handleEdit}
          onClose={() => setViewingId(null)}
          onCloseAutoFocus={returnFocus}
        />
      )}

      {editingId !== null && (editingId === "new" || editing) && (
        <RecipeDialog
          key={editingId}
          recipe={editing}
          recipes={store.recipes}
          canSave={canRecord}
          onUploadPhoto={handleUploadPhoto}
          onSubmit={handleRecipeSubmit}
          onArchive={editing && editing.archivedAt === undefined ? handleArchive : undefined}
          onClose={() => setEditingId(null)}
          onCloseAutoFocus={returnFocus}
        />
      )}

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
