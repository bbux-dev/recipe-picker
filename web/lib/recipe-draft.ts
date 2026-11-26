import { deviceStorage } from "@/lib/draft-storage";
import { isRecipeForm, type RecipeForm } from "@/lib/recipes";

/** One unfinished recipe form, kept on this device until it is saved or discarded. */
export const RECIPE_DRAFT_STORAGE_KEY = "recipe-picker-recipe-draft-v1";

/** `"new"` for a recipe being added, otherwise the ID of the recipe being edited. */
export type RecipeDraftTarget = string;

type BrowserStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * Text typed into the recipe form, so a phone that reloads the page while someone copies a
 * recipe from another app does not lose it. Only one draft is kept. A chosen photo is not
 * stored; only the path of an already uploaded one.
 */
export function createRecipeDraftStorage(storage: BrowserStorage = deviceStorage) {
  return {
    read(target: RecipeDraftTarget): RecipeForm | null {
      try {
        const stored = JSON.parse(storage.getItem(RECIPE_DRAFT_STORAGE_KEY) ?? "null") as {
          target?: unknown;
          form?: unknown;
        } | null;
        return stored?.target === target && isRecipeForm(stored.form) ? stored.form : null;
      } catch {
        return null;
      }
    },
    /** Returns false when the device could not keep the draft. */
    write(target: RecipeDraftTarget, form: RecipeForm) {
      try {
        storage.setItem(RECIPE_DRAFT_STORAGE_KEY, JSON.stringify({ target, form }));
        return true;
      } catch {
        return false;
      }
    },
    clear() {
      try {
        storage.removeItem(RECIPE_DRAFT_STORAGE_KEY);
      } catch {
        // Nothing was kept, so there is nothing to clear.
      }
    },
  };
}
