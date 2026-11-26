import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const tones = {
  /** The main action of a screen or form. */
  primary: { variant: "default", className: "bg-[#8d4050] font-bold text-white hover:bg-[#753344]" },
  /** A secondary action with a visible edge. */
  outline: {
    variant: "outline",
    className: "border-[#d7bbb4] bg-white font-bold text-[#8d4050] hover:bg-[#f7eee8] hover:text-[#753344]",
  },
  /** A quiet action such as Cancel or Close. */
  ghost: { variant: "ghost", className: "font-semibold text-[#573344] hover:bg-[#f1e3dc]" },
  /** A quiet action that still reads as a link to something useful. */
  accent: { variant: "ghost", className: "font-bold text-[#8d4050] hover:bg-[#f1e3dc] hover:text-[#753344]" },
  /** A quiet action that removes something. */
  danger: { variant: "ghost", className: "font-bold text-[#8a2333] hover:bg-[#fbe9e7] hover:text-[#8a2333]" },
} as const;

const sizes = {
  lg: "h-12 rounded-2xl px-5 text-base",
  md: "h-11 rounded-xl px-4 text-sm",
  sm: "h-10 rounded-xl px-3 text-sm",
  /** A square touch target holding only an icon; give it an `aria-label`. */
  icon: "size-11 shrink-0 rounded-xl",
} as const;

type AppButtonProps = Omit<ComponentProps<typeof Button>, "variant" | "size"> & {
  tone?: keyof typeof tones;
  size?: keyof typeof sizes;
};

/** The app's buttons: one place for its colors, heights, and corner radii. `className` can adjust a single use. */
export function AppButton({ tone = "primary", size = "lg", type = "button", className, ...props }: AppButtonProps) {
  return (
    <Button
      type={type}
      variant={tones[tone].variant}
      size={size === "icon" ? "icon" : "default"}
      className={cn(sizes[size], tones[tone].className, className)}
      {...props}
    />
  );
}
