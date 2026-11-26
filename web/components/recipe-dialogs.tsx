import { useCallback } from "react";
import type { Store } from "@shared/types.ts";
import { RecipeDetailsDialog } from "@/components/recipe-details-dialog";
import { RecipeDialog } from "@/components/recipe-dialog";
import type { RecipeDialogState } from "@/hooks/use-recipe-dialog-state";
import { describeLastCooked } from "@/lib/history";
import { useHouseholdClient } from "@/lib/household-context";
import { prepareImage } from "@/lib/image";
import { addRecipe, archiveRecipe, newRecipeId, recipeFromForm, updateRecipe, type RecipeForm } from "@/lib/recipes";

type RecipeDialogsProps = {
  store: Store;
  dialog: RecipeDialogState;
  /** Latest date each recipe was on the plan, up to today. */
  lastCooked: ReadonlyMap<string, string>;
  today: string;
  /** False while household changes cannot be saved, for example offline. */
  canSave: boolean;
  onEdit: (recipe: Store["recipes"][number]) => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
};

/** The recipe details and the add/edit form, with the household changes the form makes. */
export function RecipeDialogs({ store, dialog, lastCooked, today, canSave, onEdit, onClose, onCloseAutoFocus }: RecipeDialogsProps) {
  const client = useHouseholdClient();
  const editingId = dialog?.mode === "edit" ? dialog.id : null;
  const recipe = dialog && dialog.id !== "new" ? store.recipes.find((entry) => entry.id === dialog.id) : undefined;

  // A new recipe's ID is fixed when the form is submitted, so a retried save carries the same
  // recipe instead of adding another.
  const handleSubmit = useCallback(
    (form: RecipeForm) => {
      if (editingId === null) return client.update((current) => current);
      if (editingId !== "new") return client.update((current) => updateRecipe(current, editingId, form));
      const added = recipeFromForm(form, newRecipeId(form.name, crypto.randomUUID()));
      return client.update((current) => addRecipe(current, added));
    },
    [client, editingId],
  );

  const handleUploadPhoto = useCallback(
    async (photo: File) => {
      try {
        return await client.uploadImage(await prepareImage(photo));
      } catch (reason) {
        return { ok: false as const, error: reason instanceof Error ? reason.message : "The photo could not be prepared." };
      }
    },
    [client],
  );

  const handleArchive = useCallback(() => {
    const archivedAt = new Date().toISOString();
    return client.update((current) => (editingId ? archiveRecipe(current, editingId, archivedAt) : current));
  }, [client, editingId]);

  if (dialog?.mode === "view" && recipe) {
    return (
      <RecipeDetailsDialog
        recipe={recipe}
        lastCooked={describeLastCooked(lastCooked.get(recipe.id), today)}
        onEdit={onEdit}
        onClose={onClose}
        onCloseAutoFocus={onCloseAutoFocus}
      />
    );
  }
  if (dialog?.mode === "edit" && (dialog.id === "new" || recipe)) {
    return (
      <RecipeDialog
        key={dialog.id}
        recipe={recipe}
        recipes={store.recipes}
        canSave={canSave}
        onUploadPhoto={handleUploadPhoto}
        onSubmit={handleSubmit}
        onArchive={recipe && recipe.archivedAt === undefined ? handleArchive : undefined}
        onClose={onClose}
        onCloseAutoFocus={onCloseAutoFocus}
      />
    );
  }
  return null;
}
