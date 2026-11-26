import { useEffect } from "react";
import { UtensilsCrossed } from "lucide-react";
import { MealPlanner } from "@/components/meal-planner";
import { SaveStatus } from "@/components/save-status";
import { Button } from "@/components/ui/button";
import { useHouseholdClient, useHouseholdState } from "@/lib/household-context";

export function App() {
  const client = useHouseholdClient();
  const state = useHouseholdState();
  const unsavedOnlyHere = state.save !== "saved" && !state.draftKept;

  useEffect(() => {
    void client.load();
    // Pick up what other devices saved whenever this one comes back into view.
    const refresh = () => {
      if (document.visibilityState === "visible") void client.refresh();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [client]);

  useEffect(() => {
    if (!unsavedOnlyHere) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsavedOnlyHere]);

  if (state.store) {
    return (
      <>
        <MealPlanner store={state.store} />
        <SaveStatus />
      </>
    );
  }

  const loading = state.phase === "idle" || state.phase === "loading";
  const cleared = state.phase === "cleared";
  return (
    <main className="grid min-h-screen place-items-center bg-[#f7eee8] px-6 text-[#321827]">
      <div className="max-w-sm text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#321827] text-[#ffd88d]">
          <UtensilsCrossed aria-hidden="true" className="size-6" />
        </span>
        <h1 className="mt-5 font-serif text-3xl font-semibold tracking-[-0.03em]">Recipe Picker</h1>
        {loading ? (
          <p role="status" className="mt-3 text-[#6c5260]">
            Loading your meals…
          </p>
        ) : cleared ? (
          <>
            <p role="status" className="mt-3 text-pretty text-[#6c5260]">
              This device&apos;s data was cleared. Your household&apos;s recipes and history are unchanged. This
              browser is still signed in, so close it if the device is shared.
            </p>
            <Button
              type="button"
              onClick={() => void client.load()}
              className="mt-5 h-12 rounded-2xl bg-[#8d4050] px-6 text-base font-bold text-white hover:bg-[#753344]"
            >
              Open Recipe Picker again
            </Button>
          </>
        ) : (
          <>
            <p role="alert" className="mt-3 text-pretty text-[#6c5260]">
              {state.message}
            </p>
            <Button
              type="button"
              onClick={() => void client.load()}
              className="mt-5 h-12 rounded-2xl bg-[#8d4050] px-6 text-base font-bold text-white hover:bg-[#753344]"
            >
              Try again
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
