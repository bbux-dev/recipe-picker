import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Archive, Check, ImagePlus, Trash2, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { difficulties, type Recipe } from "@shared/types.ts";
import { LIMITS } from "@shared/validation.ts";
import { Button } from "@/components/ui/button";
import { errorListClass, fieldClass, fieldErrorClass, labelClass, optionalClass } from "@/components/ui/form-styles";
import { createRecipeDraftStorage } from "@/lib/recipe-draft";
import {
  checkRecipeForm,
  EMPTY_RECIPE_FORM,
  formFromRecipe,
  knownCuisines,
  knownPeople,
  sameRecipeForm,
  type RecipeForm,
  type RecipeFormErrors,
} from "@/lib/recipes";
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

const difficultyOptions = {
  easy: { title: "Easy", detail: "Quick weeknight" },
  medium: { title: "Medium", detail: "Some cooking" },
  hard: { title: "Hard", detail: "Weekend energy" },
} as const;

const chipClass =
  "inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#d7bbb4] bg-white px-3.5 text-sm font-semibold text-[#573344] outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 disabled:opacity-60 aria-pressed:border-[#8d4050] aria-pressed:bg-[#8d4050] aria-pressed:text-white";
const legendClass = `${labelClass} mb-2 block`;

/**
 * Adds or edits one recipe. Mount it only while it should be open. Nothing reaches the
 * household until the form is submitted; what has been typed is kept on this device as a
 * draft until it is saved or discarded, so closing or reloading does not lose it.
 */
