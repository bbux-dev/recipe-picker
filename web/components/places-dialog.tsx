import { useState } from "react";
import { Trash2 } from "lucide-react";
import { LIMITS } from "@shared/validation.ts";
import { AppButton } from "@/components/shared/app-button";
import { DialogBody, DialogShell } from "@/components/shared/dialog-shell";
import { AddForm } from "@/components/shared/fields";
import { EmptyNote, ErrorNote } from "@/components/shared/notes";
import { useHouseholdEdit } from "@/hooks/use-household-edit";
import { useHouseholdState } from "@/lib/household-context";
import { addPlace, removePlace } from "@/lib/week-plan";

type PlacesDialogProps = {
  open: boolean;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/** The household's list of places to eat out, offered when a dinner out is planned. */
export function PlacesDialog({ open, onClose, onCloseAutoFocus }: PlacesDialogProps) {
  const { store } = useHouseholdState();
  const { canSave, error, edit } = useHouseholdEdit();
  const [name, setName] = useState("");
  const places = store?.places ?? [];
  const duplicate = places.some((place) => place.toLowerCase() === name.trim().toLowerCase());

  function handleAdd(place: string) {
    setName("");
    void edit((current) => addPlace(current, place));
  }

  return (
    <DialogShell
      open={open}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      layout="card"
      title="Places we eat out"
      description="Offered when you plan a dinner out."
      closeLabel="Close places"
    >
      <DialogBody className="space-y-4">
        <AddForm
          label="Add a place"
          placeholder="Andy's Sushi"
          submitLabel="Add"
          maxLength={LIMITS.place}
          value={name}
          onChange={setName}
          onAdd={handleAdd}
          blocked={!canSave || duplicate}
        />
        <div aria-live="polite" className="empty:hidden">
          {duplicate && <p className="text-sm text-[#765d68]">That place is already on the list.</p>}
          {error && <ErrorNote>{error}</ErrorNote>}
        </div>

        {places.length === 0 ? (
          <EmptyNote>No places yet. Add one here, or type one in when you plan a dinner out.</EmptyNote>
        ) : (
          <>
            <ul className="space-y-2">
              {places.map((place) => (
                <li key={place} className="flex items-center gap-3 rounded-2xl border border-[#ead7d2] bg-white p-2 pl-4">
                  <p className="min-w-0 flex-1 break-words font-serif text-lg font-semibold text-[#321827]">{place}</p>
                  <AppButton
                    tone="danger"
                    size="icon"
                    disabled={!canSave}
                    aria-label={`Remove ${place}`}
                    onClick={() => void edit((current) => removePlace(current, place))}
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </AppButton>
                </li>
              ))}
            </ul>
            <p className="text-xs text-[#765d68]">Removing a place does not change dinners already planned there.</p>
          </>
        )}
      </DialogBody>
    </DialogShell>
  );
}
