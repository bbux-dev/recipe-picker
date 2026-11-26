import { useId, useMemo, useState, type FormEvent } from "react";
import { Search, Sparkles, Store as StoreIcon, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { Dinner, Recipe } from "@shared/types.ts";
import { Button } from "@/components/ui/button";
import { LIMITS } from "@shared/validation.ts";
import { describeLastCooked } from "@/lib/history";
import { filterRecipes } from "@/lib/recipes";

type DinnerDialogProps = {
  /** Weekday name, such as "Friday". */
  dayName: string;
  /** Long date, such as "Friday, December 4". */
  dateLabel: string;
  current: Dinner | undefined;
  /** Recipes in the rotation. */
  recipes: Recipe[];
  /** Saved places to eat out. */
  places: string[];
  lastCooked: ReadonlyMap<string, string>;
  today: string;
  /** Sets the day's dinner (`undefined` for nothing planned) and closes. */
  onChoose: (dinner: Dinner | undefined) => void;
  /** Picks a balanced recipe for the day and closes. Returns false when no recipe fits. */
  onSuggest: () => boolean;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
};

const sectionHeadingClass = "text-xs font-bold uppercase tracking-[0.12em] text-[#9b4e5b]";
const chipClass =
  "min-h-11 rounded-xl border border-[#d7bbb4] bg-white px-4 py-2 text-left text-sm font-semibold text-[#573344] outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 aria-pressed:border-[#8d4050] aria-pressed:bg-[#8d4050] aria-pressed:text-white";

/** Choose one day's dinner: eat out (optionally somewhere named), cook a recipe, or nothing. */
export function DinnerDialog({
  dayName,
  dateLabel,
  current,
  recipes,
  places,
  lastCooked,
  today,
  onChoose,
  onSuggest,
  onClose,
  onCloseAutoFocus,
}: DinnerDialogProps) {
  const [query, setQuery] = useState("");
  const [newPlace, setNewPlace] = useState("");
  const [nothingFits, setNothingFits] = useState(false);
  const searchId = useId();
  const placeId = useId();
  const shown = useMemo(() => filterRecipes(recipes, query, "all"), [query, recipes]);
  const currentPlace = current?.kind === "out" ? (current.place ?? "") : null;
  // A place planned for this day stays offered even after it is removed from the saved list.
  const offeredPlaces = currentPlace && !places.includes(currentPlace) ? [currentPlace, ...places] : places;

  function handleNewPlace(event: FormEvent) {
    event.preventDefault();
    const place = newPlace.trim();
    if (place) onChoose({ kind: "out", place });
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed inset-x-3 bottom-3 top-3 z-50 mx-auto flex max-w-2xl flex-col overflow-hidden rounded-[2rem] border border-white/60 bg-[#fffaf6] shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none sm:inset-x-6 sm:bottom-6 sm:top-6"
        >
          <div className="flex items-start justify-between gap-5 border-b border-[#ead7d2] px-5 py-5 sm:px-8">
            <div>
              <Dialog.Title className="font-serif text-3xl font-semibold tracking-[-0.035em] text-[#321827]">
                {dayName} dinner
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-[#765d68]">{dateLabel}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close dinner choices"
                className="size-11 shrink-0 rounded-2xl text-[#573344] hover:bg-[#f1e3dc]"
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="flex-1 space-y-7 overflow-y-auto p-5 sm:px-8">
            <section aria-label="Eat out">
              <h3 className={`${sectionHeadingClass} flex items-center gap-1.5`}>
                <StoreIcon aria-hidden="true" className="size-4" />
                Eat out
              </h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {offeredPlaces.map((place) => (
                  <button
                    key={place}
                    type="button"
                    aria-pressed={currentPlace === place}
                    onClick={() => onChoose({ kind: "out", place })}
                    className={chipClass}
                  >
                    {place}
                  </button>
                ))}
                <button type="button" aria-pressed={currentPlace === ""} onClick={() => onChoose({ kind: "out" })} className={chipClass}>
                  Not sure where yet
                </button>
              </div>
              <form onSubmit={handleNewPlace} className="mt-3 flex items-end gap-2">
                <div className="flex-1">
                  <label htmlFor={placeId} className="text-sm font-semibold text-[#573344]">
                    Somewhere new
                  </label>
                  <input
                    id={placeId}
                    value={newPlace}
                    maxLength={LIMITS.place}
                    autoComplete="off"
                    autoCapitalize="words"
                    enterKeyHint="done"
                    placeholder="Andy's Sushi"
                    onChange={(event) => setNewPlace(event.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#d7bbb4] bg-white px-3 text-base text-[#321827] outline-none focus-visible:border-[#8d4050] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={!newPlace.trim()}
                  className="h-11 rounded-xl bg-[#8d4050] px-4 text-sm font-bold text-white hover:bg-[#753344]"
                >
                  Eat here
                </Button>
              </form>
              <p className="mt-2 text-xs text-[#765d68]">A new place is saved to your list for next time.</p>
            </section>

            <section aria-label="Cook a recipe">
              <h3 className={sectionHeadingClass}>Cook a recipe</h3>
              <div className="mt-3 flex gap-2">
                <div className="relative flex-1">
                  <label htmlFor={searchId} className="sr-only">
                    Search recipes
                  </label>
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#9b7f86]" />
                  <input
                    id={searchId}
                    type="search"
                    value={query}
                    enterKeyHint="search"
                    autoComplete="off"
                    placeholder="Search recipes…"
                    onChange={(event) => setQuery(event.target.value)}
                    className="h-11 w-full rounded-xl border border-[#d7bbb4] bg-white pl-9 pr-3 text-base text-[#321827] outline-none focus-visible:border-[#8d4050] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setNothingFits(!onSuggest())}
                  className="h-11 rounded-xl border-[#d7bbb4] bg-white px-4 text-sm font-bold text-[#8d4050] hover:bg-[#f7eee8] hover:text-[#753344]"
                >
                  <Sparkles aria-hidden="true" />
                  Pick for me
                </Button>
              </div>
              {nothingFits && (
                <p role="status" className="mt-2 text-sm text-[#765d68]">
                  No other recipe fits with the rest of this week. Choose one from the list instead.
                </p>
              )}
              <ul className="mt-3 space-y-1.5">
                {shown.map((recipe) => (
                  <li key={recipe.id}>
                    <button
                      type="button"
                      aria-pressed={current?.kind === "recipe" && current.recipeId === recipe.id}
                      onClick={() => onChoose({ kind: "recipe", recipeId: recipe.id })}
                      className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-[#ead7d2] bg-white p-2 pr-4 text-left outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 aria-pressed:border-[#8d4050] aria-pressed:bg-[#f7eee8]"
                    >
                      {recipe.image ? (
                        <img src={recipe.image} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg bg-[#eaded5] object-cover" />
                      ) : (
                        <span className="size-11 shrink-0 rounded-lg bg-[#eaded5]" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-pretty font-serif text-base font-semibold leading-tight text-[#321827]">
                          {recipe.name}
                        </span>
                        <span className="block text-xs text-[#765d68]">
                          {recipe.cuisine} · {describeLastCooked(lastCooked.get(recipe.id), today)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {shown.length === 0 && (
                <p className="mt-3 rounded-xl border border-dashed border-[#d7bbb4] px-4 py-6 text-center text-sm text-[#765d68]">
                  {recipes.length === 0 ? "No recipes yet. Add one from the menu." : "No matching recipes."}
                </p>
              )}
            </section>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-[#ead7d2] px-5 py-4 sm:flex-row sm:justify-between sm:px-8">
            <Button
              type="button"
              variant="ghost"
              disabled={current === undefined}
              onClick={() => onChoose(undefined)}
              className="h-12 rounded-2xl px-5 text-base font-semibold text-[#8a2333] hover:bg-[#fbe9e7] hover:text-[#8a2333]"
            >
              Nothing planned
            </Button>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="outline"
                className="h-12 rounded-2xl border-[#d7bbb4] bg-white px-5 text-base font-bold text-[#8d4050] hover:bg-[#f7eee8] hover:text-[#753344]"
              >
                Cancel
              </Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
