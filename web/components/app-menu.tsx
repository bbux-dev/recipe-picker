import { useCallback, useMemo, useState, type ReactNode, type RefObject } from "react";
import { BookOpen, Download, Eraser, History, Menu, Plus, Store as StoreIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { Recipe, Store } from "@shared/types.ts";
import { CatalogDialog } from "@/components/catalog-dialog";
import { ClearDeviceDialog } from "@/components/clear-device-dialog";
import { HistoryDialog } from "@/components/history-dialog";
import { PlacesDialog } from "@/components/places-dialog";
import { AppButton } from "@/components/shared/app-button";
import { clearDeviceData, downloadJson } from "@/lib/device-data";
import { activeRecipes, pastWeeks } from "@/lib/history";
import { useHouseholdClient, useHouseholdState } from "@/lib/household-context";
import { archivedRecipes, restoreRecipe } from "@/lib/recipes";

type AppMenuProps = {
  store: Store;
  today: string;
  /** Latest date each recipe was on the plan, up to today. */
  lastCooked: ReadonlyMap<string, string>;
  /** The menu button, where focus returns when a dialog opened from the menu closes. */
  menuButton: RefObject<HTMLButtonElement | null>;
  /** Shows a week on the planning screen. */
  onOpenWeek: (weekOf: string) => void;
  onView: (recipe: Recipe) => void;
  onEdit: (recipe: Recipe) => void;
  onAdd: () => void;
};

type MenuDialog = "catalog" | "history" | "places" | "clear";

const labelClass = "px-3 pb-2 pt-1 text-xs font-bold uppercase tracking-[0.14em] text-[#9b4e5b]";

/** The menu in the corner, and the dialogs it opens: all meals, history, places, and device data. */
export function AppMenu({ store, today, lastCooked, menuButton, onOpenWeek, onView, onEdit, onAdd }: AppMenuProps) {
  const client = useHouseholdClient();
  const { offline, save } = useHouseholdState();
  const [openDialog, setOpenDialog] = useState<MenuDialog | null>(null);
  const recipes = useMemo(() => activeRecipes(store), [store]);
  const archived = useMemo(() => archivedRecipes(store), [store]);
  const historyCount = useMemo(
    () => pastWeeks(store.weeks, today).reduce((total, week) => total + week.dinners.length, 0),
    [store.weeks, today],
  );

  // The dialogs open from menu items that no longer exist once the menu closes, so send focus
  // back to the menu button when a dialog is dismissed.
  const returnFocus = useCallback(
    (event: Event) => {
      event.preventDefault();
      menuButton.current?.focus();
    },
    [menuButton],
  );
  const closeDialog = useCallback(() => setOpenDialog(null), []);

  // The whole household document as this device has it, for safekeeping or moving elsewhere.
  // Uploaded photos are separate files and are not inside it.
  const handleExport = () =>
    downloadJson(`recipe-picker-household-rev-${store.rev}${save === "saved" ? "" : "-unsaved"}.json`, store);

  const handleRestore = useCallback(
    async (recipe: Recipe) => {
      const result = await client.update((current) => restoreRecipe(current, recipe.id));
      return result.ok || result.reason === "unsaved" ? null : (result.errors[0] ?? "That recipe could not be restored.");
    },
    [client],
  );

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <AppButton
            ref={menuButton}
            tone="outline"
            size="icon"
            aria-label="Open menu"
            className="rounded-2xl bg-white/55 text-[#573344] shadow-sm backdrop-blur hover:bg-white/80 hover:text-[#573344]"
          >
            <Menu aria-hidden="true" className="size-5" />
          </AppButton>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={8}
            className="z-40 min-w-56 rounded-2xl border border-[#dbc2bc] bg-[#fffaf6] p-2 text-[#321827] shadow-[0_20px_55px_-22px_rgba(50,24,39,0.55)]"
          >
            <DropdownMenu.Label className={labelClass}>Dinners</DropdownMenu.Label>
            <MenuItem icon={<BookOpen />} label="View All" count={recipes.length} onSelect={() => setOpenDialog("catalog")} />
            <MenuItem icon={<Plus />} label="Add recipe" onSelect={onAdd} />
            <MenuItem icon={<History />} label="Dinner history" count={historyCount} onSelect={() => setOpenDialog("history")} />
            <MenuItem icon={<StoreIcon />} label="Places we eat out" count={store.places.length} onSelect={() => setOpenDialog("places")} />
            <DropdownMenu.Separator className="mx-2 my-2 h-px bg-[#ead7d2]" />
            <DropdownMenu.Label className={labelClass}>Data</DropdownMenu.Label>
            <MenuItem icon={<Download />} label="Export household data" onSelect={handleExport} />
            <MenuItem icon={<Eraser />} label="Clear this device's data…" onSelect={() => setOpenDialog("clear")} />
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <CatalogDialog
        open={openDialog === "catalog"}
        onClose={closeDialog}
        onCloseAutoFocus={returnFocus}
        recipes={recipes}
        archived={archived}
        lastCooked={lastCooked}
        today={today}
        canSave={!offline && save !== "conflict"}
        onView={onView}
        onEdit={onEdit}
        onAdd={onAdd}
        onRestore={handleRestore}
      />
      <HistoryDialog
        open={openDialog === "history"}
        onClose={closeDialog}
        onCloseAutoFocus={returnFocus}
        today={today}
        onOpenWeek={(weekOf) => {
          closeDialog();
          onOpenWeek(weekOf);
        }}
      />
      <PlacesDialog open={openDialog === "places"} onClose={closeDialog} onCloseAutoFocus={returnFocus} />
      <ClearDeviceDialog
        open={openDialog === "clear"}
        hasUnsavedChanges={save !== "saved"}
        onConfirm={() => clearDeviceData(client)}
        onClose={closeDialog}
        onCloseAutoFocus={returnFocus}
      />
    </>
  );
}

type MenuItemProps = { icon: ReactNode; label: string; count?: number; onSelect: () => void };

function MenuItem({ icon, label, count, onSelect }: MenuItemProps) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none transition data-[highlighted]:bg-[#f1e3dc] [&_svg]:size-4"
    >
      <span aria-hidden="true">{icon}</span>
      <span className="flex-1">{label}</span>
      {count !== undefined && <span className="rounded-full bg-[#ead7d2] px-2 py-0.5 text-xs text-[#765d68]">{count}</span>}
    </DropdownMenu.Item>
  );
}
