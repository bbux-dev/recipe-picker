import { useEffect, useMemo, useReducer, useState } from "react";
import type { Recipe } from "@shared/types.ts";
import { createRecipeDraftStorage } from "@/lib/recipe-draft";
import {
  checkRecipeForm,
  EMPTY_RECIPE_FORM,
  formFromRecipe,
  sameRecipeForm,
  type RecipeForm,
  type RecipeFormErrors,
} from "@/lib/recipes";
import type { EditResult } from "@/lib/store-client";

type FormState = {
  form: RecipeForm;
  /** A newly chosen photo, uploaded only when the form is submitted. */
  photo: File | null;
  fieldErrors: RecipeFormErrors;
  /** Problems with the whole submission, such as a failed upload or a refused save. */
  errors: string[];
  saving: boolean;
  /** Counts refused submits, so focus can move to the first field in error each time. */
  refusals: number;
  /** True while the form shows a draft restored from an earlier session. */
  showsRestoredDraft: boolean;
  /** False when this device could not keep the draft. */
  draftKept: boolean;
};

type FormAction =
  | { type: "changed"; form: RecipeForm; draftKept: boolean }
  | { type: "photo-chosen"; photo: File | null }
  | { type: "refused"; fieldErrors: RecipeFormErrors }
  | { type: "submitting" }
  | { type: "photo-uploaded"; form: RecipeForm; draftKept: boolean }
  | { type: "failed"; errors: string[] }
  | { type: "draft-discarded"; form: RecipeForm };

function formReducer(state: FormState, action: FormAction): FormState {
  switch (action.type) {
    case "changed":
      return { ...state, form: action.form, draftKept: action.draftKept };
    case "photo-chosen":
      return { ...state, photo: action.photo };
    case "refused":
      return { ...state, fieldErrors: action.fieldErrors, errors: [], refusals: state.refusals + 1 };
    case "submitting":
      return { ...state, fieldErrors: {}, errors: [], saving: true };
    case "photo-uploaded":
      return { ...state, form: action.form, photo: null, draftKept: action.draftKept };
    case "failed":
      return { ...state, errors: action.errors, saving: false };
    case "draft-discarded":
      return { ...state, form: action.form, photo: null, fieldErrors: {}, errors: [], showsRestoredDraft: false };
  }
}

type RecipeFormOptions = {
  /** The recipe being edited; leave out to add a new one. */
  recipe?: Recipe;
  /** Every other household recipe, for the duplicate-name check. */
  others: readonly Recipe[];
  canSave: boolean;
  onUploadPhoto: (photo: File) => Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  onSubmit: (form: RecipeForm) => Promise<EditResult>;
  onArchive?: () => Promise<EditResult>;
  /** Called once the recipe is saved, archived, or left pending for the save status to retry. */
  onDone: () => void;
};

/**
 * The state of the add/edit recipe form. Nothing reaches the household until `submit`; what
 * has been typed is kept on this device as a draft until it is saved or discarded.
 */
export function useRecipeForm({ recipe, others, canSave, onUploadPhoto, onSubmit, onArchive, onDone }: RecipeFormOptions) {
  const target = recipe?.id ?? "new";
  const drafts = useMemo(() => createRecipeDraftStorage(), []);
  const [initial] = useState<RecipeForm>(() => (recipe ? formFromRecipe(recipe) : EMPTY_RECIPE_FORM));
  const [state, dispatch] = useReducer(formReducer, null, (): FormState => {
    const draft = drafts.read(target);
    const restored = draft && !sameRecipeForm(draft, initial) ? draft : null;
    return {
      form: restored ?? initial,
      photo: null,
      fieldErrors: {},
      errors: [],
      saving: false,
      refusals: 0,
      showsRestoredDraft: restored !== null,
      draftKept: true,
    };
  });
  const { form, photo, saving } = state;

  // A preview of the chosen photo, released when it is replaced or the form closes.
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  /** Keep `next` on this device as the draft. Returns false when the device could not keep it. */
  function keepDraft(next: RecipeForm) {
    if (!sameRecipeForm(next, initial)) return drafts.write(target, next);
    drafts.clear();
    return true;
  }

  function change(patch: Partial<RecipeForm>) {
    const next = { ...form, ...patch };
    dispatch({ type: "changed", form: next, draftKept: keepDraft(next) });
  }

  /** Close the form after a result that needs nothing more from it; otherwise show why not. */
  function finish(result: EditResult) {
    // An unconfirmed save stays in this device's pending changes, where the save status offers a retry.
    if (!result.ok && result.reason !== "unsaved") return dispatch({ type: "failed", errors: result.errors });
    drafts.clear();
    onDone();
  }

  async function submit() {
    if (saving || !canSave) return;
    const problems = checkRecipeForm(form, others);
    if (Object.keys(problems).length > 0) return dispatch({ type: "refused", fieldErrors: problems });

    dispatch({ type: "submitting" });
    let next = form;
    if (photo) {
      const upload = await onUploadPhoto(photo);
      if (!upload.ok) return dispatch({ type: "failed", errors: [upload.error] });
      // Keep the uploaded path so a second attempt at saving does not upload the photo again.
      next = { ...form, image: upload.path };
      dispatch({ type: "photo-uploaded", form: next, draftKept: keepDraft(next) });
    }
    finish(await onSubmit(next));
  }

  async function archive() {
    if (!onArchive || saving) return;
    dispatch({ type: "submitting" });
    finish(await onArchive());
  }

  return {
    ...state,
    /** The photo to show: the newly chosen one, else the saved one. */
    shownImage: preview ?? form.image,
    change,
    choosePhoto: (file: File | null) => dispatch({ type: "photo-chosen", photo: file }),
    removePhoto: () => {
      dispatch({ type: "photo-chosen", photo: null });
      change({ image: undefined });
    },
    discardDraft: () => {
      drafts.clear();
      dispatch({ type: "draft-discarded", form: initial });
    },
    submit,
    archive,
  };
}
