import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw, Save, UtensilsCrossed } from "lucide-react";
import { addDays, dateOfWeekday, weekStart } from "@shared/dates.ts";
import { weekdays, type Dinner, type Recipe, type Store, type Weekday } from "@shared/types.ts";
import { AppMenu } from "@/components/app-menu";
import { DayCard, type DayDinner } from "@/components/day-card";
import { DinnerDialog } from "@/components/dinner-dialog";
import { RecipeDetailsDialog } from "@/components/recipe-details-dialog";
import { RecipeDialog } from "@/components/recipe-dialog";
import { Button } from "@/components/ui/button";
import { useHouseholdToday } from "@/hooks/use-household-today";
import { useMealPlannerTools } from "@/hooks/use-meal-planner-tools";
import { activeRecipes, describeLastCooked, formatCalendarDate, lastCookedByRecipe, lastPlannedByRecipe, pastWeeks } from "@/lib/history";
import { clearDeviceData, downloadJson, PLAN_STORAGE_KEY } from "@/lib/device-data";
import { useHouseholdClient, useHouseholdState } from "@/lib/household-context";
import { prepareImage } from "@/lib/image";
import { isWithinCooldown, limitConflicts, type PlanLimit } from "@/lib/meal-selection";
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
import {
  addPlace,
  draftWeek,
  findWeek,
  planningWeek,
  recipesOn,
  sameDinner,
  saveWeek,
  setDinner,
  setDraftDinner,
  setDraftLock,
  setUsualDinner,
  shuffledDays,
  shuffleDraft,
  suggestDinner,
  SUGGESTED_DAYS,
  weekdayNames,
  type WeekDraft,
} from "@/lib/week-plan";
import { version } from "@/package.json";

const STORAGE_TTL_MS = 60 * 60 * 1000;

type StoredDraft = WeekDraft & { cachedAt: number };

const limitDescriptions: Record<PlanLimit, string> = {
  hard: "more than one hard meal",
  disliked: "more than one meal that someone dislikes",
  cuisine: "the same cuisine twice",
};

type MealPlannerProps = {
  /** The loaded household. A week's plan stays on this device as a draft until it is saved. */
  store: Store;
};

