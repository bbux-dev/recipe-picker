import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Store as StoreIcon, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { addDays } from "@shared/dates.ts";
import { Button } from "@/components/ui/button";
import type { Weekday } from "@shared/types.ts";
import { formatCalendarDate, historyGrid, mostCooked, type GridDay } from "@/lib/history";
import { useHouseholdState } from "@/lib/household-context";
import { weekdayNames } from "@/lib/week-plan";

type HistoryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  today: string;
  /** Shows that week on the planning screen, where its days can be corrected. */
  onOpenWeek: (weekOf: string) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

type Span = 4 | 8 | 12 | "all";
type Show = "all" | "home" | "out";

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

const chipClass =
  "h-11 rounded-xl border border-[#d7bbb4] bg-white px-3 text-sm font-semibold text-[#573344] outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 aria-pressed:border-[#8d4050] aria-pressed:bg-[#8d4050] aria-pressed:text-white";
/** A phone shows half the week at a time, so nothing scrolls sideways; wider screens show all seven days. */
const LATE_DAYS: readonly Weekday[] = ["fri", "sat", "sun"];
const sliverClass =
  "block w-7 shrink-0 rounded-xl border border-[#d7bbb4] bg-white text-[#8d4050] outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 sm:hidden";
const groupLabelClass = "mb-1.5 text-xs font-bold uppercase tracking-[0.12em] text-[#9b4e5b]";

/**
 * What the household had for dinner over recent weeks, as a grid: one row per week, one column
 * per day. Read from saved weekly plans; days still ahead are shown faintly as planned.
 */
