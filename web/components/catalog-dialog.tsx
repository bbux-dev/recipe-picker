import { ChefHat, UtensilsCrossed, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { Recipe } from "@shared/types.ts";
import { Button } from "@/components/ui/button";
import { describeLastCooked } from "@/lib/history";

type CatalogDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipes: Recipe[];
  lastPrepared: ReadonlyMap<string, string>;
  today: string;
  canRecord: boolean;
  onCooked: (recipe: Recipe) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

const difficultyLabels = {
  easy: "Easy night",
  medium: "A little cooking",
  hard: "Weekend energy",
} as const;

export function CatalogDialog({
  open,
  onOpenChange,
  recipes,
  lastPrepared,
  today,
  canRecord,
  onCooked,
  onCloseAutoFocus,
}: CatalogDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed inset-x-3 bottom-3 top-3 z-50 mx-auto flex max-w-5xl flex-col overflow-hidden rounded-[2rem] border border-white/60 bg-[#fffaf6] shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none sm:inset-x-6 sm:bottom-6 sm:top-6"
        >
          <div className="flex items-start justify-between gap-5 border-b border-[#ead7d2] px-5 py-5 sm:px-8 sm:py-6">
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

          <div className="grid flex-1 content-start gap-3 overflow-y-auto p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
            {recipes.map((recipe) => (
              <article
                key={recipe.id}
                className="flex min-h-24 items-center gap-4 rounded-2xl border border-[#ead7d2] bg-white p-3 shadow-sm"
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
                    {recipe.name}
                  </h2>
                  <p className="mt-1 text-xs text-[#765d68]">
                    {difficultyLabels[recipe.difficulty]} · {describeLastCooked(lastPrepared.get(recipe.id), today)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={!canRecord}
                  aria-label={`Cooked this: ${recipe.name}`}
                  title="Cooked this"
                  onClick={() => onCooked(recipe)}
                  className="size-11 shrink-0 rounded-xl text-[#8d4050] hover:bg-[#f1e3dc] hover:text-[#753344]"
                >
                  <ChefHat aria-hidden="true" className="size-5" />
                </Button>
              </article>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
