import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Store as StoreIcon } from "lucide-react";
import { addDays } from "@shared/dates.ts";
import type { Recipe, Weekday } from "@shared/types.ts";
import { DialogShell } from "@/components/shared/dialog-shell";
import { EmptyNote } from "@/components/shared/notes";
import { ChoiceChips } from "@/components/shared/toggle-chips";
import { formatCalendarDate, historyGrid, mostCooked, type GridDay, type GridWeek } from "@/lib/history";
import { useHouseholdState } from "@/lib/household-context";
import { weekdayNames } from "@/lib/week-plan";

type HistoryDialogProps = {
  open: boolean;
  onClose: () => void;
  today: string;
  /** Shows that week on the planning screen, where its days can be corrected. */
  onOpenWeek: (weekOf: string) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

type Span = 4 | 8 | 12 | "all";
type Show = "all" | "home" | "out";
type Half = "early" | "late";

const spans: { value: Span; label: string }[] = [
  { value: 4, label: "4 weeks" },
  { value: 8, label: "8 weeks" },
  { value: 12, label: "12 weeks" },
  { value: "all", label: "All" },
];
const shows: { value: Show; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "home", label: "Cooked at home" },
  { value: "out", label: "Eating out" },
];

/** A phone shows half the week at a time, so nothing scrolls sideways; wider screens show all seven days. */
const LATE_DAYS: readonly Weekday[] = ["fri", "sat", "sun"];
const REMOVED_RECIPE = "A recipe that was removed";

/**
 * What the household had for dinner over recent weeks, as a grid: one row per week, one column
 * per day. Read from saved weekly plans; days still ahead are shown faintly as planned.
 */
export function HistoryDialog({ open, onClose, today, onOpenWeek, onCloseAutoFocus }: HistoryDialogProps) {
  const { store } = useHouseholdState();
  const [span, setSpan] = useState<Span>(8);
  const [show, setShow] = useState<Show>("all");

  const grid = useMemo(() => historyGrid(store?.weeks ?? [], today, span), [span, store, today]);
  const recipes = useMemo(() => new Map(store?.recipes.map((recipe) => [recipe.id, recipe])), [store]);
  const favorites = useMemo(
    () => mostCooked(grid, new Map([...recipes].map(([id, recipe]) => [id, recipe.name]))),
    [grid, recipes],
  );
  const past = grid.flatMap((week) => week.days).filter((day) => !day.upcoming && day.dinner);
  const outCount = past.filter((day) => day.dinner?.kind === "out").length;

  return (
    <DialogShell
      open={open}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      width="xl"
      prominent
      title="Dinner history"
      description={
        past.length === 0
          ? "Dinners from your saved weekly plans appear here."
          : `${past.length - outCount} cooked at home and ${outCount} eaten out in ${grid.length === 1 ? "this week" : `these ${grid.length} weeks`}.`
      }
      closeLabel="Close dinner history"
      toolbar={
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <ChoiceChips label="How far back" heading="Go back" options={spans} value={span} onChange={setSpan} />
          <ChoiceChips label="Which dinners" heading="Show" options={shows} value={show} onChange={setShow} />
        </div>
      }
    >
      <div className="flex-1 overflow-auto p-3 sm:p-6">
        {favorites.length > 0 && show !== "out" && (
          <p className="mb-4 text-sm text-[#6c5260]">
            <span className="font-semibold text-[#573344]">Cooked most:</span>{" "}
            {favorites.map((entry) => `${entry.name} ×${entry.times}`).join(" · ")}
          </p>
        )}
        <HistoryGrid grid={grid} show={show} recipes={recipes} today={today} onOpenWeek={onOpenWeek} />
        {past.length === 0 && (
          <EmptyNote className="mt-4 py-6">
            Nothing yet. Save a week&apos;s plan and each dinner shows up here once its day arrives.
          </EmptyNote>
        )}
      </div>
    </DialogShell>
  );
}

type HistoryGridProps = {
  grid: GridWeek[];
  show: Show;
  recipes: ReadonlyMap<string, Recipe>;
  today: string;
  onOpenWeek: (weekOf: string) => void;
};

const columnHeadingClass = "px-1 pb-1 text-xs font-bold uppercase tracking-[0.1em] text-[#9b4e5b]";

