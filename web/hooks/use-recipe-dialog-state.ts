import { useCallback, useRef, useState, type RefObject } from "react";
import type { Recipe } from "@shared/types.ts";

/** Which recipe dialog is open. Tracked by ID so it follows a rename and closes if the recipe goes away. */
export type RecipeDialogState = { mode: "view"; id: string } | { mode: "edit"; /** A recipe ID, or `"new"` to add one. */ id: string } | null;

/**
 * Opening and closing the recipe details and recipe form. They open from controls that may be
 * gone by the time they close (a menu item, or a button in another dialog), so focus is sent
 * back by hand: to the control that started it while that still exists, otherwise to `fallback`.
 */
export function useRecipeDialogState(fallback: RefObject<HTMLElement | null>) {
  const [dialog, setDialog] = useState<RecipeDialogState>(null);
  const opener = useRef<Element | null>(null);

  const open = useCallback(
    (next: NonNullable<RecipeDialogState>) => {
      // Going from details to the form keeps the control that opened the details.
      if (dialog === null) opener.current = document.activeElement;
      setDialog(next);
    },
    [dialog],
  );

  const view = useCallback((recipe: Recipe) => open({ mode: "view", id: recipe.id }), [open]);
  const edit = useCallback((recipe: Recipe) => open({ mode: "edit", id: recipe.id }), [open]);
  const add = useCallback(() => open({ mode: "edit", id: "new" }), [open]);
  const close = useCallback(() => setDialog(null), []);

  const returnFocus = useCallback(
    (event: Event) => {
      event.preventDefault();
      const target = opener.current instanceof HTMLElement && opener.current.isConnected ? opener.current : fallback.current;
      target?.focus();
    },
    [fallback],
  );

  return { dialog, view, edit, add, close, returnFocus };
}
