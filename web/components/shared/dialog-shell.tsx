import type { ComponentProps, ReactNode } from "react";
import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import { AppButton } from "@/components/shared/app-button";
import { cn } from "@/lib/utils";

const widths = { md: "max-w-2xl", lg: "max-w-5xl", xl: "max-w-6xl" } as const;

type DialogShellProps = {
  /** Leave out for a dialog that is mounted only while it is open. */
  open?: boolean;
  /** Called when the dialog asks to close: the X, Escape, or a tap outside. */
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  title: ReactNode;
  description?: ReactNode;
  /** A small line above the title. */
  eyebrow?: ReactNode;
  /** Accessible name of the X button, such as "Close dinner history". */
  closeLabel: string;
  /** Controls shown under the title, such as search and filters. */
  toolbar?: ReactNode;
  /** `sheet` fills the height of the screen; `card` is a short dialog near the top. */
  layout?: "sheet" | "card";
  width?: keyof typeof widths;
  /** The dialog's largest titles, for the browsing dialogs opened from the menu. */
  prominent?: boolean;
  /** True while a save is running: the dialog cannot be dismissed. */
  busy?: boolean;
  /** Ignore taps outside the dialog, for long forms. */
  modal?: boolean;
  children: ReactNode;
};

/** The frame every dialog shares: backdrop, panel, title, description, and close button. */
export function DialogShell({
  open = true,
  onClose,
  onCloseAutoFocus,
  title,
  description,
  eyebrow,
  closeLabel,
  toolbar,
  layout = "sheet",
  width = "md",
  prominent = false,
  busy = false,
  modal = false,
  children,
}: DialogShellProps) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          onInteractOutside={modal ? (event) => event.preventDefault() : undefined}
          // Without a description, tell Radix so rather than leave a dangling reference.
          {...(description === undefined ? { "aria-describedby": undefined } : {})}
          className={cn(
            "fixed inset-x-3 z-50 mx-auto flex flex-col overflow-hidden rounded-[2rem] border border-white/60 bg-[#fffaf6] shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none",
            layout === "sheet" ? `bottom-3 top-3 sm:inset-x-6 sm:bottom-6 sm:top-6 ${widths[width]}` : "top-[8vh] max-h-[84vh] max-w-md",
          )}
        >
          <div className="border-b border-[#ead7d2] px-5 py-5 sm:px-8">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                {eyebrow && <p className="mb-1 text-xs font-bold uppercase tracking-[0.1em] text-[#a2545f]">{eyebrow}</p>}
                <Dialog.Title
                  className={cn(
                    "text-pretty font-serif text-3xl font-semibold tracking-[-0.035em] text-[#321827]",
                    prominent && "sm:text-4xl",
                  )}
                >
                  {title}
                </Dialog.Title>
                {description !== undefined && (
                  <Dialog.Description className={cn("mt-1 text-pretty text-sm text-[#765d68]", prominent && "sm:text-base")}>
                    {description}
                  </Dialog.Description>
                )}
              </div>
              <Dialog.Close asChild>
                <AppButton tone="ghost" size="icon" aria-label={closeLabel} disabled={busy} className="rounded-2xl">
                  <X aria-hidden="true" className="size-5" />
                </AppButton>
              </Dialog.Close>
            </div>
            {toolbar && <div className="mt-4">{toolbar}</div>}
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The scrolling middle of a dialog. */
export function DialogBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex-1 overflow-y-auto p-5 sm:px-8", className)} {...props} />;
}

/** Actions pinned to the bottom of a dialog: stacked on a phone, in a row on wider screens. */
export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col-reverse gap-2 border-t border-[#ead7d2] px-5 py-4 sm:flex-row sm:justify-end sm:px-8", className)}
      {...props}
    />
  );
}
