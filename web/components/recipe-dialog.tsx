import { useEffect, useMemo, useRef } from "react";
import { Archive } from "lucide-react";
import type { Recipe } from "@shared/types.ts";
import { LIMITS } from "@shared/validation.ts";
import { CuisineField, DifficultyField, DislikedByField, PhotoField } from "@/components/recipe-form-fields";
import { AppButton } from "@/components/shared/app-button";
import { DialogBody, DialogShell } from "@/components/shared/dialog-shell";
import { FormField } from "@/components/shared/fields";
import { useRecipeForm } from "@/hooks/use-recipe-form";
import { knownCuisines, knownPeople, type RecipeForm } from "@/lib/recipes";
import type { EditResult } from "@/lib/store-client";

type RecipeDialogProps = {
  /** The recipe being edited; leave out to add a new one. */
  recipe?: Recipe;
  /** Every household recipe, archived ones included, for suggestions and the duplicate-name check. */
  recipes: readonly Recipe[];
  /** False while changes cannot be saved, for example offline. The form still keeps a draft. */
  canSave: boolean;
  onUploadPhoto: (photo: File) => Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  onSubmit: (form: RecipeForm) => Promise<EditResult>;
  onArchive?: () => Promise<EditResult>;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/** The longer free-text fields, which differ only in their label, size, and which part of the form they edit. */
const textAreas = [
  { field: "ingredients", label: "Ingredients", optional: "optional, one per line", rows: 4 },
  { field: "instructions", label: "Instructions", optional: "optional", rows: 5 },
  { field: "notes", label: "Notes", optional: "optional", rows: 2 },
] as const;

/**
 * Adds or edits one recipe. Mount it only while it should be open. Nothing reaches the
 * household until the form is submitted; what has been typed is kept on this device as a
 * draft until it is saved or discarded, so closing or reloading does not lose it.
 */
export function RecipeDialog({ recipe, recipes, canSave, onUploadPhoto, onSubmit, onArchive, onClose, onCloseAutoFocus }: RecipeDialogProps) {
  const others = useMemo(() => recipes.filter((entry) => entry.id !== recipe?.id), [recipe, recipes]);
  const cuisines = useMemo(() => knownCuisines(recipes), [recipes]);
  const people = useMemo(() => knownPeople(recipes), [recipes]);
  const state = useRecipeForm({ recipe, others, canSave, onUploadPhoto, onSubmit, onArchive, onDone: onClose });
  const { form, fieldErrors, errors, saving, refusals, change } = state;
  const formElement = useRef<HTMLFormElement>(null);

  // After a refused submit, take the reader to the first field that needs attention.
  useEffect(() => {
    if (refusals > 0) formElement.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
  }, [refusals]);

  return (
    <DialogShell
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      title={recipe ? "Edit recipe" : "Add recipe"}
      description={recipe ? recipe.name : "Only a name is needed. Add the rest now or later."}
      closeLabel="Close recipe form"
      busy={saving}
      // A stray tap beside a long form should not close it.
      modal
    >
      <form
        ref={formElement}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void state.submit();
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <DialogBody className="space-y-5">
          {state.showsRestoredDraft && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#fbe9d2] px-4 py-3 text-sm text-[#6b3a0d]">
              <p className="min-w-0 flex-1 text-pretty">
                This is your unsaved draft from earlier.{recipe ? " The saved recipe changes only when you save." : ""}
              </p>
              <AppButton
                tone="ghost"
                size="sm"
                disabled={saving}
                onClick={state.discardDraft}
                className="font-bold text-[#6b3a0d] hover:bg-[#f3d6ad] hover:text-[#6b3a0d]"
              >
                Discard draft
              </AppButton>
            </div>
          )}

          <FormField label="Recipe name" error={fieldErrors.name}>
            {(control) => (
              <input
                {...control}
                value={form.name}
                maxLength={LIMITS.name}
                disabled={saving}
                autoComplete="off"
                enterKeyHint="next"
                placeholder="e.g. Vegetable curry"
                onChange={(event) => change({ name: event.target.value })}
              />
            )}
          </FormField>

          <DifficultyField value={form.difficulty} disabled={saving} onChange={(difficulty) => change({ difficulty })} />
          <CuisineField
            value={form.cuisine}
            known={cuisines}
            error={fieldErrors.cuisine}
            disabled={saving}
            onChange={(cuisine) => change({ cuisine })}
          />
          <DislikedByField value={form.dislikedBy} known={people} disabled={saving} onChange={(dislikedBy) => change({ dislikedBy })} />
          <PhotoField
            image={state.shownImage}
            pending={state.photo !== null}
            disabled={saving}
            onChoose={state.choosePhoto}
            onRemove={state.removePhoto}
          />

          <FormField label="Link to the recipe" optional="optional" error={fieldErrors.sourceUrl}>
            {(control) => (
              <input
                {...control}
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                value={form.sourceUrl}
                maxLength={LIMITS.sourceUrl}
                disabled={saving}
                placeholder="https://"
                onChange={(event) => change({ sourceUrl: event.target.value })}
              />
            )}
          </FormField>

          {textAreas.map(({ field, label, optional, rows }) => (
            <FormField key={field} label={label} optional={optional} error={fieldErrors[field]}>
              {(control) => (
                <textarea
                  {...control}
                  rows={rows}
                  value={form[field]}
                  disabled={saving}
                  onChange={(event) => change({ [field]: event.target.value })}
                />
              )}
            </FormField>
          ))}

          <FormField label="Season" optional="optional">
            {(control) => (
              <input
                {...control}
                value={form.seasonal}
                maxLength={LIMITS.seasonal}
                disabled={saving}
                autoComplete="off"
                placeholder="e.g. Sept–Mar"
                onChange={(event) => change({ seasonal: event.target.value })}
              />
            )}
          </FormField>

          {recipe && onArchive && (
            <div className="rounded-2xl border border-[#ead7d2] p-4">
              <p className="text-pretty text-sm text-[#765d68]">
                Archiving takes this recipe out of suggestions and the list of meals. Past dinners that used it are
                kept, and it can be restored from All meals.
              </p>
              <AppButton tone="danger" size="md" disabled={saving || !canSave} onClick={() => void state.archive()} className="mt-2 px-3">
                <Archive aria-hidden="true" />
                Archive recipe
              </AppButton>
            </div>
          )}
        </DialogBody>

        <div className="space-y-3 border-t border-[#ead7d2] px-5 py-4 sm:px-8">
          {errors.length > 0 && (
            <ul role="alert" className="space-y-1 rounded-xl bg-[#fbe9e7] px-4 py-3 text-sm font-medium text-[#8a2333]">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          )}
          {(!canSave || !state.draftKept) && (
            <p role="status" className="text-pretty text-sm text-[#765d68]">
              {canSave
                ? "This device could not keep a draft. Save before closing the form."
                : `Changes cannot be saved right now. ${state.draftKept ? "What you type is kept on this device as a draft." : "Keep this form open so nothing is lost."}`}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AppButton tone="ghost" disabled={saving} onClick={onClose}>
              Close
            </AppButton>
            <AppButton type="submit" disabled={saving || !canSave} className="px-6">
              {saving ? "Saving…" : recipe ? "Save changes" : "Save recipe"}
            </AppButton>
          </div>
        </div>
      </form>
    </DialogShell>
  );
}
