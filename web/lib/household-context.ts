import { createContext, useContext, useSyncExternalStore } from "react";
import type { StoreClient } from "@/lib/store-client";

/** The one store client for this page. Every household read and write goes through it. */
export const HouseholdContext = createContext<StoreClient | null>(null);

export function useHouseholdClient() {
  const client = useContext(HouseholdContext);
  if (!client) throw new Error("HouseholdContext is missing its store client.");
  return client;
}

export function useHouseholdState() {
  const client = useHouseholdClient();
  return useSyncExternalStore(client.subscribe, client.getState);
}
