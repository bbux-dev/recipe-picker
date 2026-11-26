import { AlertDialog } from "radix-ui";
import { Button } from "@/components/ui/button";

type ClearDeviceDialogProps = {
  open: boolean;
  /** True when this device holds changes the household has not saved; clearing discards them. */
  hasUnsavedChanges: boolean;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/** Confirms removing the app's data from this device, for a shared or borrowed one. */
export function ClearDeviceDialog({
  open,
  hasUnsavedChanges,
  onConfirm,
  onOpenChange,
  onCloseAutoFocus,
}: ClearDeviceDialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-[#24121c]/55 backdrop-blur-sm" />
        <AlertDialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed inset-x-3 top-[12vh] z-50 mx-auto max-h-[80vh] max-w-md overflow-y-auto rounded-[1.75rem] border border-white/60 bg-[#fffaf6] p-5 shadow-[0_30px_100px_-25px_rgba(30,12,21,0.75)] outline-none sm:p-7"
        >
          <AlertDialog.Title className="font-serif text-2xl font-semibold tracking-[-0.03em] text-[#321827]">
            Clear this device&apos;s data?
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 space-y-2 text-pretty text-base text-[#6c5260]">
              <p>
                This removes the copy of your meals kept here for offline use, an unsaved plan for the week, and
                any unfinished recipe draft. Your household&apos;s recipes and saved plans are not changed.
              </p>
              <p>This browser stays signed in. On a shared device, close the browser afterwards.</p>
              {hasUnsavedChanges && (
                <p className="rounded-xl bg-[#fbe9e7] px-4 py-3 text-sm font-medium text-[#8a2333]">
                  Changes on this device have not been saved to the household. Clearing discards them.
                </p>
              )}
            </div>
          </AlertDialog.Description>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel asChild>
              <Button
                type="button"
                variant="ghost"
                className="h-12 rounded-2xl px-5 text-base font-semibold text-[#573344] hover:bg-[#f1e3dc]"
              >
                Cancel
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button
                type="button"
                onClick={onConfirm}
                className="h-12 rounded-2xl bg-[#8a2333] px-6 text-base font-bold text-white hover:bg-[#6f1c29]"
              >
                Clear this device
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
