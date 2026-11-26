import { beforeEach, describe, expect, it } from "vitest";
import { createDraftStorage, createSnapshotStorage, DRAFT_STORAGE_KEY } from "./draft-storage";

const draft = {
  schemaVersion: 2 as const,
  rev: 4,
  settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners: {} },
  recipes: [],
  places: [],
  weeks: [],
};

describe("draft storage in the browser", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("keeps a draft in localStorage and reads it back", () => {
    const storage = createDraftStorage(window.localStorage);

    expect(storage.read()).toBeNull();
    expect(storage.write(draft)).toBe(true);

    expect(createDraftStorage(window.localStorage).read()).toEqual(draft);
  });

  it("clears the draft and leaves other saved data alone", () => {
    window.localStorage.setItem("recipe-picker-plan-v1", "plan");
    const storage = createDraftStorage(window.localStorage);
    storage.write(draft);

    expect(storage.write(null)).toBe(true);

    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem("recipe-picker-plan-v1")).toBe("plan");
  });

  it("keeps the offline snapshot separately from the draft", () => {
    const snapshot = { store: draft, syncedAt: "2026-11-25T02:30:00.000Z" };
    createSnapshotStorage(window.localStorage).write(snapshot);
    createDraftStorage(window.localStorage).write(null);

    expect(createSnapshotStorage(window.localStorage).read()).toEqual(snapshot);
    expect(createDraftStorage(window.localStorage).read()).toBeNull();
  });

  it("reports unreadable or unavailable storage instead of throwing", () => {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, "{ truncated");
    expect(createDraftStorage(window.localStorage).read()).toBeNull();

    const unavailable = createDraftStorage({
      getItem: () => {
        throw new DOMException("Denied", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      },
      removeItem: () => {},
    });
    expect(unavailable.read()).toBeNull();
    expect(unavailable.write(draft)).toBe(false);
  });
});
