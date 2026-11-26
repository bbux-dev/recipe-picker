import { CalendarCheck, Lock, LockOpen, Pencil, Plus, Repeat, Store as StoreIcon, Users, UtensilsCrossed } from "lucide-react";
import type { ReactNode } from "react";
import type { Recipe } from "@shared/types.ts";
import { AppButton } from "@/components/shared/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import { difficultyLabels } from "@/lib/recipes";

/** A day's dinner as the card shows it. A recipe that no longer exists shows as `missing`. */
export type DayDinner =
  | { kind: "recipe"; recipe: Recipe }
  | { kind: "out"; place?: string }
  | { kind: "missing" }
  | null;

type PlannedDinner = Exclude<DayDinner, null | { kind: "missing" }>;
type DayLock = { locked: boolean; onChange: (locked: boolean) => void };

type DayCardProps = {
  /** Weekday name, such as "Monday". */
  dayName: string;
  /** Short date, such as "Nov 30". */
  dateLabel: string;
  isToday?: boolean;
  dinner: DayDinner;
  /** Shown while the week is still a draft: whether a shuffle leaves this day alone. */
  lock?: DayLock;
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

const actionClass = "h-11 rounded-2xl px-3 text-sm";

/**
 * One day of the week's plan. Below the `sm` width a day is one compact row (thumbnail, text,
 * small controls) so the whole week reads like a list; from `sm` up it is a photo card.
 */
export function DayCard({ dayName, dateLabel, isToday = false, dinner, lock, lastCooked, recentRepeat = false, usual, canSave, onUsualChange, onChange, onView }: DayCardProps) {
  const dayLabel = (
    <>
      {dayName} <span className="font-semibold opacity-75">· {isToday ? "Today" : dateLabel}</span>
    </>
  );

  if (dinner === null || dinner.kind === "missing") {
    return <EmptyDay dayName={dayName} dayLabel={dayLabel} missing={dinner !== null} onChange={onChange} />;
  }

  const recipe = dinner.kind === "recipe" ? dinner.recipe : undefined;
  const detailClass = "mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#765d68] sm:mt-3 sm:text-sm";

  return (
    <article
      aria-label={dayName}
      className="group relative flex overflow-hidden rounded-2xl border border-white/60 bg-white shadow-[0_22px_70px_-35px_rgba(50,23,35,0.55)] sm:flex-col sm:rounded-[1.75rem]"
    >
      <DayPhoto dinner={dinner} />

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5 p-3 sm:gap-5 sm:p-5">
        <div>
          {/* Plain text in the row on a phone; a pill over the photo on wider screens. */}
          <p className="mb-0.5 text-[0.7rem] font-bold uppercase tracking-[0.12em] text-[#633447] sm:absolute sm:left-4 sm:top-4 sm:mb-0 sm:rounded-full sm:bg-[#fff8ee]/92 sm:px-3 sm:py-1 sm:text-xs sm:backdrop-blur">
            {dayLabel}
          </p>
          <p className={`mb-0.5 text-xs font-semibold text-[#a2545f] sm:mb-1 sm:block sm:text-sm ${recipe ? "hidden" : ""}`}>
            {recipe ? recipe.cuisine : "Eating out"}
          </p>
          <h2 className="text-balance font-serif text-lg font-semibold leading-[1.15] tracking-[-0.02em] text-[#321827] sm:text-[1.5rem] sm:leading-[1.1] sm:tracking-[-0.025em]">
            {recipe ? (
              <button
                type="button"
                onClick={() => onView(recipe)}
                className="rounded text-left underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25"
              >
                {recipe.name}
              </button>
            ) : (
              ((dinner.kind === "out" && dinner.place) || "Eat out")
            )}
          </h2>
          {dinner.kind === "out" && !dinner.place && <p className={detailClass}>No place chosen yet.</p>}
          {recipe && recipe.dislikedBy.length > 0 && (
            <p className={detailClass}>
              <Users aria-hidden="true" className="size-3.5 shrink-0 sm:size-4" />
              Not a favorite for {recipe.dislikedBy.join(", ")}
            </p>
          )}
          {recipe && lastCooked && (
            <p className={detailClass}>
              <CalendarCheck aria-hidden="true" className="size-3.5 sm:size-4" />
              {lastCooked}
              {recentRepeat && (
                <span className="rounded-full bg-[#fbe9d2] px-2 py-0.5 text-xs font-bold text-[#8a4b12]">Recent repeat</span>
              )}
            </p>
          )}
        </div>

        <DayActions
          dayName={dayName}
          lock={recipe ? lock : undefined}
          usual={usual}
          canSave={canSave}
          onUsualChange={onUsualChange}
          onChange={onChange}
        />
      </div>
    </article>
  );
}

type EmptyDayProps = { dayName: string; dayLabel: ReactNode; missing: boolean; onChange: () => void };

function EmptyDay({ dayName, dayLabel, missing, onChange }: EmptyDayProps) {
  return (
    <article
      aria-label={dayName}
      className="flex items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-[#d7bbb4] bg-white/40 p-3 pl-4 sm:min-h-40 sm:flex-col sm:items-stretch sm:gap-4 sm:rounded-[1.75rem] sm:p-5"
    >
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#633447]">{dayLabel}</p>
        <p className="mt-1 text-sm text-[#765d68] sm:mt-2">
          {missing ? "The recipe planned here is no longer in your recipes." : "Nothing planned."}
        </p>
      </div>
      <AppButton tone="outline" aria-label={`Choose dinner for ${dayName}`} onClick={onChange} className={`${actionClass} sm:w-full`}>
        <Plus aria-hidden="true" className="size-4" />
        Choose<span className="hidden sm:inline"> dinner</span>
      </AppButton>
    </article>
  );
}

/** A thumbnail beside the row on a phone; a banner across the top of the card on wider screens. */
function DayPhoto({ dinner }: { dinner: PlannedDinner }) {
  const image = dinner.kind === "recipe" ? dinner.recipe.image : undefined;
  const Placeholder = dinner.kind === "out" ? StoreIcon : UtensilsCrossed;

  return (
    <div
      className={`relative w-20 shrink-0 self-stretch overflow-hidden bg-[#eaded5] sm:w-auto ${dinner.kind === "out" ? "sm:h-28" : "sm:aspect-[4/3]"}`}
    >
      {image ? (
        <img src={image} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <span
          className={`absolute inset-0 grid place-items-center ${dinner.kind === "out" ? "bg-[#321827] text-[#ffd88d]" : "text-[#b89a92]"}`}
        >
          <Placeholder aria-hidden="true" className={dinner.kind === "out" ? "size-8 sm:size-10" : "size-8 sm:size-14"} />
        </span>
      )}
      {dinner.kind === "recipe" && (
        <>
          <div className="absolute inset-x-0 bottom-0 hidden h-28 bg-gradient-to-t from-black/65 to-transparent sm:block" />
          <span className="absolute bottom-4 left-4 hidden rounded-full bg-black/35 px-3 py-1 text-sm font-medium text-white backdrop-blur-md sm:block">
            {difficultyLabels[dinner.recipe.difficulty]}
          </span>
        </>
      )}
    </div>
  );
}

type DayActionsProps = Pick<DayCardProps, "dayName" | "lock" | "usual" | "canSave" | "onUsualChange" | "onChange">;

function DayActions({ dayName, lock, usual, canSave, onUsualChange, onChange }: DayActionsProps) {
  const lockId = `lock-${dayName}`;
  const LockIcon = lock?.locked ? Lock : LockOpen;

  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:block sm:space-y-2">
      {lock && (
        <label
          htmlFor={lockId}
          className="flex h-11 cursor-pointer items-center justify-between gap-2 rounded-2xl bg-[#f7eee8] px-2.5 text-sm font-semibold text-[#573344] transition hover:bg-[#f1e3dc] sm:h-auto sm:px-4 sm:py-3"
        >
          <span className="flex items-center gap-2">
            <LockIcon aria-hidden="true" className="size-4" />
            <span className="hidden sm:inline">{lock.locked ? "Keeping this one" : "Keep this one"}</span>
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
      <div className="flex gap-1.5 sm:flex-wrap sm:gap-2">
        <AppButton tone="outline" aria-label={`Change dinner for ${dayName}`} onClick={onChange} className={`${actionClass} sm:flex-1`}>
          <Pencil aria-hidden="true" className="size-4" />
          <span className="hidden sm:inline">Change</span>
        </AppButton>
        <AppButton
          tone={usual ? "primary" : "outline"}
          aria-pressed={usual}
          disabled={!canSave}
          aria-label={`Every ${dayName}`}
          title={usual ? `New weeks start with this on ${dayName}` : `Start every new week with this on ${dayName}`}
          onClick={() => onUsualChange(!usual)}
          className={`${actionClass} px-2.5 sm:flex-1 sm:px-3`}
        >
          <Repeat aria-hidden="true" className="size-4" />
          Every {dayName.slice(0, 3)}
        </AppButton>
      </div>
    </div>
  );
}
