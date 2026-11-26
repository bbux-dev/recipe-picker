import { deviceStorage } from "@/lib/draft-storage";
import { RECIPE_DRAFT_STORAGE_KEY } from "@/lib/recipe-draft";
import { purgeCachedHouseholdData } from "@/lib/service-worker";
import type { StoreClient } from "@/lib/store-client";

/** The week's plan being worked out on this device, before it is saved. Temporary, and never history. */
export const PLAN_STORAGE_KEY = "recipe-picker-plan-v2";
/** The key an earlier release kept its suggestions under. */
const LEGACY_PLAN_STORAGE_KEY = "recipe-picker-plan-v1";

type BrowserStorage = Pick<Storage, "removeItem">;

/**
 * Remove everything the app keeps on this device: the offline copy of the household, unsaved
 * edits, an unfinished recipe draft, and an unsaved plan for the week. For a shared or borrowed
 * device. The household's saved data is untouched, and the browser stays signed in.
 */
export function clearDeviceData(client: Pick<StoreClient, "forgetDevice">, storage: BrowserStorage = deviceStorage) {
  client.forgetDevice();
  for (const key of [PLAN_STORAGE_KEY, LEGACY_PLAN_STORAGE_KEY, RECIPE_DRAFT_STORAGE_KEY]) {
    try {
      storage.removeItem(key);
    } catch {
      // Storage that cannot be reached holds nothing to remove.
    }
  }
  void purgeCachedHouseholdData();
}

/** Save a JSON document as a file through the browser's download. */
export function downloadJson(filename: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
