import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/components/app";
import { createDraftStorage, createSnapshotStorage, deviceStorage } from "@/lib/draft-storage";
import { HouseholdContext } from "@/lib/household-context";
import { createStoreClient } from "@/lib/store-client";
import "./globals.css";

const client = createStoreClient({
  persistence: createDraftStorage(deviceStorage),
  snapshot: createSnapshotStorage(deviceStorage),
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HouseholdContext value={client}>
      <App />
    </HouseholdContext>
  </StrictMode>,
);
