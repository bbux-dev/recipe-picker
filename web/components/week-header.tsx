import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw, Save } from "lucide-react";
import { addDays, weekStart } from "@shared/dates.ts";
import { AppButton } from "@/components/shared/app-button";
import { formatCalendarDate } from "@/lib/history";
import { planningWeek } from "@/lib/week-plan";

type WeekHeaderProps = {
  /** The Monday of the week on screen. */
  weekOf: string;
  today: string;
  /** Where the plan stands: a draft on this device, on its way to the household, or saved there. */
  status: "draft" | "past-draft" | "saving" | "unsaved" | "saved";
  canSave: boolean;
  canShuffle: boolean;
  onShowWeek: (weekOf: string) => void;
  onSave: () => void;
  onShuffle: () => void;
};

const statusText: Record<WeekHeaderProps["status"], string> = {
  draft: "Not saved yet. Keep the meals you want, shuffle the rest, then save the plan for the household.",
  "past-draft": "No plan was saved for this week. Fill in what you had, then save it.",
  saving: "Saving this plan for the household…",
  unsaved: "This plan is on this device but has not reached the household yet.",
  saved: "This plan is saved for the household. Change any day and it saves straight away.",
};

const navButtonClass = "rounded-2xl bg-white/55 text-[#573344] hover:bg-white/80 hover:text-[#573344]";

/** Which week is on screen, how to move between weeks, and the actions for a week not yet saved. */
export function WeekHeader({ weekOf, today, status, canSave, canShuffle, onShowWeek, onSave, onShuffle }: WeekHeaderProps) {
  const thisWeek = weekStart(today);
  const planning = planningWeek(today);
  const name = weekOf === thisWeek ? "This week" : weekOf === addDays(thisWeek, 7) ? "Next week" : "Week of";
  const range = `${formatCalendarDate(weekOf, today, "short")} – ${formatCalendarDate(addDays(weekOf, 6), today, "short")}`;
  const isDraft = status === "draft" || status === "past-draft";

  return (
    <section className="mb-8 grid items-end gap-6 lg:grid-cols-[1fr_auto]">
      <div className="max-w-3xl">
        <div className="mb-3 flex flex-wrap items-center gap-1.5 sm:gap-2">
          <AppButton tone="outline" size="icon" aria-label="Previous week" onClick={() => onShowWeek(addDays(weekOf, -7))} className={navButtonClass}>
            <ChevronLeft aria-hidden="true" className="size-5" />
          </AppButton>
          <p
            aria-live="polite"
            className="flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-[0.08em] text-[#9b4e5b] sm:text-sm sm:tracking-[0.14em]"
          >
            <CalendarDays aria-hidden="true" className="hidden size-4 sm:block" />
            {name} · {range}
          </p>
          <AppButton tone="outline" size="icon" aria-label="Next week" onClick={() => onShowWeek(addDays(weekOf, 7))} className={navButtonClass}>
            <ChevronRight aria-hidden="true" className="size-5" />
          </AppButton>
          {weekOf !== planning && (
            <AppButton tone="accent" size="md" onClick={() => onShowWeek(planning)} className="rounded-2xl px-3 hover:bg-white/60">
              Back to the week we&apos;re planning
            </AppButton>
          )}
        </div>
        <h1 className="text-balance font-serif text-[clamp(2.8rem,7vw,5.8rem)] font-semibold leading-[0.9] tracking-[-0.055em]">
          Dinner, decided.
        </h1>
        <p role="status" className="mt-5 max-w-xl text-base leading-7 text-[#6c5260] sm:text-lg">
          {statusText[status]}
        </p>
      </div>

      {isDraft && (
        <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
          <AppButton
            disabled={!canSave}
            onClick={onSave}
            className="h-14 w-full px-6 shadow-[0_14px_30px_-14px_rgba(83,32,51,0.8)] lg:w-auto"
          >
            <Save aria-hidden="true" className="size-5" />
            Save this week&apos;s plan
          </AppButton>
          <AppButton
            tone="outline"
            disabled={!canShuffle}
            onClick={onShuffle}
            className="h-14 w-full bg-white/70 px-6 hover:bg-white lg:w-auto"
          >
            <RefreshCw aria-hidden="true" className="size-5" />
            Shuffle unlocked meals
          </AppButton>
        </div>
      )}
    </section>
  );
}
