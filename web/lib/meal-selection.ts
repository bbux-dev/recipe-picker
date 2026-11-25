import { daysBetween } from "@shared/dates.ts";
import type { Recipe } from "@shared/types.ts";

export const PLAN_SIZE = 4;

/** The whole-plan balance rules. Each names the thing a plan may hold only one of. */
export type PlanLimit = "hard" | "disliked" | "cuisine";

export type PlanOptions = {
  /** Today as a `YYYY-MM-DD` date in the household calendar. */
  today: string;
  /** A recipe cooked fewer than this many days ago is only suggested when nothing else fits. */
  cooldownDays: number;
  /** Latest `preparedOn` per recipe ID. */
  lastPrepared?: ReadonlyMap<string, string>;
  /** The plan being shuffled, in slot order. Its locked meals stay; the rest are replaced. */
  current?: readonly Recipe[];
  lockedIds?: ReadonlySet<string>;
  count?: number;
  random?: () => number;
};

export type PlanSelection = {
  /** Suggestions in slot order; fewer than requested when no valid plan of that size exists. */
  meals: Recipe[];
  /** Newly picked meals that are inside the cooldown, chosen because nothing else fit. */
  recentRepeatIds: string[];
  /** Why the plan is short: too few recipes at all, or too few that fit the limits together. */
  shortage: "catalog" | "limits" | null;
};

export function shuffle<T>(items: readonly T[], random: () => number = Math.random) {
  const result = [...items];

  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }

  return result;
}

const isHard = (recipe: Recipe) => recipe.difficulty === "hard";
const isDisliked = (recipe: Recipe) => recipe.dislikedBy.length > 0;
/** The cuisine a plan may hold only once; American meals may repeat. */
const limitedCuisine = (recipe: Recipe) => (recipe.cuisine === "American" ? "" : recipe.cuisine);

export function isWithinCooldown(lastPreparedOn: string | undefined, today: string, cooldownDays: number) {
  return lastPreparedOn !== undefined && daysBetween(lastPreparedOn, today) < cooldownDays;
}

/** The limits these meals break when shown together, for explaining locks a catalog edit made incompatible. */
export function limitConflicts(meals: readonly Recipe[]): PlanLimit[] {
  const cuisines = meals.map(limitedCuisine).filter(Boolean);
  const conflicts: PlanLimit[] = [];
  if (meals.filter(isHard).length > 1) conflicts.push("hard");
  if (meals.filter(isDisliked).length > 1) conflicts.push("disliked");
  if (new Set(cuisines).size < cuisines.length) conflicts.push("cuisine");
  return conflicts;
}

type Candidate = {
  recipe: Recipe;
  /** Preference tier as a number; any pick from a worse tier outweighs every pick from better ones. */
  cost: number;
  /** Candidates sharing a signature are interchangeable for the limits and for cost. */
  signature: string;
};

/**
 * The largest set of candidates (up to `need`) that fits the limits alongside `kept`. Among sets of
 * that size, the one with the lowest total cost, then the one earliest in candidate order.
 * `candidates` must be sorted by ascending cost.
 */
function bestCombination(candidates: readonly Candidate[], need: number, kept: readonly Recipe[]) {
  let hard = kept.filter(isHard).length;
  let disliked = kept.filter(isDisliked).length;
  const cuisines = new Set(kept.map(limitedCuisine).filter(Boolean));

  const chosen: Candidate[] = [];
  let best: Candidate[] = [];
  let bestCost = 0;

  function visit(start: number, cost: number) {
    if (chosen.length > best.length || (chosen.length === best.length && cost < bestCost)) {
      best = [...chosen];
      bestCost = cost;
    }
    if (chosen.length === need) return;

    // Trying a second candidate with the same signature in the same position cannot do better
    // than the first, which keeps the search small however large the catalog grows.
    const tried = new Set<string>();

    for (let index = start; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      const reachable = Math.min(need, chosen.length + candidates.length - index);
      if (reachable < best.length) return;
      // Costs only rise from here on, so stop once this branch can no longer beat the best found.
      if (reachable === best.length && cost + (reachable - chosen.length) * candidate.cost >= bestCost) return;

      if (tried.has(candidate.signature)) continue;
      tried.add(candidate.signature);

      const { recipe } = candidate;
      const cuisine = limitedCuisine(recipe);
      if (isHard(recipe) && hard >= 1) continue;
      if (isDisliked(recipe) && disliked >= 1) continue;
      if (cuisine && cuisines.has(cuisine)) continue;

      chosen.push(candidate);
      if (isHard(recipe)) hard += 1;
      if (isDisliked(recipe)) disliked += 1;
      if (cuisine) cuisines.add(cuisine);

      visit(index + 1, cost + candidate.cost);

      chosen.pop();
      if (isHard(recipe)) hard -= 1;
      if (isDisliked(recipe)) disliked -= 1;
      if (cuisine) cuisines.delete(cuisine);
    }
  }

  visit(0, 0);
  return best.map((candidate) => candidate.recipe);
}

