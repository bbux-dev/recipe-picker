import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

const base =
  "border border-[#d7bbb4] bg-white text-sm font-semibold text-[#573344] outline-none transition hover:bg-[#f7eee8] focus-visible:ring-[3px] focus-visible:ring-[#8d4050]/25 disabled:opacity-60 aria-pressed:border-[#8d4050] aria-pressed:bg-[#8d4050] aria-pressed:text-white";
const shapes = {
  /** A squared choice among a few, such as a filter. */
  box: "min-h-11 rounded-xl px-3 text-left",
  /** A rounded tag picked from many, such as a cuisine. */
  pill: "inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5",
} as const;

type ToggleChipProps = Omit<ComponentProps<"button">, "type"> & {
  pressed: boolean;
  shape?: keyof typeof shapes;
};

/** A button that shows whether it is chosen. */
export function ToggleChip({ pressed, shape = "box", className, ...props }: ToggleChipProps) {
  return <button type="button" aria-pressed={pressed} className={cn(base, shapes[shape], className)} {...props} />;
}

type ChoiceChipsProps<Value extends string | number> = {
  /** Names the group for assistive technology. */
  label: string;
  /** Shown above the choices when given. */
  heading?: ReactNode;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  className?: string;
  chipClassName?: string;
};

/** One choice from a short list, shown as a row of chips. */
export function ChoiceChips<Value extends string | number>({
  label,
  heading,
  options,
  value,
  onChange,
  className,
  chipClassName,
}: ChoiceChipsProps<Value>) {
  return (
    <div role="group" aria-label={label}>
      {heading && <p className="mb-1.5 text-xs font-bold uppercase tracking-[0.12em] text-[#9b4e5b]">{heading}</p>}
      <div className={cn("flex flex-wrap gap-1.5", className)}>
        {options.map((option) => (
          <ToggleChip
            key={option.value}
            pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={chipClassName}
          >
            {option.label}
          </ToggleChip>
        ))}
      </div>
    </div>
  );
}
