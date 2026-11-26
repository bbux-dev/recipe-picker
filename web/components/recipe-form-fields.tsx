import { useId, useState } from "react";
import { Check, ImagePlus, Trash2 } from "lucide-react";
import { difficulties, type Difficulty } from "@shared/types.ts";
import { LIMITS } from "@shared/validation.ts";
import { AppButton } from "@/components/shared/app-button";
import { FormField, inputClass, labelClass } from "@/components/shared/fields";
import { RecipeThumb } from "@/components/shared/notes";
import { ToggleChip } from "@/components/shared/toggle-chips";

const legendClass = `${labelClass} mb-2 block`;
const optionalClass = "font-normal text-[#765d68]";

const difficultyOptions = {
  easy: { title: "Easy", detail: "Quick weeknight" },
  medium: { title: "Medium", detail: "Some cooking" },
  hard: { title: "Hard", detail: "Weekend energy" },
} as const;

type DifficultyFieldProps = { value: Difficulty; disabled: boolean; onChange: (value: Difficulty) => void };

export function DifficultyField({ value, disabled, onChange }: DifficultyFieldProps) {
  return (
    <fieldset>
      <legend className={legendClass}>Difficulty</legend>
      <div className="grid grid-cols-3 gap-2">
        {difficulties.map((difficulty) => (
          <ToggleChip
            key={difficulty}
            pressed={value === difficulty}
            disabled={disabled}
            onClick={() => onChange(difficulty)}
            className="rounded-2xl px-2 py-2.5 text-center font-normal"
          >
            <span className="block text-sm font-bold">{difficultyOptions[difficulty].title}</span>
            <span className="block text-xs opacity-80">{difficultyOptions[difficulty].detail}</span>
          </ToggleChip>
        ))}
      </div>
    </fieldset>
  );
}

type CuisineFieldProps = {
  value: string;
  /** Cuisines already used by the household's recipes. */
  known: string[];
  error?: string;
  disabled: boolean;
  onChange: (value: string) => void;
};

export function CuisineField({ value, known, error, disabled, onChange }: CuisineFieldProps) {
  return (
    <fieldset>
      <legend className={legendClass}>Cuisine</legend>
      {known.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {known.map((cuisine) => (
            <ToggleChip key={cuisine} shape="pill" pressed={value === cuisine} disabled={disabled} onClick={() => onChange(cuisine)}>
              {cuisine}
            </ToggleChip>
          ))}
        </div>
      )}
      <FormField label={<span className="font-normal text-[#765d68]">Or enter another cuisine</span>} error={error}>
        {(control) => (
          <input
            {...control}
            value={value}
            maxLength={LIMITS.cuisine}
            disabled={disabled}
            autoComplete="off"
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </FormField>
    </fieldset>
  );
}

type DislikedByFieldProps = {
  value: string[];
  /** People already named on the household's recipes. */
  known: string[];
  disabled: boolean;
  onChange: (value: string[]) => void;
};

export function DislikedByField({ value, known, disabled, onChange }: DislikedByFieldProps) {
  const [newPerson, setNewPerson] = useState("");
  const inputId = useId();
  const people = [...new Set([...known, ...value])].sort((a, b) => a.localeCompare(b));

  const toggle = (person: string) =>
    onChange(value.includes(person) ? value.filter((name) => name !== person) : [...value, person]);

  function addPerson() {
    const person = newPerson.trim();
    if (!person) return;
    if (!value.some((name) => name.toLowerCase() === person.toLowerCase())) onChange([...value, person]);
    setNewPerson("");
  }

  return (
    <fieldset>
      <legend className={legendClass}>
        Who isn&apos;t a fan? <span className={optionalClass}>(optional)</span>
      </legend>
      {people.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {people.map((person) => (
            <ToggleChip key={person} shape="pill" pressed={value.includes(person)} disabled={disabled} onClick={() => toggle(person)}>
              {value.includes(person) && <Check aria-hidden="true" className="size-4" />}
              {person}
            </ToggleChip>
          ))}
        </div>
      )}
      {/* Not a form of its own: it sits inside the recipe form, so Enter is handled here. */}
      <div className="flex gap-2">
        <label htmlFor={inputId} className="sr-only">
          Add a person
        </label>
        <input
          id={inputId}
          value={newPerson}
          maxLength={LIMITS.person}
          disabled={disabled}
          autoComplete="off"
          placeholder="Add a person"
          onChange={(event) => setNewPerson(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            addPerson();
          }}
          className={inputClass}
        />
        <AppButton tone="outline" size="md" disabled={disabled || !newPerson.trim()} onClick={addPerson} className="h-auto">
          Add
        </AppButton>
      </div>
    </fieldset>
  );
}

type PhotoFieldProps = {
  /** The photo to show: a newly chosen one, else the saved one. */
  image: string | undefined;
  /** True when a newly chosen photo is waiting to be uploaded. */
  pending: boolean;
  disabled: boolean;
  onChoose: (file: File) => void;
  onRemove: () => void;
};

export function PhotoField({ image, pending, disabled, onChoose, onRemove }: PhotoFieldProps) {
  return (
    <div>
      <p className={legendClass}>
        Photo <span className={optionalClass}>(optional)</span>
      </p>
      <div className="flex items-center gap-4">
        {image ? (
          <img src={image} alt="Recipe photo" className="size-24 shrink-0 rounded-2xl bg-[#eaded5] object-cover" />
        ) : (
          <RecipeThumb image={undefined} className="size-24 rounded-2xl" iconClassName="size-8" />
        )}
        <div className="flex min-w-0 flex-col items-start gap-2">
          <label
            className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[#d7bbb4] bg-white px-4 text-sm font-bold text-[#8d4050] transition hover:bg-[#f7eee8] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-[#8d4050]/25 ${disabled ? "pointer-events-none opacity-60" : ""}`}
          >
            <ImagePlus aria-hidden="true" className="size-4" />
            {image ? "Replace photo" : "Choose a photo"}
            <input
              type="file"
              accept="image/*"
              disabled={disabled}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onChoose(file);
                // Choosing the same file again should still count as a choice.
                event.target.value = "";
              }}
            />
          </label>
          {image && (
            <AppButton tone="ghost" size="sm" disabled={disabled} onClick={onRemove}>
              <Trash2 aria-hidden="true" />
              Remove photo
            </AppButton>
          )}
          {pending && <p className="text-xs text-[#765d68]">The photo is uploaded when you save.</p>}
        </div>
      </div>
    </div>
  );
}
