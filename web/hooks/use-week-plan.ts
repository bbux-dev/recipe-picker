import { useCallback, useEffect, useMemo, useReducer } from "react";
import { weekStart } from "@shared/dates.ts";
import { weekdays, type Dinner, type Store, type Weekday } from "@shared/types.ts";
import { PLAN_STORAGE_KEY } from "@/lib/device-data";
import { lastPlannedByRecipe } from "@/lib/history";
import { isWithinCooldown } from "@/lib/meal-selection";
import {
  addPlace,
  draftWeek,
  findWeek,
  planningWeek,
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
  type WeekDraft,
} from "@/lib/week-plan";

const STORAGE_TTL_MS = 60 * 60 * 1000;

type StoredDraft = WeekDraft & { cachedAt: number };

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
    // A draft naming a recipe that has since gone is dropped whole, along with its locks.
    const intact = Object.values(parsed.days).every(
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

const freshDraft = (store: Store, weekOf: string, today: string): StoredDraft => ({
  ...draftWeek(store, weekOf, today),
  cachedAt: Date.now(),
});

type PlanState = { weekOf: string; draft: StoredDraft };

/**
 * Everything random or dated is decided before dispatching, so the reducer only records it:
 * `week-shown` and `draft-replaced` carry a draft that was already worked out.
 */
type PlanAction =
  | { type: "week-shown"; weekOf: string; draft: StoredDraft | null }
  | { type: "draft-replaced"; draft: WeekDraft }
  | { type: "dinner-set"; day: Weekday; dinner: Dinner | undefined }
  | { type: "lock-set"; day: Weekday; locked: boolean }
  | { type: "locks-set"; days: Weekday[] };

function planReducer(state: PlanState, action: PlanAction): PlanState {
  const withDraft = (draft: WeekDraft): PlanState => ({ ...state, draft: { ...state.draft, ...draft } });
  switch (action.type) {
    case "week-shown":
      return { weekOf: action.weekOf, draft: action.draft ?? state.draft };
    case "draft-replaced":
      return withDraft(action.draft);
    case "dinner-set":
      return withDraft(setDraftDinner(state.draft, action.day, action.dinner));
    case "lock-set":
      return withDraft(setDraftLock(state.draft, action.day, action.locked));
    case "locks-set":
      return withDraft({ ...state.draft, lockedDays: weekdays.filter((day) => action.days.includes(day)) });
  }
}

type WeekPlanOptions = {
  store: Store;
  /** Today in the household calendar. */
  today: string;
  /** False while household changes cannot be saved, for example offline. */
  canSave: boolean;
  /** Saves a change to the household. */
  edit: (change: (store: Store) => Store) => Promise<boolean>;
};

/**
 * The week on the planning screen. A week nobody has saved is a draft kept on this device
 * (suggestions, kept days, hand-picked dinners); a saved week is the household's, and changes to
 * it are saved one day at a time.
 */
export function useWeekPlan({ store, today, canSave, edit }: WeekPlanOptions) {
  // The draft is chosen once from the history known at that moment; later changes to the
  // household update its labels but never reshuffle what is on screen.
  const [{ weekOf, draft }, dispatch] = useReducer(planReducer, null, () => {
    const firstWeek = planningWeek(today);
    return { weekOf: firstWeek, draft: readStoredDraft(store, firstWeek) ?? freshDraft(store, firstWeek, today) };
  });

  const saved = findWeek(store, weekOf);
  const isDraft = !saved;
  const days = saved ? saved.days : draft.days;
  // Suggestions are for weeks still to be eaten; a week already over is filled in by hand.
  const isPastWeek = weekOf < weekStart(today);
  const cooldownDays = store.settings.repeatCooldownDays;

  useEffect(() => {
    // Once the week is saved the household holds the plan, and the device's draft is finished with.
    if (saved) localStorage.removeItem(PLAN_STORAGE_KEY);
    else if (draft.weekOf === weekOf) localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(draft));
  }, [draft, saved, weekOf]);

  /** "Last cooked" for this screen looks back from the week being planned, not from today. */
  const lastBeforeWeek = useMemo(() => lastPlannedByRecipe(store.weeks, weekOf), [store.weeks, weekOf]);
  // A fallback pick stops being a repeat if the plan that made it one is changed.
  const repeatIds = useMemo(
    () => new Set(isDraft ? draft.repeatIds.filter((id) => isWithinCooldown(lastBeforeWeek.get(id), weekOf, cooldownDays)) : []),
    [cooldownDays, draft.repeatIds, isDraft, lastBeforeWeek, weekOf],
  );

  const showWeek = useCallback(
    (next: string) => dispatch({ type: "week-shown", weekOf: next, draft: findWeek(store, next) ? null : freshDraft(store, next, today) }),
    [store, today],
  );

  const shuffle = useCallback(() => {
    if (isDraft && !isPastWeek) dispatch({ type: "draft-replaced", draft: shuffleDraft(store, draft) });
  }, [draft, isDraft, isPastWeek, store]);

  const savePlan = useCallback(() => edit((current) => saveWeek(current, weekOf, draft.days)), [draft.days, edit, weekOf]);

  /** Set one day's dinner: straight to the household for a saved week, otherwise in the draft. */
  const setDayDinner = useCallback(
    (day: Weekday, dinner: Dinner | undefined) => {
      const place = dinner?.kind === "out" ? dinner.place : undefined;
      if (!isDraft) {
        void edit((current) => setDinner(place ? addPlace(current, place) : current, weekOf, day, dinner));
        return;
      }
      dispatch({ type: "dinner-set", day, dinner });
      // A new place is remembered straight away, whether or not this plan ends up saved.
      if (place && canSave && !store.places.includes(place)) void edit((current) => addPlace(current, place));
    },
    [canSave, edit, isDraft, store.places, weekOf],
  );

  /** Put a balanced recipe on a day. Returns false, changing nothing, when no other recipe fits. */
  const suggestFor = useCallback(
    (day: Weekday) => {
      const suggestion = suggestDinner(store, weekOf, days, day);
      if (!suggestion || sameDinner(suggestion, days[day])) return false;
      setDayDinner(day, suggestion);
      return true;
    },
    [days, setDayDinner, store, weekOf],
  );

  /** Make a day's dinner what every new week starts with on that day, or stop doing so. */
  const setUsual = useCallback(
    (day: Weekday, usual: boolean) => void edit((current) => setUsualDinner(current, day, usual ? days[day] : undefined)),
    [days, edit],
  );

  const setLock = useCallback((day: Weekday, locked: boolean) => dispatch({ type: "lock-set", day, locked }), []);
  const setLocks = useCallback((locked: Weekday[]) => dispatch({ type: "locks-set", days: locked }), []);

  return {
    weekOf,
    days,
    isDraft,
    isPastWeek,
    /** Days a shuffle leaves alone. Empty once the week is saved. */
    lockedDays: isDraft ? draft.lockedDays : [],
    canShuffle: isDraft && !isPastWeek && shuffledDays(draft).length > 0,
    /** Weeknights the suggestions could not fill. */
    unfilledDays: isDraft && !isPastWeek ? SUGGESTED_DAYS.filter((day) => !draft.days[day] && !draft.lockedDays.includes(day)) : [],
    lastBeforeWeek,
    repeatIds,
    showWeek,
    shuffle,
    savePlan,
    setDayDinner,
    suggestFor,
    setUsual,
    setLock,
    setLocks,
  };
}
