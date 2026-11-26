import { CalendarCheck, ExternalLink, Pencil, Users } from "lucide-react";
import type { Recipe } from "@shared/types.ts";
import { AppButton } from "@/components/shared/app-button";
import { DialogBody, DialogFooter, DialogShell } from "@/components/shared/dialog-shell";
import { EmptyNote, SectionHeading } from "@/components/shared/notes";
import { difficultyLabels } from "@/lib/recipes";

type RecipeDetailsDialogProps = {
  recipe: Recipe;
  /** When this meal was last on the plan, such as "Cooked yesterday". */
  lastCooked?: string;
  onEdit: (recipe: Recipe) => void;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/** Everything saved about one recipe, read-only, with the actions that start from it. */
export function RecipeDetailsDialog({ recipe, lastCooked, onEdit, onClose, onCloseAutoFocus }: RecipeDetailsDialogProps) {
  const hasContent = Boolean(recipe.ingredients?.length || recipe.instructions || recipe.notes || recipe.sourceUrl);

  return (
    <DialogShell
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      eyebrow={`${recipe.cuisine} · ${difficultyLabels[recipe.difficulty]}`}
      title={recipe.name}
      closeLabel="Close recipe"
    >
      <DialogBody className="space-y-5">
        {recipe.image && <img src={recipe.image} alt="" className="aspect-[16/9] w-full rounded-2xl bg-[#eaded5] object-cover" />}

        <div className="space-y-1.5 text-sm text-[#765d68]">
          {lastCooked && (
            <p className="flex items-center gap-1.5">
              <CalendarCheck aria-hidden="true" className="size-4 shrink-0" />
              {lastCooked}
            </p>
          )}
          {recipe.dislikedBy.length > 0 && (
            <p className="flex items-center gap-1.5">
              <Users aria-hidden="true" className="size-4 shrink-0" />
              Not a favorite for {recipe.dislikedBy.join(", ")}
            </p>
          )}
          {recipe.seasonal && <p>Best in season: {recipe.seasonal}</p>}
        </div>

        {recipe.sourceUrl && (
          <a
            href={recipe.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-[#d7bbb4] bg-white px-4 text-sm font-bold text-[#8d4050] outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25"
          >
            <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">Open the recipe link</span>
          </a>
        )}

        {recipe.ingredients && recipe.ingredients.length > 0 && (
          <section>
            <SectionHeading>Ingredients</SectionHeading>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[#321827]">
              {recipe.ingredients.map((ingredient, index) => (
                <li key={index} className="break-words">
                  {ingredient}
                </li>
              ))}
            </ul>
          </section>
        )}

        {recipe.instructions && (
          <section>
            <SectionHeading>Instructions</SectionHeading>
            <p className="mt-2 whitespace-pre-wrap break-words leading-7 text-[#321827]">{recipe.instructions}</p>
          </section>
        )}

        {recipe.notes && (
          <section>
            <SectionHeading>Notes</SectionHeading>
            <p className="mt-2 whitespace-pre-wrap break-words text-[#321827]">{recipe.notes}</p>
          </section>
        )}

        {!hasContent && <EmptyNote className="py-6">No ingredients, instructions, or link saved yet. Choose Edit to add them.</EmptyNote>}
      </DialogBody>
      <DialogFooter>
        <AppButton onClick={() => onEdit(recipe)} className="px-6">
          <Pencil aria-hidden="true" />
          Edit
        </AppButton>
      </DialogFooter>
    </DialogShell>
  );
}
