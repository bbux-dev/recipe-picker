import { useId, useMemo, useState } from "react";
import { Pencil, Trash2, Undo2, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { Preparation } from "@shared/types.ts";
import { CookedDialog } from "@/components/cooked-dialog";
import { Button } from "@/components/ui/button";
import { formatCalendarDate, groupByDay, removePreparation, restorePreparation, updatePreparation } from "@/lib/history";
import { useHouseholdClient, useHouseholdState } from "@/lib/household-context";

type HistoryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  today: string;
  onCloseAutoFocus?: (event: Event) => void;
};

const ALL_RECIPES = "";

export function HistoryDialog({ open, onOpenChange, today, onCloseAutoFocus }: HistoryDialogProps) {
  const client = useHouseholdClient();
  const { store, offline, save } = useHouseholdState();
  const [recipeFilter, setRecipeFilter] = useState(ALL_RECIPES);
  const [editing, setEditing] = useState<Preparation | null>(null);
  const [removed, setRemoved] = useState<Preparation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filterId = useId();

  const preparations = useMemo(() => store?.preparations ?? [], [store]);
  const recipeNames = useMemo(() => new Map(store?.recipes.map((recipe) => [recipe.id, recipe.name])), [store]);
  const cookedRecipes = useMemo(() => {
    const ids = new Set(preparations.map((entry) => entry.recipeId));
    return [...ids]
      .map((id) => ({ id, name: recipeNames.get(id) ?? id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [preparations, recipeNames]);

  // A filter left pointing at a recipe with no remaining records falls back to everything.
  const activeFilter = cookedRecipes.some((recipe) => recipe.id === recipeFilter) ? recipeFilter : ALL_RECIPES;
  const days = useMemo(() => groupByDay(preparations, activeFilter || undefined), [activeFilter, preparations]);
  const canEdit = !offline && save !== "conflict" && !busy;
  const nameOf = (preparation: Preparation) => recipeNames.get(preparation.recipeId) ?? preparation.recipeNameAtTime;

  async function run(change: Parameters<typeof client.update>[0]) {
    setBusy(true);
    setError(null);
    const result = await client.update(change);
    setBusy(false);
    // An unconfirmed save stays pending on this device; the save status explains and offers a retry.
    if (!result.ok && result.reason !== "unsaved") setError(result.errors[0] ?? "That change could not be made.");
    return result.ok || result.reason === "unsaved";
  }

  async function handleRemove(preparation: Preparation) {
    if (await run((current) => removePreparation(current, preparation.id))) setRemoved(preparation);
  }

  async function handleUndo(preparation: Preparation) {
    if (await run((current) => restorePreparation(current, preparation))) setRemoved(null);
  }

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
                Cooking history
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-[#765d68] sm:text-base">
                {preparations.length === 0
                  ? "Meals you record as cooked appear here."
                  : `${preparations.length} ${preparations.length === 1 ? "meal" : "meals"} recorded.`}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close cooking history"
                className="size-11 shrink-0 rounded-2xl text-[#573344] hover:bg-[#f1e3dc]"
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
            {cookedRecipes.length > 1 && (
              <div>
                <label htmlFor={filterId} className="text-sm font-semibold text-[#573344]">
                  Show
                </label>
                <select
                  id={filterId}
                  value={activeFilter}
                  onChange={(event) => setRecipeFilter(event.target.value)}
                  className="mt-1.5 block w-full rounded-xl border border-[#d7bbb4] bg-white px-3 py-2.5 text-base text-[#321827] outline-none focus-visible:border-[#8d4050] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 sm:w-auto sm:min-w-64"
                >
                  <option value={ALL_RECIPES}>All recipes</option>
                  {cookedRecipes.map((recipe) => (
                    <option key={recipe.id} value={recipe.id}>
                      {recipe.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div aria-live="polite" className="space-y-3 empty:hidden">
              {removed && (
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#321827] px-4 py-3 text-sm text-white">
                  <p className="min-w-0 text-pretty">
                    Removed {nameOf(removed)} from {formatCalendarDate(removed.preparedOn, today, "short")}.
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={!canEdit}
                    onClick={() => void handleUndo(removed)}
                    className="h-10 shrink-0 rounded-xl px-3 font-bold text-[#ffd88d] hover:bg-white/10 hover:text-[#ffd88d]"
                  >
                    <Undo2 aria-hidden="true" />
                    Undo
                  </Button>
                </div>
              )}
              {error && (
                <p role="alert" className="rounded-xl bg-[#fbe9e7] px-4 py-3 text-sm font-medium text-[#8a2333]">
                  {error}
                </p>
              )}
            </div>

            {days.length === 0 && (
              <p className="rounded-2xl border border-dashed border-[#d7bbb4] px-5 py-10 text-center text-[#765d68]">
                Nothing recorded yet. Choose <span className="font-semibold text-[#573344]">Cooked this</span> on a
                meal after dinner to start your history.
              </p>
            )}

            {days.map((day) => (
              <section key={day.date} aria-label={formatCalendarDate(day.date, today)}>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[#9b4e5b]">
                  {day.date === today ? "Today · " : ""}
                  {formatCalendarDate(day.date, today)}
                </h3>
                <ul className="space-y-2">
                  {day.preparations.map((preparation) => {
                    const name = nameOf(preparation);
                    const when = formatCalendarDate(preparation.preparedOn, today, "short");
                    return (
                      <li
                        key={preparation.id}
                        className="flex items-center gap-3 rounded-2xl border border-[#ead7d2] bg-white p-3 pl-4 shadow-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-pretty font-serif text-lg font-semibold leading-tight text-[#321827]">{name}</p>
                          {preparation.recipeNameAtTime !== name && (
                            <p className="mt-0.5 text-xs text-[#765d68]">Recorded as {preparation.recipeNameAtTime}</p>
                          )}
                          {preparation.notes && (
                            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[#6c5260]">{preparation.notes}</p>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={!canEdit}
                          aria-label={`Edit ${name}, ${when}`}
                          onClick={() => setEditing(preparation)}
                          className="size-11 shrink-0 rounded-xl text-[#573344] hover:bg-[#f1e3dc]"
                        >
                          <Pencil aria-hidden="true" className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={!canEdit}
                          aria-label={`Remove ${name}, ${when}`}
                          onClick={() => void handleRemove(preparation)}
                          className="size-11 shrink-0 rounded-xl text-[#8a2333] hover:bg-[#fbe9e7] hover:text-[#8a2333]"
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>

      {editing && (
        <CookedDialog
          title="Edit cooking record"
          recipeName={nameOf(editing)}
          today={today}
          initial={{ preparedOn: editing.preparedOn, notes: editing.notes ?? "" }}
          submitLabel="Save changes"
          onSubmit={(details) => client.update((current) => updatePreparation(current, editing.id, details))}
          onClose={() => setEditing(null)}
        />
      )}
    </Dialog.Root>
  );
}
