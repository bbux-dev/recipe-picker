import { useMemo } from "react";
import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import { addDays } from "@shared/dates.ts";
import { Button } from "@/components/ui/button";
import { formatCalendarDate, pastWeeks } from "@/lib/history";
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

/** What the household had for dinner, read from the saved plans of this week and earlier ones. */
export function HistoryDialog({ open, onOpenChange, today, onOpenWeek, onCloseAutoFocus }: HistoryDialogProps) {
  const { store } = useHouseholdState();
  const weeks = useMemo(() => pastWeeks(store?.weeks ?? [], today), [store, today]);
  const recipeNames = useMemo(() => new Map(store?.recipes.map((recipe) => [recipe.id, recipe.name])), [store]);
  const count = weeks.reduce((total, week) => total + week.dinners.length, 0);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed inset-x-3 bottom-3 top-3 z-50 mx-auto flex max-w-2xl flex-col overflow-hidden rounded-[2rem] border border-white/60 bg-[#fffaf6] shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none sm:inset-x-6 sm:bottom-6 sm:top-6"
        >
          <div className="flex items-start justify-between gap-5 border-b border-[#ead7d2] px-5 py-5 sm:px-8 sm:py-6">
            <div>
              <Dialog.Title className="font-serif text-3xl font-semibold tracking-[-0.035em] text-[#321827] sm:text-4xl">
                Dinner history
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-[#765d68] sm:text-base">
                {count === 0
                  ? "Dinners from your saved weekly plans appear here."
                  : `${count} ${count === 1 ? "dinner" : "dinners"} from your saved weekly plans.`}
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

          <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
            {weeks.length === 0 && (
              <p className="rounded-2xl border border-dashed border-[#d7bbb4] px-5 py-10 text-center text-[#765d68]">
                Nothing yet. Save a week&apos;s plan and each dinner shows up here once its day arrives.
              </p>
            )}

            {weeks.map((week) => {
              const title = `Week of ${formatCalendarDate(week.weekOf, today, "short")}`;
              return (
                <section key={week.weekOf} aria-label={title}>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#9b4e5b]">
                      {title} – {formatCalendarDate(addDays(week.weekOf, 6), today, "short")}
                    </h3>
                    <Button
                      type="button"
                      variant="ghost"
                      aria-label={`Open the ${title.toLowerCase()}`}
                      onClick={() => onOpenWeek(week.weekOf)}
                      className="h-11 shrink-0 rounded-xl px-3 text-sm font-bold text-[#8d4050] hover:bg-[#f1e3dc] hover:text-[#753344]"
                    >
                      Open week
                    </Button>
                  </div>
                  <ul className="space-y-2">
                    {week.dinners.map(({ day, date, dinner }) => (
                      <li key={day} className="flex items-baseline gap-3 rounded-2xl border border-[#ead7d2] bg-white px-4 py-3 shadow-sm">
                        <p className="w-24 shrink-0 text-sm font-semibold text-[#765d68]">
                          {date === today ? "Today" : `${weekdayNames[day].slice(0, 3)} ${formatCalendarDate(date, today, "short")}`}
                        </p>
                        <p className="min-w-0 flex-1 text-pretty font-serif text-lg font-semibold leading-tight text-[#321827]">
                          {dinner.kind === "recipe"
                            ? (recipeNames.get(dinner.recipeId) ?? "A recipe that was removed")
                            : dinner.place
                              ? `Ate out · ${dinner.place}`
                              : "Ate out"}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
