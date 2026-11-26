import { CalendarCheck, Lock, LockOpen, Pencil, Plus, Repeat, Store as StoreIcon, Users, UtensilsCrossed } from "lucide-react";
import type { Recipe } from "@shared/types.ts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

/** A day's dinner as the card shows it. A recipe that no longer exists shows as `missing`. */
export type DayDinner =
  | { kind: "recipe"; recipe: Recipe }
  | { kind: "out"; place?: string }
  | { kind: "missing" }
  | null;

type DayCardProps = {
  /** Weekday name, such as "Monday". */
  dayName: string;
  /** Short date, such as "Nov 30". */
  dateLabel: string;
  isToday?: boolean;
  dinner: DayDinner;
  /** Shown while the week is still a draft: whether a shuffle leaves this day alone. */
  lock?: { locked: boolean; onChange: (locked: boolean) => void };
  /** When the recipe was last cooked before this week, such as "Cooked 9 days ago". */
  lastCooked?: string;
  /** True when this was suggested despite being cooked recently, because nothing else fit. */
  recentRepeat?: boolean;
  /** Whether this dinner is what every new week starts with on this day. */
  usual: boolean;
  /** False while household changes cannot be saved, for example offline. */
  canSave: boolean;
  onUsualChange: (usual: boolean) => void;
  /** Opens the choices for this day. */
  onChange: () => void;
  onView: (recipe: Recipe) => void;
};

const difficultyLabels = {
  easy: "Easy night",
  medium: "A little cooking",
  hard: "Weekend energy",
} as const;

const actionClass =
  "h-11 flex-1 rounded-2xl border-[#d7bbb4] bg-white px-3 text-sm font-bold text-[#8d4050] hover:bg-[#f7eee8] hover:text-[#753344]";

