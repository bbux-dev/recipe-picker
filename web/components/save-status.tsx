import { useEffect, useState } from "react";
import { Check, CloudOff, LoaderCircle, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useHouseholdClient, useHouseholdState } from "@/lib/household-context";

const SAVED_NOTICE_MS = 4000;

function downloadJson(filename: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const actionClass = "h-10 rounded-xl px-3 text-sm font-bold";

/** Whether household changes are saved, shown where it stays visible on a phone. */
export function SaveStatus() {
  const client = useHouseholdClient();
  const { save, message, offline, syncedAt, draftKept, store } = useHouseholdState();
  const [previousSave, setPreviousSave] = useState(save);
  const [savedNotice, setSavedNotice] = useState(false);
  const [working, setWorking] = useState(false);

  if (previousSave !== save) {
    setPreviousSave(save);
    setSavedNotice(previousSave === "saving" && save === "saved");
  }

  useEffect(() => {
    if (!savedNotice) return;
    const timer = window.setTimeout(() => setSavedNotice(false), SAVED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);

  async function run(action: () => Promise<unknown>) {
    setWorking(true);
    await action();
    setWorking(false);
  }

  let content: React.ReactNode = null;

  if (offline) {
    const since = syncedAt
      ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(syncedAt))
      : "earlier";
    content = (
      <>
        <CloudOff aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#ffd88d]" />
        <p className="min-w-0 flex-1 text-pretty">Offline — showing meals as of {since}. Recording is paused.</p>
        <Button
          type="button"
          variant="ghost"
          disabled={working}
          onClick={() => void run(() => client.refresh())}
          className={`${actionClass} text-[#ffd88d] hover:bg-white/10 hover:text-[#ffd88d]`}
        >
          Try again
        </Button>
      </>
    );
  } else if (save === "unsaved" || save === "conflict") {
    content = (
      <>
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#ffd88d]" />
        <div className="min-w-0 flex-1">
          <p className="text-pretty">{message}</p>
          {!draftKept && (
            <p className="mt-1 text-pretty text-[#f3cfc9]">
              This device could not keep a copy of these changes. Keep this page open until they are saved.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {save === "unsaved" && (
              <Button
                type="button"
                disabled={working}
                onClick={() => void run(() => client.retry())}
                className={`${actionClass} bg-[#ffd88d] text-[#321827] hover:bg-[#f5c56d]`}
              >
                Retry
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              onClick={() => downloadJson(`recipe-picker-unsaved-${store?.rev ?? 0}.json`, store)}
              className={`${actionClass} text-white hover:bg-white/10 hover:text-white`}
            >
              Export my copy
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={working}
              onClick={() => void run(() => client.discardLocalChanges())}
              className={`${actionClass} text-white hover:bg-white/10 hover:text-white`}
            >
              Discard my changes
            </Button>
          </div>
        </div>
      </>
    );
  } else if (save === "saving") {
    content = (
      <>
        <LoaderCircle aria-hidden="true" className="size-4 shrink-0 animate-spin" />
        <p>Saving…</p>
      </>
    );
  } else if (savedNotice) {
    content = (
      <>
        <Check aria-hidden="true" className="size-4 shrink-0 text-[#9be3b0]" />
        <p>Saved</p>
      </>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      {content && (
        <div className="pointer-events-auto flex max-w-xl items-start gap-3 rounded-2xl bg-[#321827] px-4 py-3 text-sm font-medium text-white shadow-[0_18px_50px_-18px_rgba(30,12,21,0.8)]">
          {content}
        </div>
      )}
    </div>
  );
}
