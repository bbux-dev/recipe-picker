import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/components/app";
import { createDraftStorage, createSnapshotStorage, deviceStorage } from "@/lib/draft-storage";
import { HouseholdContext } from "@/lib/household-context";
import { prepareServiceWorker } from "@/lib/service-worker";
import { createStoreClient } from "@/lib/store-client";
import "./globals.css";

// Household requests wait until no worker from an earlier release can intercept them.
const workerReady = prepareServiceWorker();

const client = createStoreClient({
  fetcher: async (...request) => {
    await workerReady;
    return fetch(...request);
  },
  persistence: createDraftStorage(deviceStorage),
  snapshot: createSnapshotStorage(deviceStorage),
});

const root = document.getElementById("root");
if (!root) throw new Error("The page is missing its #root element.");

createRoot(root).render(
  <StrictMode>
    <HouseholdContext value={client}>
      <App />
    </HouseholdContext>
  </StrictMode>,
);
