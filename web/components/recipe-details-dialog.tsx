import { CalendarCheck, ChefHat, ExternalLink, Pencil, Users, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { Recipe } from "@shared/types.ts";
import { Button } from "@/components/ui/button";

type RecipeDetailsDialogProps = {
  recipe: Recipe;
  /** When this meal was last actually cooked, such as "Cooked yesterday". */
  lastCooked: string;
  /** False while changes cannot be saved, for example offline. */
  canRecord: boolean;
  onCooked: (recipe: Recipe) => void;
  onEdit: (recipe: Recipe) => void;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
};

const difficultyLabels = {
  easy: "Easy night",
  medium: "A little cooking",
  hard: "Weekend energy",
} as const;

const sectionHeadingClass = "text-xs font-bold uppercase tracking-[0.12em] text-[#9b4e5b]";

/** Everything saved about one recipe, read-only, with the actions that start from it. */
export function RecipeDetailsDialog({
  recipe,
  lastCooked,
  canRecord,
  onCooked,
  onEdit,
  onClose,
  onCloseAutoFocus,
}: RecipeDetailsDialogProps) {
  const hasContent = Boolean(recipe.ingredients?.length || recipe.instructions || recipe.notes || recipe.sourceUrl);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          aria-describedby={undefined}
          className="fixed inset-x-3 bottom-3 top-3 z-50 mx-auto flex max-w-2xl flex-col overflow-hidden rounded-[2rem] border border-white/60 bg-[#fffaf6] shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none sm:inset-x-6 sm:bottom-6 sm:top-6"
        >
          <div className="flex items-start justify-between gap-4 border-b border-[#ead7d2] px-5 py-4 sm:px-8 sm:py-5">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.1em] text-[#a2545f]">
                {recipe.cuisine} · {difficultyLabels[recipe.difficulty]}
              </p>
              <Dialog.Title className="mt-1 text-pretty font-serif text-2xl font-semibold tracking-[-0.03em] text-[#321827] sm:text-3xl">
                {recipe.name}
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close recipe"
                className="size-11 shrink-0 rounded-2xl text-[#573344] hover:bg-[#f1e3dc]"
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-8">
            {recipe.image && (
              <img src={recipe.image} alt="" className="aspect-[16/9] w-full rounded-2xl bg-[#eaded5] object-cover" />
            )}

            <div className="space-y-1.5 text-sm text-[#765d68]">
              <p className="flex items-center gap-1.5">
                <CalendarCheck aria-hidden="true" className="size-4 shrink-0" />
                {lastCooked}
              </p>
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
                <h3 className={sectionHeadingClass}>Ingredients</h3>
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
                <h3 className={sectionHeadingClass}>Instructions</h3>
                <p className="mt-2 whitespace-pre-wrap break-words leading-7 text-[#321827]">{recipe.instructions}</p>
              </section>
            )}

            {recipe.notes && (
              <section>
                <h3 className={sectionHeadingClass}>Notes</h3>
                <p className="mt-2 whitespace-pre-wrap break-words text-[#321827]">{recipe.notes}</p>
              </section>
            )}

            {!hasContent && (
              <p className="rounded-2xl border border-dashed border-[#d7bbb4] px-5 py-6 text-center text-sm text-[#765d68]">
                No ingredients, instructions, or link saved yet. Choose Edit to add them.
              </p>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-[#ead7d2] px-5 py-4 sm:flex-row sm:justify-end sm:px-8">
            <Button
              type="button"
              variant="outline"
              onClick={() => onEdit(recipe)}
              className="h-12 rounded-2xl border-[#d7bbb4] bg-white px-5 text-base font-bold text-[#8d4050] hover:bg-[#f7eee8] hover:text-[#753344]"
            >
              <Pencil aria-hidden="true" />
              Edit
            </Button>
            <Button
              type="button"
              disabled={!canRecord}
              onClick={() => onCooked(recipe)}
              className="h-12 rounded-2xl bg-[#8d4050] px-6 text-base font-bold text-white hover:bg-[#753344]"
            >
              <ChefHat aria-hidden="true" />
              Cooked this
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