export function RecipeDialog({
  recipe,
  recipes,
  canSave,
  onUploadPhoto,
  onSubmit,
  onArchive,
  onClose,
  onCloseAutoFocus,
}: RecipeDialogProps) {
  const target = recipe?.id ?? "new";
  const drafts = useMemo(() => createRecipeDraftStorage(), []);
  const [initial] = useState<RecipeForm>(() => (recipe ? formFromRecipe(recipe) : EMPTY_RECIPE_FORM));
  const [restoredDraft] = useState(() => {
    const draft = drafts.read(target);
    return draft && !sameRecipeForm(draft, initial) ? draft : null;
  });

  const [form, setForm] = useState<RecipeForm>(restoredDraft ?? initial);
  const [showRestored, setShowRestored] = useState(restoredDraft !== null);
  const [draftKept, setDraftKept] = useState(true);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [newPerson, setNewPerson] = useState("");
  const [fieldErrors, setFieldErrors] = useState<RecipeFormErrors>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(0);
  const formElement = useRef<HTMLFormElement>(null);
  const previewUrl = useRef<string | null>(null);
  const id = useId();

  const others = useMemo(() => recipes.filter((entry) => entry.id !== recipe?.id), [recipe, recipes]);
  const cuisines = useMemo(() => knownCuisines(recipes), [recipes]);
  const people = useMemo(
    () => [...new Set([...knownPeople(recipes), ...form.dislikedBy])].sort((a, b) => a.localeCompare(b)),
    [form.dislikedBy, recipes],
  );

  useEffect(() => () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
  }, []);

  // After a refused submit, take the reader to the first field that needs attention.
  useEffect(() => {
    if (refused > 0) formElement.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
  }, [refused]);

  function keepDraft(next: RecipeForm) {
    if (sameRecipeForm(next, initial)) drafts.clear();
    else setDraftKept(drafts.write(target, next));
  }

  function patch(change: Partial<RecipeForm>) {
    const next = { ...form, ...change };
    setForm(next);
    keepDraft(next);
  }

  function showPhoto(file: File | null) {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = file ? URL.createObjectURL(file) : null;
    setPreview(previewUrl.current);
    setPhoto(file);
  }

  function toggleDislike(person: string) {
    patch({
      dislikedBy: form.dislikedBy.includes(person)
        ? form.dislikedBy.filter((name) => name !== person)
        : [...form.dislikedBy, person],
    });
  }

  function addPerson() {
    const person = newPerson.trim();
    if (!person) return;
    if (!form.dislikedBy.some((name) => name.toLowerCase() === person.toLowerCase())) {
      patch({ dislikedBy: [...form.dislikedBy, person] });
    }
    setNewPerson("");
  }

  function discardDraft() {
    drafts.clear();
    setForm(initial);
    showPhoto(null);
    setShowRestored(false);
    setFieldErrors({});
    setErrors([]);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving || !canSave) return;

    const problems = checkRecipeForm(form, others);
    setFieldErrors(problems);
    setErrors([]);
    if (Object.keys(problems).length > 0) return setRefused((count) => count + 1);

    setSaving(true);
    let next = form;
    if (photo) {
      const upload = await onUploadPhoto(photo);
      if (!upload.ok) {
        setErrors([upload.error]);
        return setSaving(false);
      }
      // Keep the uploaded path so a second attempt at saving does not upload the photo again.
      next = { ...form, image: upload.path };
      setForm(next);
      setPhoto(null);
      keepDraft(next);
    }

    const result = await onSubmit(next);
    // An unconfirmed save stays in this device's pending changes, where the save status offers a retry.
    if (result.ok || result.reason === "unsaved") {
      drafts.clear();
      return onClose();
    }
    setErrors(result.errors);
    setSaving(false);
  }

  async function handleArchive() {
    if (!onArchive || saving) return;
    setSaving(true);
    setErrors([]);
    const result = await onArchive();
    if (result.ok || result.reason === "unsaved") {
      drafts.clear();
      return onClose();
    }
    setErrors(result.errors);
    setSaving(false);
  }

  const shownImage = preview ?? form.image;
  const describe = (field: keyof RecipeFormErrors) => (fieldErrors[field] ? `${id}-${field}-error` : undefined);
  const fieldError = (field: keyof RecipeFormErrors) =>
    fieldErrors[field] && (
      <p id={`${id}-${field}-error`} role="alert" className={fieldErrorClass}>
        {fieldErrors[field]}
      </p>
    );

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !saving && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          // A stray tap beside a long form should not close it.
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed inset-x-3 bottom-3 top-3 z-50 mx-auto flex max-w-2xl flex-col overflow-hidden rounded-[2rem] border border-white/60 bg-[#fffaf6] shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none sm:inset-x-6 sm:bottom-6 sm:top-6"
        >
          <div className="flex items-start justify-between gap-4 border-b border-[#ead7d2] px-5 py-4 sm:px-8 sm:py-5">
            <div className="min-w-0">
              <Dialog.Title className="font-serif text-2xl font-semibold tracking-[-0.03em] text-[#321827] sm:text-3xl">
                {recipe ? "Edit recipe" : "Add recipe"}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-pretty text-sm text-[#765d68]">
                {recipe ? recipe.name : "Only a name is needed. Add the rest now or later."}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close recipe form"
                disabled={saving}
                className="size-11 shrink-0 rounded-2xl text-[#573344] hover:bg-[#f1e3dc]"
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </Dialog.Close>
          </div>

          <form ref={formElement} onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-8">
              {showRestored && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#fbe9d2] px-4 py-3 text-sm text-[#6b3a0d]">
                  <p className="min-w-0 flex-1 text-pretty">
                    This is your unsaved draft from earlier.{recipe ? " The saved recipe changes only when you save." : ""}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={saving}
                    onClick={discardDraft}
                    className="h-10 rounded-xl px-3 font-bold text-[#6b3a0d] hover:bg-[#f3d6ad] hover:text-[#6b3a0d]"
                  >
                    Discard draft
                  </Button>
                </div>
              )}

              <div>
                <label htmlFor={`${id}-name`} className={labelClass}>
                  Recipe name
                </label>
                <input
                  id={`${id}-name`}
                  value={form.name}
                  maxLength={LIMITS.name}
                  disabled={saving}
                  autoComplete="off"
                  enterKeyHint="next"
                  placeholder="e.g. Vegetable curry"
                  aria-invalid={fieldErrors.name ? true : undefined}
                  aria-describedby={describe("name")}
                  onChange={(event) => patch({ name: event.target.value })}
                  className={fieldClass}
                />
                {fieldError("name")}
              </div>

              <fieldset>
                <legend className={legendClass}>Difficulty</legend>
                <div className="grid grid-cols-3 gap-2">
                  {difficulties.map((difficulty) => (
                    <button
                      key={difficulty}
                      type="button"
                      disabled={saving}
                      aria-pressed={form.difficulty === difficulty}
                      onClick={() => patch({ difficulty })}
                      className="rounded-2xl border border-[#d7bbb4] bg-white px-2 py-2.5 text-center text-[#573344] outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 disabled:opacity-60 aria-pressed:border-[#8d4050] aria-pressed:bg-[#8d4050] aria-pressed:text-white"
                    >
                      <span className="block text-sm font-bold">{difficultyOptions[difficulty].title}</span>
                      <span className="block text-xs opacity-80">{difficultyOptions[difficulty].detail}</span>
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className={legendClass}>Cuisine</legend>
                {cuisines.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {cuisines.map((cuisine) => (
                      <button
                        key={cuisine}
                        type="button"
                        disabled={saving}
                        aria-pressed={form.cuisine === cuisine}
                        onClick={() => patch({ cuisine })}
                        className={chipClass}
                      >
                        {cuisine}
                      </button>
                    ))}
                  </div>
                )}
                <label htmlFor={`${id}-cuisine`} className="text-sm text-[#765d68]">
                  Or enter another cuisine
                </label>
                <input
                  id={`${id}-cuisine`}
                  value={form.cuisine}
                  maxLength={LIMITS.cuisine}
                  disabled={saving}
                  autoComplete="off"
                  aria-invalid={fieldErrors.cuisine ? true : undefined}
                  aria-describedby={describe("cuisine")}
                  onChange={(event) => patch({ cuisine: event.target.value })}
                  className={fieldClass}
                />
                {fieldError("cuisine")}
              </fieldset>

              <fieldset>
                <legend className={legendClass}>
                  Who isn&apos;t a fan? <span className={optionalClass}>(optional)</span>
                </legend>
                {people.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {people.map((person) => (
                      <button
                        key={person}
                        type="button"
                        disabled={saving}
                        aria-pressed={form.dislikedBy.includes(person)}
                        onClick={() => toggleDislike(person)}
                        className={chipClass}
                      >
                        {form.dislikedBy.includes(person) && <Check aria-hidden="true" className="size-4" />}
                        {person}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <label htmlFor={`${id}-person`} className="sr-only">
                    Add a person
                  </label>
                  <input
                    id={`${id}-person`}
                    value={newPerson}
                    maxLength={LIMITS.person}
                    disabled={saving}
                    autoComplete="off"
                    placeholder="Add a person"
                    onChange={(event) => setNewPerson(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      event.preventDefault();
                      addPerson();
                    }}
                    className={`${fieldClass} mt-0`}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving || !newPerson.trim()}
                    onClick={addPerson}
                    className="h-auto rounded-xl border-[#d7bbb4] bg-white px-4 font-bold text-[#8d4050] hover:bg-[#f7eee8] hover:text-[#753344]"
                  >
                    Add
                  </Button>
                </div>
              </fieldset>

              <div>
                <p className={legendClass}>
                  Photo <span className={optionalClass}>(optional)</span>
                </p>
                <div className="flex items-center gap-4">
                  {shownImage ? (
                    <img src={shownImage} alt="Recipe photo" className="size-24 shrink-0 rounded-2xl bg-[#eaded5] object-cover" />
                  ) : (
                    <span className="grid size-24 shrink-0 place-items-center rounded-2xl bg-[#eaded5] text-[#b89a92]">
                      <ImagePlus aria-hidden="true" className="size-8" />
                    </span>
                  )}
                  <div className="flex min-w-0 flex-col items-start gap-2">
                    <label
                      className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[#d7bbb4] bg-white px-4 text-sm font-bold text-[#8d4050] transition hover:bg-[#f7eee8] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-[#8d4050]/25 ${saving ? "pointer-events-none opacity-60" : ""}`}
                    >
                      <ImagePlus aria-hidden="true" className="size-4" />
                      {shownImage ? "Replace photo" : "Choose a photo"}
                      <input
                        type="file"
                        accept="image/*"
                        disabled={saving}
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) showPhoto(file);
                          event.target.value = "";
                        }}
                      />
                    </label>
                    {shownImage && (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={saving}
                        onClick={() => {
                          showPhoto(null);
                          patch({ image: undefined });
                        }}
                        className="h-10 rounded-xl px-3 text-sm font-semibold text-[#573344] hover:bg-[#f1e3dc]"
                      >
                        <Trash2 aria-hidden="true" />
                        Remove photo
                      </Button>
                    )}
                    {photo && <p className="text-xs text-[#765d68]">The photo is uploaded when you save.</p>}
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor={`${id}-sourceUrl`} className={labelClass}>
                  Link to the recipe <span className={optionalClass}>(optional)</span>
                </label>
                <input
                  id={`${id}-sourceUrl`}
                  type="url"
                  inputMode="url"
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.sourceUrl}
                  maxLength={LIMITS.sourceUrl}
                  disabled={saving}
                  placeholder="https://"
                  aria-invalid={fieldErrors.sourceUrl ? true : undefined}
                  aria-describedby={describe("sourceUrl")}
                  onChange={(event) => patch({ sourceUrl: event.target.value })}
                  className={fieldClass}
                />
                {fieldError("sourceUrl")}
              </div>

              <div>
                <label htmlFor={`${id}-ingredients`} className={labelClass}>
                  Ingredients <span className={optionalClass}>(optional, one per line)</span>
                </label>
                <textarea
                  id={`${id}-ingredients`}
                  rows={4}
                  value={form.ingredients}
                  disabled={saving}
                  aria-invalid={fieldErrors.ingredients ? true : undefined}
                  aria-describedby={describe("ingredients")}
                  onChange={(event) => patch({ ingredients: event.target.value })}
                  className={fieldClass}
                />
                {fieldError("ingredients")}
              </div>

              <div>
                <label htmlFor={`${id}-instructions`} className={labelClass}>
                  Instructions <span className={optionalClass}>(optional)</span>
                </label>
                <textarea
                  id={`${id}-instructions`}
                  rows={5}
                  value={form.instructions}
                  disabled={saving}
                  aria-invalid={fieldErrors.instructions ? true : undefined}
                  aria-describedby={describe("instructions")}
                  onChange={(event) => patch({ instructions: event.target.value })}
                  className={fieldClass}
                />
                {fieldError("instructions")}
              </div>

              <div>
                <label htmlFor={`${id}-notes`} className={labelClass}>
                  Notes <span className={optionalClass}>(optional)</span>
                </label>
                <textarea
                  id={`${id}-notes`}
                  rows={2}
                  value={form.notes}
                  disabled={saving}
                  aria-invalid={fieldErrors.notes ? true : undefined}
                  aria-describedby={describe("notes")}
                  onChange={(event) => patch({ notes: event.target.value })}
                  className={fieldClass}
                />
                {fieldError("notes")}
              </div>

              <div>
                <label htmlFor={`${id}-seasonal`} className={labelClass}>
                  Season <span className={optionalClass}>(optional)</span>
                </label>
                <input
                  id={`${id}-seasonal`}
                  value={form.seasonal}
                  maxLength={LIMITS.seasonal}
                  disabled={saving}
                  autoComplete="off"
                  placeholder="e.g. Sept–Mar"
                  onChange={(event) => patch({ seasonal: event.target.value })}
                  className={fieldClass}
                />
              </div>

              {recipe && onArchive && (
                <div className="rounded-2xl border border-[#ead7d2] p-4">
                  <p className="text-pretty text-sm text-[#765d68]">
                    Archiving takes this recipe out of suggestions and the list of meals. Its cooking history is kept,
                    and it can be restored from All meals.
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={saving || !canSave}
                    onClick={() => void handleArchive()}
                    className="mt-2 h-11 rounded-xl px-3 font-bold text-[#8a2333] hover:bg-[#fbe9e7] hover:text-[#8a2333]"
                  >
                    <Archive aria-hidden="true" />
                    Archive recipe
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-3 border-t border-[#ead7d2] px-5 py-4 sm:px-8">
              {errors.length > 0 && (
                <ul role="alert" className={errorListClass}>
                  {errors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              )}
              {!canSave && (
                <p role="status" className="text-pretty text-sm text-[#765d68]">
                  Changes cannot be saved right now.{" "}
                  {draftKept ? "What you type is kept on this device as a draft." : "Keep this form open so nothing is lost."}
                </p>
              )}
              {canSave && !draftKept && (
                <p role="status" className="text-pretty text-sm text-[#765d68]">
                  This device could not keep a draft. Save before closing the form.
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={saving}
                  onClick={onClose}
                  className="h-12 rounded-2xl px-5 text-base font-semibold text-[#573344] hover:bg-[#f1e3dc]"
                >
                  Close
                </Button>
                <Button
                  type="submit"
                  disabled={saving || !canSave}
                  className="h-12 rounded-2xl bg-[#8d4050] px-6 text-base font-bold text-white hover:bg-[#753344]"
                >
                  {saving ? "Saving…" : recipe ? "Save changes" : "Save recipe"}
                </Button>
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
