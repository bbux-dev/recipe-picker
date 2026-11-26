import type { ComponentProps } from "react";
import { UtensilsCrossed } from "lucide-react";
import { cn } from "@/lib/utils";

/** A problem the reader needs to know about, announced when it appears. */
export function ErrorNote({ className, ...props }: ComponentProps<"p">) {
  return <p role="alert" className={cn("rounded-xl bg-[#fbe9e7] px-4 py-3 text-sm font-medium text-[#8a2333]", className)} {...props} />;
}

/** Stands in for a list that has nothing in it yet. */
export function EmptyNote({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      className={cn("rounded-2xl border border-dashed border-[#d7bbb4] px-5 py-8 text-center text-sm text-[#765d68]", className)}
      {...props}
    />
  );
}

/** The small capitalized heading over a section of a dialog. */
export function SectionHeading({ className, ...props }: ComponentProps<"h3">) {
  return <h3 className={cn("text-xs font-bold uppercase tracking-[0.12em] text-[#9b4e5b]", className)} {...props} />;
}

type RecipeThumbProps = {
  image: string | undefined;
  /** Size and corner radius, such as `size-20 rounded-xl`. */
  className?: string;
  iconClassName?: string;
};

/** A recipe's photo, or a neutral placeholder of the same size when it has none. Decorative: the name is beside it. */
export function RecipeThumb({ image, className, iconClassName = "size-7" }: RecipeThumbProps) {
  return image ? (
    <img src={image} alt="" loading="lazy" className={cn("shrink-0 bg-[#eaded5] object-cover", className)} />
  ) : (
    <span className={cn("grid shrink-0 place-items-center bg-[#eaded5] text-[#b89a92]", className)}>
      <UtensilsCrossed aria-hidden="true" className={iconClassName} />
    </span>
  );
}