export function DayCard({
  dayName,
  dateLabel,
  isToday = false,
  dinner,
  lock,
  lastCooked,
  recentRepeat = false,
  usual,
  canSave,
  onUsualChange,
  onChange,
  onView,
}: DayCardProps) {
  const dayLabel = (
    <>
      {dayName} <span className="font-semibold opacity-75">· {isToday ? "Today" : dateLabel}</span>
    </>
  );

  if (dinner === null || dinner.kind === "missing") {
    return (
      <article
        aria-label={dayName}
        className="flex min-h-40 flex-col justify-between gap-4 rounded-[1.75rem] border-2 border-dashed border-[#d7bbb4] bg-white/40 p-5"
      >
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#633447]">{dayLabel}</p>
          <p className="mt-2 text-sm text-[#765d68]">
            {dinner === null ? "Nothing planned." : "The recipe planned here is no longer in your recipes."}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          aria-label={`Choose dinner for ${dayName}`}
          onClick={onChange}
          className={`${actionClass} w-full flex-none`}
        >
          <Plus aria-hidden="true" className="size-4" />
          Choose dinner
        </Button>
      </article>
    );
  }

  const title = dinner.kind === "recipe" ? dinner.recipe.name : (dinner.place ?? "Eat out");
  const lockId = `lock-${dayName}`;

  return (
    <article
      aria-label={dayName}
      className="group flex flex-col overflow-hidden rounded-[1.75rem] border border-white/60 bg-white shadow-[0_22px_70px_-35px_rgba(50,23,35,0.55)]"
    >
      <div className={`relative overflow-hidden bg-[#eaded5] ${dinner.kind === "out" ? "h-28" : "aspect-[16/9] sm:aspect-[4/3]"}`}>
        {dinner.kind === "recipe" && dinner.recipe.image ? (
          <img src={dinner.recipe.image} alt="" className="h-full w-full object-cover" />
        ) : (
          <span
            className={`grid h-full w-full place-items-center ${dinner.kind === "out" ? "bg-[#321827] text-[#ffd88d]" : "text-[#b89a92]"}`}
          >
            {dinner.kind === "out" ? (
              <StoreIcon aria-hidden="true" className="size-10" />
            ) : (
              <UtensilsCrossed aria-hidden="true" className="size-14" />
            )}
          </span>
        )}
        {dinner.kind === "recipe" && <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/65 to-transparent" />}
        <span className="absolute left-4 top-4 rounded-full bg-[#fff8ee]/92 px-3 py-1 text-xs font-bold uppercase tracking-[0.12em] text-[#633447] backdrop-blur">
          {dayLabel}
        </span>
        {dinner.kind === "recipe" && (
          <span className="absolute bottom-4 left-4 rounded-full bg-black/35 px-3 py-1 text-sm font-medium text-white backdrop-blur-md">
            {difficultyLabels[dinner.recipe.difficulty]}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-5 p-5">
        <div>
          <p className="mb-1 text-sm font-semibold text-[#a2545f]">{dinner.kind === "recipe" ? dinner.recipe.cuisine : "Eating out"}</p>
          <h2 className="text-balance font-serif text-[1.5rem] font-semibold leading-[1.1] tracking-[-0.025em] text-[#321827]">
            {dinner.kind === "recipe" ? (
              <button
                type="button"
                onClick={() => onView(dinner.recipe)}
                className="rounded text-left underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25"
              >
                {title}
              </button>
            ) : (
              title
            )}
          </h2>
          {dinner.kind === "out" && !dinner.place && (
            <p className="mt-2 text-sm text-[#765d68]">No place chosen yet.</p>
          )}
          {dinner.kind === "recipe" && dinner.recipe.dislikedBy.length > 0 && (
            <p className="mt-3 flex items-center gap-1.5 text-sm text-[#765d68]">
              <Users aria-hidden="true" className="size-4" />
              Not a favorite for {dinner.recipe.dislikedBy.join(", ")}
            </p>
          )}
          {dinner.kind === "recipe" && lastCooked && (
            <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-[#765d68]">
              <CalendarCheck aria-hidden="true" className="size-4" />
              {lastCooked}
              {recentRepeat && (
                <span className="rounded-full bg-[#fbe9d2] px-2 py-0.5 text-xs font-bold text-[#8a4b12]">Recent repeat</span>
              )}
            </p>
          )}
        </div>

        <div className="space-y-2">
          {lock && dinner.kind === "recipe" && (
            <label
              htmlFor={lockId}
              className="flex cursor-pointer items-center justify-between rounded-2xl bg-[#f7eee8] px-4 py-3 text-sm font-semibold text-[#573344] transition hover:bg-[#f1e3dc]"
            >
              <span className="flex items-center gap-2">
                {lock.locked ? <Lock aria-hidden="true" className="size-4" /> : <LockOpen aria-hidden="true" className="size-4" />}
                {lock.locked ? "Keeping this one" : "Keep this one"}
              </span>
              <Checkbox
                id={lockId}
                checked={lock.locked}
                onCheckedChange={(checked) => lock.onChange(checked === true)}
                aria-label={`Keep ${dayName}'s dinner when shuffling`}
                className="size-5 border-[#b67b83] data-[state=checked]:border-[#8d4050] data-[state=checked]:bg-[#8d4050]"
              />
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" aria-label={`Change dinner for ${dayName}`} onClick={onChange} className={actionClass}>
              <Pencil aria-hidden="true" className="size-4" />
              Change
            </Button>
            <Button
              type="button"
              variant="outline"
              aria-pressed={usual}
              disabled={!canSave}
              aria-label={`Every ${dayName}`}
              title={usual ? `New weeks start with this on ${dayName}` : `Start every new week with this on ${dayName}`}
              onClick={() => onUsualChange(!usual)}
              className={`${actionClass} ${usual ? "border-[#8d4050] bg-[#8d4050] text-white hover:bg-[#753344] hover:text-white" : ""}`}
            >
              <Repeat aria-hidden="true" className="size-4" />
              Every {dayName.slice(0, 3)}
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