function HistoryGrid({ grid, show, recipes, today, onOpenWeek }: HistoryGridProps) {
  const [half, setHalf] = useState<Half>("early");
  // On a phone, the days of the half not on screen are hidden; from `sm` up every day shows.
  const columnClass = (day: Weekday) => (LATE_DAYS.includes(day) === (half === "late") ? "" : "hidden sm:table-cell");
  const matches = (day: GridDay) => show === "all" || (show === "home") === (day.dinner?.kind === "recipe");

  return (
    <div className="flex items-stretch gap-1">
      {half === "late" && <HalfWeekButton to="early" onClick={setHalf} />}
      <table className="w-full min-w-0 table-fixed border-separate border-spacing-1 text-left sm:min-w-[46rem] sm:border-spacing-1.5">
        <caption className="sr-only">Dinners by week and day, newest week first</caption>
        <thead>
          <tr>
            <th scope="col" className={`w-12 sm:w-24 ${columnHeadingClass}`}>
              Week of
            </th>
            {grid[0]?.days.map(({ day }) => (
              <th key={day} scope="col" abbr={weekdayNames[day]} className={`${columnHeadingClass} ${columnClass(day)}`}>
                {weekdayNames[day].slice(0, 3)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((week) => {
            const label = formatCalendarDate(week.weekOf, today, "short");
            return (
              <tr key={week.weekOf}>
                <th scope="row" className="align-top font-normal">
                  <button
                    type="button"
                    aria-label={`Open the week of ${label}`}
                    title={`${label} – ${formatCalendarDate(addDays(week.weekOf, 6), today, "short")}`}
                    onClick={() => onOpenWeek(week.weekOf)}
                    className="min-h-11 w-full rounded-xl px-1 py-2 text-left text-xs font-bold text-[#8d4050] outline-none hover:bg-[#f1e3dc] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 sm:px-2 sm:text-sm"
                  >
                    {label}
                  </button>
                </th>
                {week.days.map((day) => (
                  <HistoryCell
                    key={day.day}
                    day={matches(day) ? day : { ...day, dinner: undefined }}
                    recipe={day.dinner?.kind === "recipe" ? recipes.get(day.dinner.recipeId) : undefined}
                    isToday={day.date === today}
                    className={columnClass(day.day)}
                  />
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {half === "early" && <HalfWeekButton to="late" onClick={setHalf} />}
    </div>
  );
}

/** The thin strip beside the grid on a phone that swaps Monday–Thursday for Friday–Sunday and back. */
function HalfWeekButton({ to, onClick }: { to: Half; onClick: (half: Half) => void }) {
  const Arrow = to === "late" ? ChevronRight : ChevronLeft;
  return (
    <button
      type="button"
      aria-label={to === "late" ? "Show Friday to Sunday" : "Show Monday to Thursday"}
      onClick={() => onClick(to)}
      className="block w-7 shrink-0 rounded-xl border border-[#d7bbb4] bg-white text-[#8d4050] outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 sm:hidden"
    >
      {/* Sticky, so the arrow stays in view while the weeks scroll. */}
      <Arrow aria-hidden="true" className="sticky top-[40%] mx-auto size-5" />
    </button>
  );
}

type HistoryCellProps = { day: GridDay; recipe: Recipe | undefined; isToday: boolean; className: string };

function HistoryCell({ day, recipe, isToday, className }: HistoryCellProps) {
  const { dinner, upcoming } = day;
  const tone = !dinner
    ? "border-dashed border-[#ead7d2] text-[#b89a92]"
    : dinner.kind === "out"
      ? "border-[#321827] bg-[#321827] text-[#ffe9c4]"
      : "border-[#ead7d2] bg-white text-[#321827]";

  return (
    <td
      className={`h-16 rounded-xl border px-1.5 py-1.5 align-top text-[0.75rem] leading-snug hyphens-auto break-words sm:px-2 sm:text-sm sm:hyphens-manual ${className} ${tone} ${upcoming ? "opacity-50" : ""} ${isToday ? "ring-2 ring-[#8d4050]" : ""}`}
    >
      {!dinner ? (
        <span aria-hidden="true">–</span>
      ) : dinner.kind === "recipe" ? (
        // The photo sits above the name on a phone's narrow cells and beside it on wider ones.
        <span className="flex flex-col gap-1 font-serif font-semibold sm:flex-row sm:items-start sm:gap-2">
          {recipe?.image && (
            <img
              src={recipe.image}
              alt=""
              loading="lazy"
              className="h-9 w-full shrink-0 rounded-md bg-[#eaded5] object-cover sm:size-10 sm:rounded-lg"
            />
          )}
          <span className="min-w-0">{recipe?.name ?? REMOVED_RECIPE}</span>
        </span>
      ) : (
        <span className="flex items-start gap-1.5 font-semibold">
          <StoreIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {dinner.place ?? "Ate out"}
        </span>
      )}
      {dinner && upcoming && <span className="block text-xs font-normal">planned</span>}
    </td>
  );
}