export function HistoryDialog({ open, onOpenChange, today, onOpenWeek, onCloseAutoFocus }: HistoryDialogProps) {
  const { store } = useHouseholdState();
  const [span, setSpan] = useState<Span>(8);
  const [show, setShow] = useState<Show>("all");
  const [half, setHalf] = useState<"early" | "late">("early");
  // On a phone, the days of the half not on screen are hidden; from `sm` up every day shows.
  const columnClass = (day: Weekday) => (LATE_DAYS.includes(day) === (half === "late") ? "" : "hidden sm:table-cell");

  const grid = useMemo(() => historyGrid(store?.weeks ?? [], today, span), [span, store, today]);
  const recipeNames = useMemo(() => new Map(store?.recipes.map((recipe) => [recipe.id, recipe.name])), [store]);
  const recipeImages = useMemo(() => new Map(store?.recipes.map((recipe) => [recipe.id, recipe.image])), [store]);
  const favorites = useMemo(() => mostCooked(grid, recipeNames), [grid, recipeNames]);
  const shown = (day: GridDay) =>
    day.dinner !== undefined && (show === "all" || (show === "home") === (day.dinner.kind === "recipe"));
  const past = grid.flatMap((week) => week.days).filter((day) => !day.upcoming && day.dinner);
  const outCount = past.filter((day) => day.dinner?.kind === "out").length;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed inset-x-3 bottom-3 top-3 z-50 mx-auto flex max-w-6xl flex-col overflow-hidden rounded-[2rem] border border-white/60 bg-[#fffaf6] shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none sm:inset-x-6 sm:bottom-6 sm:top-6"
        >
          <div className="border-b border-[#ead7d2] px-5 py-5 sm:px-8 sm:py-6">
            <div className="flex items-start justify-between gap-5">
              <div>
                <Dialog.Title className="font-serif text-3xl font-semibold tracking-[-0.035em] text-[#321827] sm:text-4xl">
                  Dinner history
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-[#765d68] sm:text-base">
                  {past.length === 0
                    ? "Dinners from your saved weekly plans appear here."
                    : `${past.length - outCount} cooked at home and ${outCount} eaten out in ${grid.length === 1 ? "this week" : `these ${grid.length} weeks`}.`}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close dinner history"
                  className="size-11 shrink-0 rounded-2xl text-[#573344] hover:bg-[#f1e3dc]"
                >
                  <X aria-hidden="true" className="size-5" />
                </Button>
              </Dialog.Close>
            </div>

            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3">
              <div role="group" aria-label="How far back">
                <p className={groupLabelClass}>Go back</p>
                <div className="flex flex-wrap gap-1.5">
                  {spans.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={span === option.value}
                      onClick={() => setSpan(option.value)}
                      className={chipClass}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div role="group" aria-label="Which dinners">
                <p className={groupLabelClass}>Show</p>
                <div className="flex flex-wrap gap-1.5">
                  {shows.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={show === option.value}
                      onClick={() => setShow(option.value)}
                      className={chipClass}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-3 sm:p-6">
            {favorites.length > 0 && show !== "out" && (
              <p className="mb-4 text-sm text-[#6c5260]">
                <span className="font-semibold text-[#573344]">Cooked most:</span>{" "}
                {favorites.map((entry) => `${entry.name} ×${entry.times}`).join(" · ")}
              </p>
            )}

            <div className="flex items-stretch gap-1">
              {half === "late" && (
                <button type="button" aria-label="Show Monday to Thursday" onClick={() => setHalf("early")} className={sliverClass}>
                  <ChevronLeft aria-hidden="true" className="sticky top-[40%] mx-auto size-5" />
                </button>
              )}
            <table className="w-full min-w-0 table-fixed border-separate border-spacing-1 text-left sm:min-w-[46rem] sm:border-spacing-1.5">
              <caption className="sr-only">Dinners by week and day, newest week first</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-12 px-1 pb-1 text-xs font-bold uppercase sm:w-24 tracking-[0.1em] text-[#9b4e5b]">
                    Week of
                  </th>
                  {grid[0]?.days.map(({ day }) => (
                    <th
                      key={day}
                      scope="col"
                      abbr={weekdayNames[day]}
                      className={`px-1 pb-1 text-xs font-bold uppercase tracking-[0.1em] text-[#9b4e5b] ${columnClass(day)}`}
                    >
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
                          className="min-h-11 w-full rounded-xl px-1 py-2 text-left text-xs font-bold sm:px-2 sm:text-sm text-[#8d4050] outline-none hover:bg-[#f1e3dc] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25"
                        >
                          {label}
                        </button>
                      </th>
                      {week.days.map((day) => {
                        const dinner = shown(day) ? day.dinner : undefined;
                        const tone = !dinner
                          ? "border-dashed border-[#ead7d2] text-[#b89a92]"
                          : dinner.kind === "out"
                            ? "border-[#321827] bg-[#321827] text-[#ffe9c4]"
                            : "border-[#ead7d2] bg-white text-[#321827]";
                        return (
                          <td
                            key={day.day}
                            className={`h-16 rounded-xl border px-1.5 py-1.5 align-top text-[0.75rem] leading-snug hyphens-auto break-words sm:px-2 sm:text-sm sm:hyphens-manual ${columnClass(day.day)} ${tone} ${day.upcoming ? "opacity-50" : ""} ${day.date === today ? "ring-2 ring-[#8d4050]" : ""}`}
                          >
                            {!dinner ? (
                              <span aria-hidden="true">–</span>
                            ) : dinner.kind === "recipe" ? (
                              // The photo sits above the name on a phone's narrow cells and beside it on wider ones.
                              <span className="flex flex-col gap-1 font-serif font-semibold sm:flex-row sm:items-start sm:gap-2">
                                {recipeImages.get(dinner.recipeId) && (
                                  <img
                                    src={recipeImages.get(dinner.recipeId)}
                                    alt=""
                                    loading="lazy"
                                    className="h-9 w-full shrink-0 rounded-md bg-[#eaded5] object-cover sm:size-10 sm:rounded-lg"
                                  />
                                )}
                                <span className="min-w-0">{recipeNames.get(dinner.recipeId) ?? "A recipe that was removed"}</span>
                              </span>
                            ) : (
                              <span className="flex items-start gap-1.5 font-semibold">
                                <StoreIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                                {dinner.place ?? "Ate out"}
                              </span>
                            )}
                            {dinner && day.upcoming && <span className="block text-xs font-normal">planned</span>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
              {half === "early" && (
                <button type="button" aria-label="Show Friday to Sunday" onClick={() => setHalf("late")} className={sliverClass}>
                  <ChevronRight aria-hidden="true" className="sticky top-[40%] mx-auto size-5" />
                </button>
              )}
            </div>

            {past.length === 0 && (
              <p className="mt-4 rounded-2xl border border-dashed border-[#d7bbb4] px-5 py-6 text-center text-sm text-[#765d68]">
                Nothing yet. Save a week&apos;s plan and each dinner shows up here once its day arrives.
              </p>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
