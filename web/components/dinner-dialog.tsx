import { useMemo, useState } from "react";
import { Sparkles, Store as StoreIcon } from "lucide-react";
import type { Dinner, Recipe } from "@shared/types.ts";
import { LIMITS } from "@shared/validation.ts";
import { AppButton } from "@/components/shared/app-button";
import { DialogBody, DialogFooter, DialogShell } from "@/components/shared/dialog-shell";
import { AddForm, SearchField } from "@/components/shared/fields";
import { EmptyNote, RecipeThumb, SectionHeading } from "@/components/shared/notes";
import { ToggleChip } from "@/components/shared/toggle-chips";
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
  return (
    <DialogShell
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      title={`${dayName} dinner`}
      description={dateLabel}
      closeLabel="Close dinner choices"
    >
      <DialogBody className="space-y-7">
        <EatOutChoices current={current} places={places} onChoose={onChoose} />
        <RecipeChoices
          current={current}
          recipes={recipes}
          lastCooked={lastCooked}
          today={today}
          onChoose={onChoose}
          onSuggest={onSuggest}
        />
      </DialogBody>
      <DialogFooter className="sm:justify-between">
        <AppButton tone="danger" disabled={current === undefined} onClick={() => onChoose(undefined)} className="font-semibold">
          Nothing planned
        </AppButton>
        <AppButton tone="outline" onClick={onClose}>
          Cancel
        </AppButton>
      </DialogFooter>
    </DialogShell>
  );
}

type EatOutChoicesProps = Pick<DinnerDialogProps, "current" | "places" | "onChoose">;

function EatOutChoices({ current, places, onChoose }: EatOutChoicesProps) {
  const [newPlace, setNewPlace] = useState("");
  const currentPlace = current?.kind === "out" ? (current.place ?? "") : null;
  // A place planned for this day stays offered even after it is removed from the saved list.
  const offered = currentPlace && !places.includes(currentPlace) ? [currentPlace, ...places] : places;

  return (
    <section aria-label="Eat out">
      <SectionHeading className="flex items-center gap-1.5">
        <StoreIcon aria-hidden="true" className="size-4" />
        Eat out
      </SectionHeading>
      <div className="my-3 flex flex-wrap gap-2">
        {offered.map((place) => (
          <ToggleChip key={place} pressed={currentPlace === place} onClick={() => onChoose({ kind: "out", place })} className="px-4 py-2">
            {place}
          </ToggleChip>
        ))}
        <ToggleChip pressed={currentPlace === ""} onClick={() => onChoose({ kind: "out" })} className="px-4 py-2">
          Not sure where yet
        </ToggleChip>
      </div>
      <AddForm
        label="Somewhere new"
        placeholder="Andy's Sushi"
        submitLabel="Eat here"
        maxLength={LIMITS.place}
        value={newPlace}
        onChange={setNewPlace}
        onAdd={(place) => onChoose({ kind: "out", place })}
      />
      <p className="mt-2 text-xs text-[#765d68]">A new place is saved to your list for next time.</p>
    </section>
  );
}

type RecipeChoicesProps = Pick<DinnerDialogProps, "current" | "recipes" | "lastCooked" | "today" | "onChoose" | "onSuggest">;

function RecipeChoices({ current, recipes, lastCooked, today, onChoose, onSuggest }: RecipeChoicesProps) {
  const [query, setQuery] = useState("");
  const [nothingFits, setNothingFits] = useState(false);
  const shown = useMemo(() => filterRecipes(recipes, query, "all"), [query, recipes]);

  return (
    <section aria-label="Cook a recipe">
      <SectionHeading>Cook a recipe</SectionHeading>
      <div className="mt-3 flex gap-2">
        <SearchField label="Search recipes" placeholder="Search recipes…" value={query} onChange={setQuery} />
        <AppButton tone="outline" size="md" onClick={() => setNothingFits(!onSuggest())}>
          <Sparkles aria-hidden="true" />
          Pick for me
        </AppButton>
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
              <RecipeThumb image={recipe.image} className="size-11 rounded-lg" iconClassName="size-5" />
              <span className="min-w-0 flex-1">
                <span className="block text-pretty font-serif text-base font-semibold leading-tight text-[#321827]">{recipe.name}</span>
                <span className="block text-xs text-[#765d68]">
                  {[recipe.cuisine, describeLastCooked(lastCooked.get(recipe.id), today)].filter(Boolean).join(" · ")}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {shown.length === 0 && (
        <EmptyNote className="mt-3 rounded-xl px-4 py-6">
          {recipes.length === 0 ? "No recipes yet. Add one from the menu." : "No matching recipes."}
        </EmptyNote>
      )}
    </section>
  );
}
