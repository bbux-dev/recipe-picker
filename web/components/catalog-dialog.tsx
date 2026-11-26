import { useMemo, useState } from "react";
import { ArchiveRestore, Pencil, Plus } from "lucide-react";
import type { Recipe } from "@shared/types.ts";
import { AppButton } from "@/components/shared/app-button";
import { DialogBody, DialogShell } from "@/components/shared/dialog-shell";
import { SearchField } from "@/components/shared/fields";
import { EmptyNote, ErrorNote, RecipeThumb, SectionHeading } from "@/components/shared/notes";
import { ChoiceChips } from "@/components/shared/toggle-chips";
import { describeLastCooked } from "@/lib/history";
import { difficultyLabels, filterRecipes, type DifficultyFilter } from "@/lib/recipes";

type CatalogDialogProps = {
  open: boolean;
  onClose: () => void;
  /** Recipes in the rotation. */
  recipes: Recipe[];
  /** Archived recipes, which can be restored from here. */
  archived: Recipe[];
  /** Latest date each recipe was on the plan, up to today. */
  lastCooked: ReadonlyMap<string, string>;
  today: string;
  /** False while changes cannot be saved, for example offline. */
  canSave: boolean;
  onView: (recipe: Recipe) => void;
  onEdit: (recipe: Recipe) => void;
  onAdd: () => void;
  /** Resolves to a message when the recipe could not be restored. */
  onRestore: (recipe: Recipe) => Promise<string | null>;
  onCloseAutoFocus?: (event: Event) => void;
};

const filters: { value: DifficultyFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

/** Every recipe in the rotation, searchable, with the archived ones underneath. */
export function CatalogDialog({
  open,
  onClose,
  recipes,
  archived,
  lastCooked,
  today,
  canSave,
  onView,
  onEdit,
  onAdd,
  onRestore,
  onCloseAutoFocus,
}: CatalogDialogProps) {
  const [query, setQuery] = useState("");
  const [difficulty, setDifficulty] = useState<DifficultyFilter>("all");
  const shown = useMemo(() => filterRecipes(recipes, query, difficulty), [difficulty, query, recipes]);

  return (
    <DialogShell
      open={open}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      width="lg"
      prominent
      title="All meals"
      description={`Browse all ${recipes.length} recipes in the dinner rotation.`}
      closeLabel="Close all meals"
      toolbar={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <SearchField label="Search recipes" placeholder="Search recipes…" value={query} onChange={setQuery} />
          <ChoiceChips
            label="Filter by difficulty"
            options={filters}
            value={difficulty}
            onChange={setDifficulty}
            className="flex-nowrap"
            chipClassName="flex-1 text-center sm:flex-none"
          />
          <AppButton size="md" onClick={onAdd}>
            <Plus aria-hidden="true" />
            Add recipe
          </AppButton>
        </div>
      }
    >
      <DialogBody className="p-4 sm:p-6">
        {shown.length === 0 && (
          <EmptyNote className="py-10 text-base">
            {recipes.length === 0 ? "No recipes yet. Choose Add recipe to start." : "No matching recipes."}
          </EmptyNote>
        )}
        <div className="grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((recipe) => (
            <CatalogRow
              key={recipe.id}
              recipe={recipe}
              detail={[difficultyLabels[recipe.difficulty], describeLastCooked(lastCooked.get(recipe.id), today)].filter(Boolean).join(" · ")}
              onView={onView}
              onEdit={onEdit}
            />
          ))}
        </div>
        {archived.length > 0 && <ArchivedRecipes archived={archived} canSave={canSave} onRestore={onRestore} />}
      </DialogBody>
    </DialogShell>
  );
}

type CatalogRowProps = { recipe: Recipe; detail: string; onView: (recipe: Recipe) => void; onEdit: (recipe: Recipe) => void };

function CatalogRow({ recipe, detail, onView, onEdit }: CatalogRowProps) {
  return (
    <article className="flex min-h-24 items-center gap-3 rounded-2xl border border-[#ead7d2] bg-white p-3 shadow-sm">
      <RecipeThumb image={recipe.image} className="size-20 rounded-xl" />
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
        <p className="mt-1 text-xs text-[#765d68]">{detail}</p>
      </div>
      <AppButton tone="accent" size="icon" aria-label={`Edit ${recipe.name}`} title="Edit" onClick={() => onEdit(recipe)}>
        <Pencil aria-hidden="true" className="size-4" />
      </AppButton>
    </article>
  );
}

type ArchivedRecipesProps = Pick<CatalogDialogProps, "archived" | "canSave" | "onRestore">;

function ArchivedRecipes({ archived, canSave, onRestore }: ArchivedRecipesProps) {
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRestore(recipe: Recipe) {
    setRestoring(true);
    setError(await onRestore(recipe));
    setRestoring(false);
  }

  return (
    <section aria-label="Archived recipes" className="mt-8">
      <SectionHeading>Archived · {archived.length}</SectionHeading>
      <p className="mt-1 text-sm text-[#765d68]">Not suggested and not listed above. Past dinners that used them are kept.</p>
      {error && <ErrorNote className="mt-2">{error}</ErrorNote>}
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {archived.map((recipe) => (
          <li key={recipe.id} className="flex items-center gap-3 rounded-2xl border border-dashed border-[#d7bbb4] bg-white/60 p-3 pl-4">
            <p className="min-w-0 flex-1 text-pretty font-serif text-base font-semibold text-[#573344]">{recipe.name}</p>
            <AppButton
              tone="accent"
              size="md"
              disabled={!canSave || restoring}
              aria-label={`Restore ${recipe.name}`}
              onClick={() => void handleRestore(recipe)}
              className="px-3"
            >
              <ArchiveRestore aria-hidden="true" />
              Restore
            </AppButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