/**
 * Choose a plan from the active catalog. Locked meals in `current` keep their slots and count toward
 * the limits. The other slots are filled, in order of preference, from:
 *
 * 1. recipes not shown now and outside the cooldown (shuffled),
 * 2. recipes not shown now but cooked within the cooldown (longest ago first),
 * 3. the unlocked meals already shown, again outside the cooldown first.
 *
 * A later group is used only when no valid plan can be filled without it. The limits themselves are
 * never broken by a new pick: when they cannot be met, the plan comes back short.
 */
export function selectPlan(
  catalog: readonly Recipe[],
  {
    today,
    cooldownDays,
    lastPrepared = new Map(),
    current = [],
    lockedIds = new Set(),
    count = PLAN_SIZE,
    random = Math.random,
  }: PlanOptions,
): PlanSelection {
  const locked = current.filter((meal) => lockedIds.has(meal.id));
  const need = Math.max(0, count - locked.length);
  if (need === 0) return { meals: [...locked], recentRepeatIds: [], shortage: null };

  const lockedMealIds = new Set(locked.map((meal) => meal.id));
  const shownIds = new Set(current.map((meal) => meal.id));
  const available = catalog.filter((meal) => !lockedMealIds.has(meal.id));
  const recent = (meal: Recipe) => isWithinCooldown(lastPrepared.get(meal.id), today, cooldownDays);

  // Each tier costs more than a full plan drawn from the tier before it.
  const step = need + 1;
  const tier = (pool: readonly Recipe[], freshCost: number, recentCost: number): Candidate[] => {
    const fresh = shuffle(pool.filter((meal) => !recent(meal)), random);
    // Shuffle before the stable sort so recipes last cooked on the same day come out in random order.
    const cooling = shuffle(pool.filter(recent), random).sort((a, b) => {
      const [first, second] = [lastPrepared.get(a.id) ?? "", lastPrepared.get(b.id) ?? ""];
      return first < second ? -1 : first > second ? 1 : 0;
    });
    const candidate = (recipe: Recipe, cost: number): Candidate => ({
      recipe,
      cost,
      signature: [limitedCuisine(recipe), isHard(recipe), isDisliked(recipe), cost].join("|"),
    });
    return [...fresh.map((meal) => candidate(meal, freshCost)), ...cooling.map((meal) => candidate(meal, recentCost))];
  };

  const alternatives = tier(available.filter((meal) => !shownIds.has(meal.id)), 0, 1);
  const shown = tier(available.filter((meal) => shownIds.has(meal.id)), step, step * step);
  const candidates = [...alternatives, ...shown].sort((a, b) => a.cost - b.cost);

  const picks = bestCombination(candidates, need, locked);

  // Locked meals stay where they are; picks fill the open slots from the left.
  const meals: Recipe[] = [];
  let nextPick = 0;
  for (let slot = 0; slot < Math.max(count, current.length); slot += 1) {
    const shownHere = current[slot];
    if (shownHere && lockedIds.has(shownHere.id)) meals.push(shownHere);
    else if (slot < count && nextPick < picks.length) meals.push(picks[nextPick++]);
  }
  // A lock sitting to the right of an empty slot would otherwise leave picks unplaced.
  meals.push(...picks.slice(nextPick));

  return {
    meals,
    recentRepeatIds: picks.filter(recent).map((meal) => meal.id),
    shortage: picks.length === need ? null : available.length < need ? "catalog" : "limits",
  };
}
