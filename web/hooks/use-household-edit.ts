import { useCallback, useState } from "react";
import type { Store } from "@shared/types.ts";
import { useHouseholdClient, useHouseholdState } from "@/lib/household-context";

/**
 * Saving a change to the household from a screen: whether saving is possible right now, the
 * message from the last change that was refused, and `edit` to make one.
 */
export function useHouseholdEdit() {
  const client = useHouseholdClient();
  const { offline, save } = useHouseholdState();
  const [error, setError] = useState<string | null>(null);

  /** Resolves true when the change was saved, or is kept on this device for the save status to retry. */
  const edit = useCallback(
    async (change: (store: Store) => Store) => {
      setError(null);
      const result = await client.update(change);
      const accepted = result.ok || result.reason === "unsaved";
      if (!accepted) setError(result.errors[0] ?? "That change could not be saved.");
      return accepted;
    },
    [client],
  );

  return { canSave: !offline && save !== "conflict", error, clearError: useCallback(() => setError(null), []), edit };
}
