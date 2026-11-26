import { useId, useState, type FormEvent } from "react";
import { Trash2, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { LIMITS } from "@shared/validation.ts";
import { Button } from "@/components/ui/button";
import { useHouseholdClient, useHouseholdState } from "@/lib/household-context";
import { addPlace, removePlace } from "@/lib/week-plan";

type PlacesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/** The household's list of places to eat out, offered when a dinner out is planned. */
export function PlacesDialog({ open, onOpenChange, onCloseAutoFocus }: PlacesDialogProps) {
  const client = useHouseholdClient();
  const { store, offline, save } = useHouseholdState();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const places = store?.places ?? [];
  const canSave = !offline && save !== "conflict";
  const duplicate = places.some((place) => place.toLowerCase() === name.trim().toLowerCase());

  async function run(change: Parameters<typeof client.update>[0]) {
    setError(null);
    const result = await client.update(change);
    // An unconfirmed save stays pending on this device; the save status explains and offers a retry.
    if (!result.ok && result.reason !== "unsaved") setError(result.errors[0] ?? "That change could not be made.");
  }

  function handleAdd(event: FormEvent) {
    event.preventDefault();
    const place = name.trim();
    if (!place || duplicate) return;
    setName("");
    void run((current) => addPlace(current, place));
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed inset-x-3 top-[8vh] z-50 mx-auto flex max-h-[84vh] max-w-md flex-col overflow-hidden rounded-[2rem] border border-white/60 bg-[#fffaf6] shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none"
        >
          <div className="flex items-start justify-between gap-5 border-b border-[#ead7d2] px-5 py-5 sm:px-7">
            <div>
              <Dialog.Title className="font-serif text-3xl font-semibold tracking-[-0.035em] text-[#321827]">
                Places we eat out
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-[#765d68]">
                Offered when you plan a dinner out.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close places"
                className="size-11 shrink-0 rounded-2xl text-[#573344] hover:bg-[#f1e3dc]"
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:px-7">
            <form onSubmit={handleAdd} className="flex items-end gap-2">
              <div className="flex-1">
                <label htmlFor={inputId} className="text-sm font-semibold text-[#573344]">
                  Add a place
                </label>
                <input
                  id={inputId}
                  value={name}
                  maxLength={LIMITS.place}
                  autoComplete="off"
                  autoCapitalize="words"
                  enterKeyHint="done"
                  placeholder="Andy's Sushi"
                  onChange={(event) => setName(event.target.value)}
                  className="mt-1.5 h-11 w-full rounded-xl border border-[#d7bbb4] bg-white px-3 text-base text-[#321827] outline-none focus-visible:border-[#8d4050] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25"
                />
              </div>
              <Button
                type="submit"
                disabled={!canSave || !name.trim() || duplicate}
                className="h-11 rounded-xl bg-[#8d4050] px-4 text-sm font-bold text-white hover:bg-[#753344]"
              >
                Add
              </Button>
            </form>
            <div aria-live="polite" className="empty:hidden">
              {duplicate && <p className="text-sm text-[#765d68]">That place is already on the list.</p>}
              {error && (
                <p role="alert" className="rounded-xl bg-[#fbe9e7] px-4 py-3 text-sm font-medium text-[#8a2333]">
                  {error}
                </p>
              )}
            </div>

            {places.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[#d7bbb4] px-5 py-8 text-center text-sm text-[#765d68]">
                No places yet. Add one here, or type one in when you plan a dinner out.
              </p>
            ) : (
              <ul className="space-y-2">
                {places.map((place) => (
                  <li key={place} className="flex items-center gap-3 rounded-2xl border border-[#ead7d2] bg-white p-2 pl-4">
                    <p className="min-w-0 flex-1 break-words font-serif text-lg font-semibold text-[#321827]">{place}</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={!canSave}
                      aria-label={`Remove ${place}`}
                      onClick={() => void run((current) => removePlace(current, place))}
                      className="size-11 shrink-0 rounded-xl text-[#8a2333] hover:bg-[#fbe9e7] hover:text-[#8a2333]"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {places.length > 0 && (
              <p className="text-xs text-[#765d68]">Removing a place does not change dinners already planned there.</p>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