/** The unsaved plan this device was working on, if it is recent, for this week, and still makes sense. */
function readStoredDraft(store: Store, weekOf: string): StoredDraft | null {
  try {
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    // An explicit reload asks for fresh suggestions.
    if (navigation?.type === "reload") {
      localStorage.removeItem(PLAN_STORAGE_KEY);
      return null;
    }

    const stored = localStorage.getItem(PLAN_STORAGE_KEY);
    if (!stored) return null;

    const parsed = JSON.parse(stored) as StoredDraft;
    const fresh = Boolean(parsed.cachedAt) && Date.now() - parsed.cachedAt < STORAGE_TTL_MS;
    const dinners = Object.values(parsed.days);
    // A draft naming a recipe that has since gone is dropped whole, along with its locks.
    const intact = dinners.every(
      (dinner) => dinner.kind === "out" || store.recipes.some((recipe) => recipe.id === dinner.recipeId),
    );
    if (!fresh || parsed.weekOf !== weekOf || !intact || !Array.isArray(parsed.lockedDays) || !Array.isArray(parsed.repeatIds)) {
      localStorage.removeItem(PLAN_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    localStorage.removeItem(PLAN_STORAGE_KEY);
    return null;
  }
}

export function MealPlanner({ store }: MealPlannerProps) {
  const client = useHouseholdClient();
  const { offline, save } = useHouseholdState();
  const meals = useMemo(() => activeRecipes(store), [store]);
  const today = useHouseholdToday(store.settings.timeZone);
  const cooldownDays = store.settings.repeatCooldownDays;

  const [weekOf, setWeekOf] = useState(() => planningWeek(today));
  // The draft is chosen once from the history known at that moment; later changes to the
  // household update its labels but never reshuffle what is on screen.
  const [draft, setDraft] = useState<StoredDraft>(
    () => readStoredDraft(store, weekOf) ?? { ...draftWeek(store, weekOf, today), cachedAt: Date.now() },
  );
  const saved = findWeek(store, weekOf);
  const days = saved ? saved.days : draft.days;
  const isDraft = !saved;

  const [choosing, setChoosing] = useState<Weekday | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  // Dialogs are tracked by recipe ID so they follow a rename and close if the recipe goes away.
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const archived = useMemo(() => archivedRecipes(store), [store]);
  const viewing = viewingId === null ? undefined : store.recipes.find((recipe) => recipe.id === viewingId);
  const editing = editingId === null || editingId === "new" ? undefined : store.recipes.find((recipe) => recipe.id === editingId);
  const menuButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const canSave = !offline && save !== "conflict";

  // "Last cooked" on a day's card looks back from the week being planned; elsewhere, from today.
  const lastBeforeWeek = useMemo(() => lastPlannedByRecipe(store.weeks, weekOf), [store.weeks, weekOf]);
  const lastCooked = useMemo(() => lastCookedByRecipe(store.weeks, today), [store.weeks, today]);
  const historyCount = useMemo(
    () => pastWeeks(store.weeks, today).reduce((total, week) => total + week.dinners.length, 0),
    [store.weeks, today],
  );
  const weekRecipes = useMemo(() => recipesOn(store, days), [days, store]);
  const conflicts = useMemo(() => limitConflicts(weekRecipes), [weekRecipes]);
  // A fallback pick stops being a repeat if the plan that made it one is changed.
  const repeatIds = useMemo(
    () => new Set(isDraft ? draft.repeatIds.filter((id) => isWithinCooldown(lastBeforeWeek.get(id), weekOf, cooldownDays)) : []),
    [cooldownDays, draft.repeatIds, isDraft, lastBeforeWeek, weekOf],
  );
  const shownRepeats = weekRecipes.filter((recipe) => repeatIds.has(recipe.id));
  const unfilled = isDraft && weekOf >= weekStart(today)
    ? SUGGESTED_DAYS.filter((day) => !draft.days[day] && !draft.lockedDays.includes(day))
    : [];

  useEffect(() => {
    // Once the week is saved the household holds the plan, and the device's draft is finished with.
    if (saved) localStorage.removeItem(PLAN_STORAGE_KEY);
    else if (draft.weekOf === weekOf) localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(draft));
  }, [draft, saved, weekOf]);

  const showWeek = useCallback(
    (next: string) => {
      setWeekOf(next);
      setPlanError(null);
      if (!findWeek(store, next)) setDraft({ ...draftWeek(store, next, today), cachedAt: Date.now() });
    },
    [store, today],
  );

  /** Save a household change made from the planning screen, reporting a refusal next to the plan. */
  const change = useCallback(
    async (edit: (current: Store) => Store) => {
      setPlanError(null);
      const result = await client.update(edit);
      // An unconfirmed save stays pending on this device; the save status explains and offers a retry.
      if (!result.ok && result.reason !== "unsaved") setPlanError(result.errors[0] ?? "That change could not be saved.");
    },
    [client],
  );

  // Suggestions are for weeks still to be eaten; a week already over is filled in by hand.
  const isPastWeek = weekOf < weekStart(today);
  const handleShuffle = useCallback(() => {
    if (!isPastWeek) setDraft((current) => ({ ...current, ...shuffleDraft(store, current) }));
  }, [isPastWeek, store]);

  const handleSavePlan = useCallback(() => void change((current) => saveWeek(current, weekOf, draft.days)), [change, draft.days, weekOf]);

  /** Set one day's dinner: straight to the household for a saved week, otherwise in the draft. */
  const applyDinner = useCallback(
    (day: Weekday, dinner: Dinner | undefined) => {
      const place = dinner?.kind === "out" ? dinner.place : undefined;
      if (saved) {
        void change((current) => setDinner(place ? addPlace(current, place) : current, weekOf, day, dinner));
      } else {
        setDraft((current) => ({ ...current, ...setDraftDinner(current, day, dinner) }));
        // A new place is remembered straight away, whether or not this plan ends up saved.
        if (place && canSave && !store.places.includes(place)) void change((current) => addPlace(current, place));
      }
      setChoosing(null);
    },
    [canSave, change, saved, store.places, weekOf],
  );

  const handleSuggest = useCallback(
    (day: Weekday) => {
      const suggestion = suggestDinner(store, weekOf, days, day);
      if (!suggestion || sameDinner(suggestion, days[day])) return false;
      applyDinner(day, suggestion);
      return true;
    },
    [applyDinner, days, store, weekOf],
  );

  const handleUsualChange = useCallback(
    (day: Weekday, usual: boolean) => void change((current) => setUsualDinner(current, day, usual ? days[day] : undefined)),
    [change, days],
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

  const handleLockChange = useCallback((day: Weekday, locked: boolean) => {
    setDraft((current) => ({ ...current, ...setDraftLock(current, day, locked) }));
  }, []);

  const handleSetLocks = useCallback((lockedDays: Weekday[]) => {
    setDraft((current) => ({ ...current, lockedDays: weekdays.filter((day) => lockedDays.includes(day)) }));
  }, []);

  const dinnerOn = useCallback(
    (day: Weekday): DayDinner => {
      const dinner = days[day];
      if (!dinner) return null;
      if (dinner.kind === "out") return dinner;
      const recipe = store.recipes.find((entry) => entry.id === dinner.recipeId);
      return recipe ? { kind: "recipe", recipe } : { kind: "missing" };
    },
    [days, store.recipes],
  );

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
        locked: isDraft && draft.lockedDays.includes(day),
      };
    }),
    onShuffle: handleShuffle,
    onSetLocks: handleSetLocks,
  });

  const currentWeek = planningWeek(today);
  const weekLabel = `${formatCalendarDate(weekOf, today, "short")} – ${formatCalendarDate(addDays(weekOf, 6), today, "short")}`;
  const weekName = weekOf === weekStart(today) ? "This week" : weekOf === addDays(weekStart(today), 7) ? "Next week" : "Week of";
  const canShuffle = isDraft && !isPastWeek && shuffledDays(draft).length > 0;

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
            recipes={meals}
            archived={archived}
            menuButton={menuButton}
            lastCooked={lastCooked}
            historyCount={historyCount}
            placeCount={store.places.length}
            today={today}
            canSave={canSave}
            onOpenWeek={showWeek}
            onView={handleView}
            onEdit={handleEdit}
            onAdd={handleAdd}
            onRestore={handleRestore}
            hasUnsavedChanges={save !== "saved"}
            onExport={handleExport}
            onClearDevice={handleClearDevice}
          />
        </header>

        <section className="mb-8 grid items-end gap-6 lg:grid-cols-[1fr_auto]">
          <div className="max-w-3xl">
            <div className="mb-3 flex flex-wrap items-center gap-1.5 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Previous week"
                onClick={() => showWeek(addDays(weekOf, -7))}
                className="size-11 rounded-2xl border-[#d7bbb4] bg-white/55 text-[#573344] hover:bg-white/80"
              >
                <ChevronLeft aria-hidden="true" className="size-5" />
              </Button>
              <p aria-live="polite" className="flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-[0.08em] text-[#9b4e5b] sm:text-sm sm:tracking-[0.14em]">
                <CalendarDays aria-hidden="true" className="hidden size-4 sm:block" />
                {weekName} · {weekLabel}
              </p>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Next week"
                onClick={() => showWeek(addDays(weekOf, 7))}
                className="size-11 rounded-2xl border-[#d7bbb4] bg-white/55 text-[#573344] hover:bg-white/80"
              >
                <ChevronRight aria-hidden="true" className="size-5" />
              </Button>
              {weekOf !== currentWeek && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => showWeek(currentWeek)}
                  className="h-11 rounded-2xl px-3 text-sm font-bold text-[#8d4050] hover:bg-white/60 hover:text-[#753344]"
                >
                  Back to the week we&apos;re planning
                </Button>
              )}
            </div>
            <h1 className="text-balance font-serif text-[clamp(2.8rem,7vw,5.8rem)] font-semibold leading-[0.9] tracking-[-0.055em]">
              Dinner, decided.
            </h1>
            <p role="status" className="mt-5 max-w-xl text-base leading-7 text-[#6c5260] sm:text-lg">
              {isDraft
                ? weekOf < weekStart(today)
                  ? "No plan was saved for this week. Fill in what you had, then save it."
                  : "Not saved yet. Keep the meals you want, shuffle the rest, then save the plan for the household."
                : save === "saved"
                  ? "This plan is saved for the household. Change any day and it saves straight away."
                  : save === "saving"
                    ? "Saving this plan for the household…"
                    : "This plan is on this device but has not reached the household yet."}
            </p>
          </div>

          {isDraft && (
            <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
              <Button
                type="button"
                size="lg"
                disabled={!canSave}
                onClick={handleSavePlan}
                className="h-14 w-full rounded-2xl bg-[#8d4050] px-6 text-base font-bold text-white shadow-[0_14px_30px_-14px_rgba(83,32,51,0.8)] hover:bg-[#753344] lg:w-auto"
              >
                <Save aria-hidden="true" className="size-5" />
                Save this week&apos;s plan
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled={!canShuffle}
                onClick={handleShuffle}
                className="h-14 w-full rounded-2xl border-[#d7bbb4] bg-white/70 px-6 text-base font-bold text-[#8d4050] hover:bg-white hover:text-[#753344] lg:w-auto"
              >
                <RefreshCw aria-hidden="true" className="size-5" />
                Shuffle unlocked meals
              </Button>
            </div>
          )}
        </section>

        {planError && (
          <p role="alert" className="mb-5 rounded-xl bg-[#fbe9e7] px-4 py-3 text-sm font-medium text-[#8a2333]">
            {planError}
          </p>
        )}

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
                lock={isDraft ? { locked: draft.lockedDays.includes(day), onChange: (locked) => handleLockChange(day, locked) } : undefined}
                lastCooked={recipeId ? describeLastCooked(lastBeforeWeek.get(recipeId), today) : undefined}
                recentRepeat={recipeId !== undefined && repeatIds.has(recipeId)}
                usual={days[day] !== undefined && sameDinner(days[day], store.settings.usualDinners[day])}
                canSave={canSave}
                onUsualChange={(usual) => handleUsualChange(day, usual)}
                onChange={() => setChoosing(day)}
                onView={handleView}
              />
            );
          })}
        </section>

        <div className="mx-auto mt-6 max-w-2xl space-y-2 text-pretty text-center text-sm text-[#765d68] empty:hidden">
          {unfilled.length > 0 && (
            <p>
              {meals.length === 0
                ? "There are no recipes to suggest yet."
                : "There were not enough recipes that fit together to fill every night. A week has at most one hard meal, one meal that someone dislikes, and one meal from each cuisine other than American."}
            </p>
          )}
          {shownRepeats.length > 0 && (
            <p>
              {new Intl.ListFormat("en-US").format(shownRepeats.map((meal) => meal.name))}{" "}
              {shownRepeats.length === 1 ? "was" : "were"} cooked in the {cooldownDays} days before this week. There were
              not enough other meals to fill the plan.
            </p>
          )}
          {conflicts.length > 0 && (
            <p>
              This week includes {new Intl.ListFormat("en-US").format(conflicts.map((limit) => limitDescriptions[limit]))}.
              {isDraft ? " Shuffling will not add to it." : ""}
            </p>
          )}
        </div>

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
          onChoose={(dinner) => applyDinner(choosing, dinner)}
          onSuggest={() => handleSuggest(choosing)}
          onClose={() => setChoosing(null)}
        />
      )}

      {viewing && (
        <RecipeDetailsDialog
          recipe={viewing}
          lastCooked={describeLastCooked(lastCooked.get(viewing.id), today)}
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
          canSave={canSave}
          onUploadPhoto={handleUploadPhoto}
          onSubmit={handleRecipeSubmit}
          onArchive={editing && editing.archivedAt === undefined ? handleArchive : undefined}
          onClose={() => setEditingId(null)}
          onCloseAutoFocus={returnFocus}
        />
      )}
    </main>
  );
}
