import { useId, type ComponentProps, type ReactNode, type SyntheticEvent } from "react";
import { Search } from "lucide-react";
import { AppButton } from "@/components/shared/app-button";
import { cn } from "@/lib/utils";

/** Shared look for text inputs and textareas. */
export const inputClass =
  "w-full rounded-xl border border-[#d7bbb4] bg-white px-3 py-2.5 text-base text-[#321827] outline-none focus-visible:border-[#8d4050] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 disabled:opacity-60";
export const labelClass = "text-sm font-semibold text-[#573344]";

type ControlProps = { id: string; className: string; "aria-invalid"?: true; "aria-describedby"?: string };

type FormFieldProps = {
  label: ReactNode;
  /** Text after the label for fields that may be left empty, such as "optional". */
  optional?: string;
  /** Shown under the field, and announced, when the value needs fixing. */
  error?: string;
  /** Renders the input, textarea, or select, spreading the props it is given. */
  children: (control: ControlProps) => ReactNode;
};

/** A labelled form control with its validation message wired up for assistive technology. */
export function FormField({ label, optional, error, children }: FormFieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
        {optional && <span className="font-normal text-[#765d68]"> ({optional})</span>}
      </label>
      {children({
        id,
        className: `${inputClass} mt-1.5`,
        ...(error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {}),
      })}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm font-medium text-[#a12b3c]">
          {error}
        </p>
      )}
    </div>
  );
}

type SearchFieldProps = Omit<ComponentProps<"input">, "type" | "onChange" | "value"> & {
  /** Accessible name; the field shows only a magnifier and placeholder. */
  label: string;
  value: string;
  onChange: (value: string) => void;
};

export function SearchField({ label, value, onChange, className, ...props }: SearchFieldProps) {
  const id = useId();
  return (
    <div className={cn("relative flex-1", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#9b7f86]" />
      <input
        id={id}
        type="search"
        value={value}
        enterKeyHint="search"
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        className={cn(inputClass, "h-11 py-0 pl-9")}
        {...props}
      />
    </div>
  );
}

type AddFormProps = {
  label: string;
  placeholder?: string;
  submitLabel: string;
  maxLength: number;
  value: string;
  onChange: (value: string) => void;
  /** Called with the trimmed text, which is never empty. */
  onAdd: (value: string) => void;
  /** True when the text cannot be added as it stands, for example a repeat. */
  blocked?: boolean;
};

/** One line of text with a button beside it, for adding a name to a list. */
export function AddForm({ label, placeholder, submitLabel, maxLength, value, onChange, onAdd, blocked = false }: AddFormProps) {
  const id = useId();
  const text = value.trim();

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (text && !blocked) onAdd(text);
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-end gap-2">
      <div className="flex-1">
        <label htmlFor={id} className={labelClass}>
          {label}
        </label>
        <input
          id={id}
          value={value}
          maxLength={maxLength}
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="done"
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          className={cn(inputClass, "mt-1.5 h-11 py-0")}
        />
      </div>
      <AppButton type="submit" size="md" disabled={!text || blocked}>
        {submitLabel}
      </AppButton>
    </form>
  );
}
