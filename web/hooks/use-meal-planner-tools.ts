import { useEffect } from "react";
import { weekdays, type Weekday } from "@shared/types.ts";

type ModelTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
  /** May return a value or a promise of one. */
  execute: (input: unknown) => unknown;
};

type ModelContext = {
  registerTool: (tool: ModelTool, options?: { signal?: AbortSignal }) => void | Promise<void>;
};

type ToolDay = {
  day: Weekday;
  /** `YYYY-MM-DD` in the household calendar. */
  date: string;
  dinner: { kind: "recipe"; recipeId: string; name: string } | { kind: "out"; place: string | null } | null;
  /** Whether a shuffle leaves this day alone. Always false once the week is saved. */
  locked: boolean;
};

type ToolOptions = {
  /** The Monday of the week on screen. */
  weekOf: string;
  /** False while the week is still a draft on this device. */
  saved: boolean;
  days: ToolDay[];
  onShuffle: () => void;
  onSetLocks: (days: Weekday[]) => void;
};

export function useMealPlannerTools({ weekOf, saved, days, onShuffle, onSetLocks }: ToolOptions) {
  // The days are rebuilt on every render; their content decides when tools are registered again.
  const snapshot = JSON.stringify(days);

  useEffect(() => {
    const context = (document as Document & { modelContext?: ModelContext }).modelContext;
    if (!context?.registerTool) return;
    const current = JSON.parse(snapshot) as ToolDay[];

    const lifecycle = new AbortController();
    const options = { signal: lifecycle.signal };
    const register = (tool: ModelTool) => {
      try {
        void Promise.resolve(context.registerTool(tool, options)).catch(() => undefined);
      } catch {
        // WebMCP is progressive enhancement; the visible controls remain available.
      }
    };

    register({
      name: "get_meal_plan",
      title: "Get meal plan",
      description:
        "Read the dinner plan for the week on screen: each day from Monday to Sunday with its recipe or eating-out place, whether the week has been saved for the household, and which days are locked against shuffling.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      execute: () => ({ weekOf, saved, days: current }),
    });

    register({
      name: "shuffle_unlocked_meals",
      title: "Shuffle unlocked meals",
      description:
        "Replace the unlocked recipe suggestions in an unsaved week while keeping locked days in place. Meals not cooked recently are preferred. This does not save the plan.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute: () => {
        if (saved) throw new Error("This week's plan is already saved. Change its days individually.");
        onShuffle();
        return { status: "shuffled", lockedDays: current.filter((day) => day.locked).map((day) => day.day) };
      },
    });

    register({
      name: "set_meal_locks",
      title: "Set meal locks",
      description: "In an unsaved week, lock the supplied days (mon to sun) against shuffling and unlock all other days.",
      inputSchema: {
        type: "object",
        properties: { days: { type: "array", items: { type: "string", enum: [...weekdays] }, uniqueItems: true } },
        required: ["days"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute: (input) => {
        const locked = (input as { days?: unknown }).days;
        if (!Array.isArray(locked) || locked.some((day) => !weekdays.includes(day as Weekday))) {
          throw new Error("days must contain weekdays from mon to sun.");
        }
        if (saved) throw new Error("This week's plan is already saved, so there is nothing to lock.");
        onSetLocks(locked as Weekday[]);
        return { status: "updated", lockedDays: locked };
      },
    });

    return () => lifecycle.abort();
  }, [onSetLocks, onShuffle, saved, snapshot, weekOf]);
}
