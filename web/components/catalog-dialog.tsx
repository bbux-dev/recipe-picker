import { useId, useMemo, useState } from "react";
import { ArchiveRestore, ChefHat, Pencil, Plus, Search, UtensilsCrossed, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { Recipe } from "@shared/types.ts";
import { Button } from "@/components/ui/button";
import { describeLastCooked } from "@/lib/history";
import { filterRecipes, type DifficultyFilter } from "@/lib/recipes";

type CatalogDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Recipes in the rotation. */
  recipes: Recipe[];
  /** Archived recipes, which can be restored from here. */
  archived: Recipe[];
  lastPrepared: ReadonlyMap<string, string>;
  today: string;
  /** False while changes cannot be saved, for example offline. */
  canRecord: boolean;
  onCooked: (recipe: Recipe) => void;
  onView: (recipe: Recipe) => void;
  onEdit: (recipe: Recipe) => void;
  onAdd: () => void;
  /** Resolves to a message when the recipe could not be restored. */
  onRestore: (recipe: Recipe) => Promise<string | null>;
  onCloseAutoFocus?: (event: Event) => void;
};

const difficultyLabels = {
  easy: "Easy night",
  medium: "A little cooking",
  hard: "Weekend energy",
} as const;

const filters: { value: DifficultyFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

const rowButtonClass = "size-11 shrink-0 rounded-xl text-[#8d4050] hover:bg-[#f1e3dc] hover:text-[#753344]";

export function CatalogDialog({
  open,
  onOpenChange,
  recipes,
  archived,
  lastPrepared,
  today,
  canRecord,
  onCooked,
  onView,
  onEdit,
  onAdd,
  onRestore,
  onCloseAutoFocus,
}: CatalogDialogProps) {
  const [query, setQuery] = useState("");
  const [difficulty, setDifficulty] = useState<DifficultyFilter>("all");
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const searchId = useId();
  const shown = useMemo(() => filterRecipes(recipes, query, difficulty), [difficulty, query, recipes]);

  async function handleRestore(recipe: Recipe) {
    setRestoring(true);
    setRestoreError(await onRestore(recipe));
    setRestoring(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed inset-x-3 bottom-3 top-3 z-50 mx-auto flex max-w-5xl flex-col overflow-hidden rounded-[2rem] border border-white/60 bg-[#fffaf6] shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none sm:inset-x-6 sm:bottom-6 sm:top-6"
        >
          <div className="border-b border-[#ead7d2] px-5 py-5 sm:px-8 sm:py-6">
            <div className="flex items-start justify-between gap-5">
              <div>
                <Dialog.Title className="font-serif text-3xl font-semibold tracking-[-0.035em] text-[#321827] sm:text-4xl">
                  All meals
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-[#765d68] sm:text-base">
                  Browse all {recipes.length} recipes in the dinner rotation.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close all meals"
                  className="size-11 shrink-0 rounded-2xl text-[#573344] hover:bg-[#f1e3dc]"
                >
                  <X aria-hidden="true" className="size-5" />
                </Button>
              </Dialog.Close>
            </div>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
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
              <div role="group" aria-label="Filter by difficulty" className="flex gap-1.5">
                {filters.map((filter) => (
                  <button
                    key={filter.value}
                    type="button"
                    aria-pressed={difficulty === filter.value}
                    onClick={() => setDifficulty(filter.value)}
                    className="h-11 flex-1 rounded-xl border border-[#d7bbb4] bg-white px-3 text-sm font-semibold text-[#573344] outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 aria-pressed:border-[#8d4050] aria-pressed:bg-[#8d4050] aria-pressed:text-white sm:flex-none"
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                onClick={onAdd}
                className="h-11 rounded-xl bg-[#8d4050] px-4 text-sm font-bold text-white hover:bg-[#753344]"
              >
                <Plus aria-hidden="true" />
                Add recipe
              </Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            {shown.length === 0 && (
              <p className="rounded-2xl border border-dashed border-[#d7bbb4] px-5 py-10 text-center text-[#765d68]">
                {recipes.length === 0 ? "No recipes yet. Choose Add recipe to start." : "No matching recipes."}
              </p>
            )}

            <div className="grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((recipe) => (
                <article
                  key={recipe.id}
                  className="flex min-h-24 items-center gap-3 rounded-2xl border border-[#ead7d2] bg-white p-3 shadow-sm"
                >
                  {recipe.image ? (
                    <img
                      src={recipe.image}
                      alt=""
                      className="size-20 shrink-0 rounded-xl bg-[#eaded5] object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="grid size-20 shrink-0 place-items-center rounded-xl bg-[#eaded5] text-[#b89a92]">
                      <UtensilsCrossed aria-hidden="true" className="size-7" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-[0.1em] text-[#a2545f]">{recipe.cuisine}</p>
                    <h2 className="mt-1 text-pretty font-serif text-lg font-semibold leading-tight text-[#321827]">
                      <button
                        type="button"
                        onClick={() => onView(recipe)}
                        className="rounded text-left underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25"
                      >
                        {recipe.name}
                      </button>
                    </h2>
                    <p className="mt-1 text-xs text-[#765d68]">
                      {difficultyLabels[recipe.difficulty]} · {describeLastCooked(lastPrepared.get(recipe.id), today)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={!canRecord}
                      aria-label={`Cooked this: ${recipe.name}`}
                      title="Cooked this"
                      onClick={() => onCooked(recipe)}
                      className={rowButtonClass}
                    >
                      <ChefHat aria-hidden="true" className="size-5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${recipe.name}`}
                      title="Edit"
                      onClick={() => onEdit(recipe)}
                      className={rowButtonClass}
                    >
                      <Pencil aria-hidden="true" className="size-4" />
                    </Button>
                  </div>
                </article>
              ))}
            </div>

            {archived.length > 0 && (
              <section aria-label="Archived recipes" className="mt-8">
                <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#9b4e5b]">
                  Archived · {archived.length}
                </h3>
                <p className="mt-1 text-sm text-[#765d68]">
                  Not suggested and not listed above. Their cooking history is kept.
                </p>
                {restoreError && (
                  <p role="alert" className="mt-2 rounded-xl bg-[#fbe9e7] px-4 py-3 text-sm font-medium text-[#8a2333]">
                    {restoreError}
                  </p>
                )}
                <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {archived.map((recipe) => (
                    <li
                      key={recipe.id}
                      className="flex items-center gap-3 rounded-2xl border border-dashed border-[#d7bbb4] bg-white/60 p-3 pl-4"
                    >
                      <p className="min-w-0 flex-1 text-pretty font-serif text-base font-semibold text-[#573344]">
                        {recipe.name}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={!canRecord || restoring}
                        aria-label={`Restore ${recipe.name}`}
                        onClick={() => void handleRestore(recipe)}
                        className="h-11 shrink-0 rounded-xl px-3 font-bold text-[#8d4050] hover:bg-[#f1e3dc] hover:text-[#753344]"
                      >
                        <ArchiveRestore aria-hidden="true" />
                        Restore
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
