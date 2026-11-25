import { useId, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import { isCalendarDate } from "@shared/dates.ts";
import { LIMITS } from "@shared/validation.ts";
import { Button } from "@/components/ui/button";
import type { PreparationDetails } from "@/lib/history";
import type { EditResult } from "@/lib/store-client";

type CookedDialogProps = {
  title: string;
  recipeName: string;
  /** Today in the household calendar; also the latest date that may be recorded. */
  today: string;
  initial?: PreparationDetails;
  submitLabel: string;
  onSubmit: (details: PreparationDetails) => Promise<EditResult>;
  onClose: () => void;
};

const fieldClass =
  "mt-1.5 w-full rounded-xl border border-[#d7bbb4] bg-white px-3 py-2.5 text-base text-[#321827] outline-none focus-visible:border-[#8d4050] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 disabled:opacity-60";

/**
 * Records or corrects one cooking occurrence. Mount it only while it should be open: each mount
 * starts from `initial`, and nothing is saved unless the form is submitted.
 */
export function CookedDialog({ title, recipeName, today, initial, submitLabel, onSubmit, onClose }: CookedDialogProps) {
  const [preparedOn, setPreparedOn] = useState(initial?.preparedOn ?? today);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const dateId = useId();
  const notesId = useId();
  const dateErrorId = useId();

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!isCalendarDate(preparedOn)) return setDateError("Choose the date it was cooked.");
    if (preparedOn > today) return setDateError("Choose today or an earlier date.");

    setDateError(null);
    setErrors([]);
    setSaving(true);
    const result = await onSubmit({ preparedOn, notes });
    // An unconfirmed save keeps the record in this device's pending changes, where the save
    // status offers a retry. Staying open would invite a second, duplicate submission.
    if (result.ok || result.reason === "unsaved") return onClose();
    setErrors(result.errors);
    setSaving(false);
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !saving && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content className="fixed inset-x-3 top-[8vh] z-50 mx-auto max-h-[84vh] max-w-md overflow-y-auto rounded-[1.75rem] border border-white/60 bg-[#fffaf6] p-5 shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <Dialog.Title className="font-serif text-2xl font-semibold tracking-[-0.03em] text-[#321827]">
                {title}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-pretty text-base text-[#765d68]">{recipeName}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Cancel"
                disabled={saving}
                className="size-11 shrink-0 rounded-2xl text-[#573344] hover:bg-[#f1e3dc]"
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </Dialog.Close>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            <div>
              <label htmlFor={dateId} className="text-sm font-semibold text-[#573344]">
                Date cooked
              </label>
              <input
                id={dateId}
                type="date"
                required
                max={today}
                value={preparedOn}
                disabled={saving}
                aria-invalid={dateError ? true : undefined}
                aria-describedby={dateError ? dateErrorId : undefined}
                onChange={(event) => setPreparedOn(event.target.value)}
                className={fieldClass}
              />
              {dateError && (
                <p id={dateErrorId} role="alert" className="mt-1.5 text-sm font-medium text-[#a12b3c]">
                  {dateError}
                </p>
              )}
            </div>

            <div>
              <label htmlFor={notesId} className="text-sm font-semibold text-[#573344]">
                Notes <span className="font-normal text-[#765d68]">(optional)</span>
              </label>
              <textarea
                id={notesId}
                rows={3}
                maxLength={LIMITS.notes}
                value={notes}
                disabled={saving}
                onChange={(event) => setNotes(event.target.value)}
                className={fieldClass}
              />
            </div>

            {errors.length > 0 && (
              <ul role="alert" className="space-y-1 rounded-xl bg-[#fbe9e7] px-4 py-3 text-sm font-medium text-[#8a2333]">
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            )}

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={onClose}
                className="h-12 rounded-2xl px-5 text-base font-semibold text-[#573344] hover:bg-[#f1e3dc]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="h-12 rounded-2xl bg-[#8d4050] px-6 text-base font-bold text-white hover:bg-[#753344]"
              >
                {saving ? "Saving…" : submitLabel}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
