import { useCallback, useState, type RefObject } from "react";
import { BookOpen, Download, Eraser, History, Menu, Plus, Store as StoreIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { Recipe } from "@shared/types.ts";
import { CatalogDialog } from "@/components/catalog-dialog";
import { ClearDeviceDialog } from "@/components/clear-device-dialog";
import { HistoryDialog } from "@/components/history-dialog";
import { PlacesDialog } from "@/components/places-dialog";
import { Button } from "@/components/ui/button";

type AppMenuProps = {
  recipes: Recipe[];
  archived: Recipe[];
  /** The menu button, where focus returns when a dialog opened from the menu closes. */
  menuButton: RefObject<HTMLButtonElement | null>;
  lastCooked: ReadonlyMap<string, string>;
  historyCount: number;
  placeCount: number;
  today: string;
  canSave: boolean;
  /** Shows a week on the planning screen. */
  onOpenWeek: (weekOf: string) => void;
  onView: (recipe: Recipe) => void;
  onEdit: (recipe: Recipe) => void;
  onAdd: () => void;
  onRestore: (recipe: Recipe) => Promise<string | null>;
  hasUnsavedChanges: boolean;
  onExport: () => void;
  onClearDevice: () => void;
};

const labelClass = "px-3 pb-2 pt-1 text-xs font-bold uppercase tracking-[0.14em] text-[#9b4e5b]";

const itemClass =
  "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none transition data-[highlighted]:bg-[#f1e3dc]";
const countClass = "rounded-full bg-[#ead7d2] px-2 py-0.5 text-xs text-[#765d68]";

export function AppMenu({
  recipes,
  archived,
  menuButton,
  lastCooked,
  historyCount,
  placeCount,
  today,
  canSave,
  onOpenWeek,
  onView,
  onEdit,
  onAdd,
  onRestore,
  hasUnsavedChanges,
  onExport,
  onClearDevice,
}: AppMenuProps) {
  const [openDialog, setOpenDialog] = useState<"catalog" | "history" | "places" | "clear" | null>(null);

  // The dialogs open from menu items that no longer exist once the menu closes, so send focus
  // back to the menu button when a dialog is dismissed.
  const returnFocus = useCallback(
    (event: Event) => {
      event.preventDefault();
      menuButton.current?.focus();
    },
    [menuButton],
  );
  const closeDialog = useCallback((open: boolean) => {
    if (!open) setOpenDialog(null);
  }, []);

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button
            ref={menuButton}
            type="button"
            variant="outline"
            size="icon"
            aria-label="Open menu"
            className="size-11 rounded-2xl border-[#d7bbb4] bg-white/55 text-[#573344] shadow-sm backdrop-blur hover:bg-white/80"
          >
            <Menu aria-hidden="true" className="size-5" />
          </Button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={8}
            className="z-40 min-w-56 rounded-2xl border border-[#dbc2bc] bg-[#fffaf6] p-2 text-[#321827] shadow-[0_20px_55px_-22px_rgba(50,24,39,0.55)]"
          >
            <DropdownMenu.Label className={labelClass}>Dinners</DropdownMenu.Label>
            <DropdownMenu.Item className={itemClass} onSelect={() => setOpenDialog("catalog")}>
              <BookOpen aria-hidden="true" className="size-4" />
              <span className="flex-1">View All</span>
              <span className={countClass}>{recipes.length}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={onAdd}>
              <Plus aria-hidden="true" className="size-4" />
              <span className="flex-1">Add recipe</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => setOpenDialog("history")}>
              <History aria-hidden="true" className="size-4" />
              <span className="flex-1">Dinner history</span>
              <span className={countClass}>{historyCount}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => setOpenDialog("places")}>
              <StoreIcon aria-hidden="true" className="size-4" />
              <span className="flex-1">Places we eat out</span>
              <span className={countClass}>{placeCount}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="mx-2 my-2 h-px bg-[#ead7d2]" />
            <DropdownMenu.Label className={labelClass}>Data</DropdownMenu.Label>
            <DropdownMenu.Item className={itemClass} onSelect={onExport}>
              <Download aria-hidden="true" className="size-4" />
              <span className="flex-1">Export household data</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => setOpenDialog("clear")}>
              <Eraser aria-hidden="true" className="size-4" />
              <span className="flex-1">Clear this device&apos;s data…</span>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <CatalogDialog
        open={openDialog === "catalog"}
        onOpenChange={closeDialog}
        onCloseAutoFocus={returnFocus}
        recipes={recipes}
        archived={archived}
        lastCooked={lastCooked}
        today={today}
        canSave={canSave}
        onView={onView}
        onEdit={onEdit}
        onAdd={onAdd}
        onRestore={onRestore}
      />
      <HistoryDialog
        open={openDialog === "history"}
        onOpenChange={closeDialog}
        onCloseAutoFocus={returnFocus}
        today={today}
        onOpenWeek={(weekOf) => {
          setOpenDialog(null);
          onOpenWeek(weekOf);
        }}
      />
      <PlacesDialog open={openDialog === "places"} onOpenChange={closeDialog} onCloseAutoFocus={returnFocus} />
      <ClearDeviceDialog
        open={openDialog === "clear"}
        hasUnsavedChanges={hasUnsavedChanges}
        onConfirm={onClearDevice}
        onOpenChange={closeDialog}
        onCloseAutoFocus={returnFocus}
      />
    </>
  );
}
