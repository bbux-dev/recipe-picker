// @vitest-environment node
// These tests run the client against the real API handler, so they exercise the actual protocol.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@shared/types.ts";
import { createMemoryStorage, type MemoryStorage } from "../../server/memory-storage.ts";
import { createDraftStorage, createSnapshotStorage, DRAFT_STORAGE_KEY } from "./draft-storage";
import { createStoreClient, MESSAGES } from "./store-client";
import { connect, memoryLocalStorage } from "../test/support";

const now = () => new Date("2026-11-25T02:30:00Z"); // 2026-11-24 in Los Angeles

function household(overrides: Partial<Store> = {}): Store {
  return {
    schemaVersion: 2,
    rev: 4,
    settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners: {} },
    recipes: [{ id: "tacos", name: "Tacos", cuisine: "Mexican", difficulty: "easy", dislikedBy: [] }],
    places: [],
    weeks: [],
    ...overrides,
  };
}

// An edit that is easy to tell apart: it adds a place to eat out, named by `id`.
const cook = (id: string) => (store: Store) => ({ ...store, places: [...store.places, id] });

async function device(storage: MemoryStorage, options: { local?: ReturnType<typeof memoryLocalStorage>; clientNow?: () => Date; offline?: boolean } = {}) {
  const connection = connect(storage);
  const client = createStoreClient({
    fetcher: connection.fetcher,
    now: options.clientNow ?? now,
    persistence: options.local && createDraftStorage(options.local),
    snapshot: options.local && createSnapshotStorage(options.local),
  });
  if (options.offline) connection.failNext("offline");
  await client.load();
  return { client, connection };
}

const ids = (store: Store | null | undefined) => store?.places;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("loading", () => {
  it("loads the household", async () => {
    const { client } = await device(createMemoryStorage(household()));

    expect(client.getState()).toMatchObject({ phase: "ready", store: household(), save: "saved", message: null });
  });

  it("distinguishes a household that was never set up from one that could not be loaded", async () => {
    const empty = await device(createMemoryStorage(null));
    expect(empty.client.getState()).toMatchObject({ phase: "uninitialized", store: null });

    const connection = connect(createMemoryStorage(household()));
    connection.failNext("offline");
    const offline = createStoreClient({ fetcher: connection.fetcher, now });
    await offline.load();
    expect(offline.getState()).toMatchObject({ phase: "load-error", store: null, message: MESSAGES.loadFailed });

    connection.failNext("signed-out");
    await offline.load();
    expect(offline.getState()).toMatchObject({ phase: "load-error", message: MESSAGES.signIn });

    await offline.load();
    expect(offline.getState()).toMatchObject({ phase: "ready", store: household() });
  });

  it("does not treat a document it cannot understand as an empty household", async () => {
    const client = createStoreClient({
      fetcher: async () => Response.json({ ...household(), schemaVersion: 3 }),
      now,
    });

    await client.load();

    expect(client.getState()).toMatchObject({ phase: "load-error", store: null, message: MESSAGES.unreadable });
  });

  it("refuses edits before the household has loaded", async () => {
    const client = createStoreClient({ fetcher: connect(createMemoryStorage(household())).fetcher, now });

    expect(await client.update(cook("p1"))).toMatchObject({ ok: false, reason: "not-ready" });
  });
});

describe("saving", () => {
  it("shows the edit at once but reports success only after the server confirms", async () => {
    const storage = createMemoryStorage(household());
    const { client, connection } = await device(storage);
    const release = connection.hold();
    let settled = false;

    const result = client.update(cook("p1"));
    void result.then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(client.getState()).toMatchObject({ save: "saving" });
    expect(ids(client.getState().store)).toEqual(["p1"]);
    expect(settled).toBe(false);
    expect(ids(storage.current())).toEqual([]);

    release();
    expect(await result).toEqual({ ok: true });
    expect(client.getState()).toMatchObject({ save: "saved", store: { rev: 5 } });
    expect(storage.current()).toEqual(client.getState().store);
  });

  it("queues edits made during a save and sends one request at a time", async () => {
    const storage = createMemoryStorage(household());
    const { client, connection } = await device(storage);
    const release = connection.hold();

    const first = client.update(cook("p1"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = client.update(cook("p2"));
    const third = client.update(cook("p3"));
    release();

    expect(await Promise.all([first, second, third])).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(connection.maxConcurrent()).toBe(1);
    expect(connection.puts()).toBe(2);
    expect(storage.current()).toMatchObject({ rev: 6 });
    expect(ids(storage.current())).toEqual(["p1", "p2", "p3"]);
    expect(client.getState()).toMatchObject({ save: "saved", store: { rev: 6 } });
  });

  it("rejects an invalid edit without changing the draft or contacting the server", async () => {
    const { client, connection } = await device(createMemoryStorage(household()));

    const result = await client.update((store) => ({
      ...store,
      places: ["Andy's Sushi", "Andy's Sushi"],
      weeks: [{ weekOf: "2026-11-24", days: { mon: { kind: "recipe", recipeId: "pasta" } } }],
    }));

    expect(result).toEqual({
      ok: false,
      reason: "invalid",
      errors: [
        'places[1]: repeats the place "Andy\'s Sushi".',
        "weeks[0].weekOf: must be the Monday the week starts on, written as YYYY-MM-DD.",
        "weeks[0].days.mon.recipeId: must refer to a recipe in the catalog.",
      ],
    });
    expect(client.getState()).toMatchObject({ store: household(), save: "saved" });
    expect(connection.puts()).toBe(0);
  });

  it("cannot have its revision changed by an edit", async () => {
    const storage = createMemoryStorage(household());
    const { client } = await device(storage);

    await client.update((store) => ({ ...cook("p1")(store), rev: 99 }));

    expect(storage.current()).toMatchObject({ rev: 5 });
  });

  it("keeps the draft and explains when the server refuses a change", async () => {
    // A server running stricter rules than this copy of the app turns the save down.
    const storage = createMemoryStorage(household());
    const connection = connect(storage);
    const client = createStoreClient({
      now,
      fetcher: async (input, init) =>
        init?.method === "PUT"
          ? Response.json({ code: "invalid", error: "The household data is not valid.", details: ["places[0]: is not allowed."] }, { status: 400 })
          : connection.fetcher(input, init),
    });
    await client.load();

    const result = await client.update(cook("p1"));

    expect(result).toEqual({ ok: false, reason: "unsaved", errors: ["places[0]: is not allowed."] });
    expect(client.getState()).toMatchObject({ save: "unsaved", message: expect.stringContaining("Not saved") });
    expect(ids(client.getState().store)).toEqual(["p1"]);
    expect(ids(storage.current())).toEqual([]);
  });

  it("never lets a stale tab overwrite newer data, and keeps its edits for the person to decide", async () => {
    const storage = createMemoryStorage(household());
    const kitchen = await device(storage);
    const phone = await device(storage);

    expect(await kitchen.client.update(cook("kitchen"))).toEqual({ ok: true });
    const result = await phone.client.update(cook("phone"));

    expect(result).toMatchObject({ ok: false, reason: "conflict" });
    expect(ids(storage.current())).toEqual(["kitchen"]);
    const state = phone.client.getState();
    expect(state).toMatchObject({ save: "conflict", message: MESSAGES.conflict });
    expect(ids(state.store)).toEqual(["phone"]);
    expect(ids(state.remote)).toEqual(["kitchen"]);

    // Saving stays paused: no retry or further edit goes out.
    const putsBefore = phone.connection.puts();
    expect(await phone.client.retry()).toBe(false);
    expect(await phone.client.update(cook("again"))).toMatchObject({ ok: false, reason: "conflict" });
    expect(phone.connection.puts()).toBe(putsBefore);
    expect(ids(storage.current())).toEqual(["kitchen"]);
  });

  it("continues from the latest data once the person discards their conflicting edits", async () => {
    const storage = createMemoryStorage(household());
    const kitchen = await device(storage);
    const phone = await device(storage);
    await kitchen.client.update(cook("kitchen"));
    await phone.client.update(cook("phone"));

    await phone.client.discardLocalChanges();
    expect(phone.client.getState()).toMatchObject({ save: "saved", remote: null });
    expect(ids(phone.client.getState().store)).toEqual(["kitchen"]);

    expect(await phone.client.update(cook("phone"))).toEqual({ ok: true });
    expect(ids(storage.current())).toEqual(["kitchen", "phone"]);
  });

  it("picks up another device's changes on refresh, but not over unsaved edits", async () => {
    const storage = createMemoryStorage(household());
    const kitchen = await device(storage);
    const phone = await device(storage);
    await kitchen.client.update(cook("kitchen"));

    expect(await phone.client.refresh()).toBe(true);
    expect(ids(phone.client.getState().store)).toEqual(["kitchen"]);
    expect(await phone.client.refresh()).toBe(false);

    phone.connection.failNext("offline");
    await phone.client.update(cook("phone"));
    await kitchen.client.update(cook("kitchen-2"));
    expect(await phone.client.refresh()).toBe(false);
    expect(ids(phone.client.getState().store)).toEqual(["kitchen", "phone"]);
  });
});

describe("failed and ambiguous saves", () => {
  it("keeps the edit when the request never arrives, then saves it once on retry", async () => {
    const storage = createMemoryStorage(household());
    const { client, connection } = await device(storage);
    connection.failNext("offline");

    const result = await client.update(cook("p1"));

    expect(result).toMatchObject({ ok: false, reason: "unsaved" });
    expect(client.getState()).toMatchObject({ save: "unsaved", message: MESSAGES.unconfirmed });
    expect(ids(client.getState().store)).toEqual(["p1"]);
    expect(ids(storage.current())).toEqual([]);

    expect(await client.retry()).toBe(true);
    expect(client.getState()).toMatchObject({ save: "saved", message: null, store: { rev: 5 } });
    expect(ids(storage.current())).toEqual(["p1"]);
  });

  it("does not save twice when the reply was lost after the server committed", async () => {
    const storage = createMemoryStorage(household());
    const { client, connection } = await device(storage);
    connection.failNext("lose-response");

    expect(await client.update(cook("p1"))).toMatchObject({ ok: false, reason: "unsaved" });
    expect(client.getState().save).toBe("unsaved");
    expect(ids(storage.current())).toEqual(["p1"]);

    expect(await client.retry()).toBe(true);

    expect(connection.puts()).toBe(1);
    expect(storage.current()).toMatchObject({ rev: 5 });
    expect(ids(storage.current())).toEqual(["p1"]);
    expect(client.getState()).toMatchObject({ save: "saved", store: { rev: 5 } });
  });

  it("sends only the newer edits after discovering an earlier save had landed", async () => {
    const storage = createMemoryStorage(household());
    const { client, connection } = await device(storage);
    connection.failNext("lose-response");
    await client.update(cook("p1"));

    expect(await client.update(cook("p2"))).toEqual({ ok: true });

    expect(storage.current()).toMatchObject({ rev: 6 });
    expect(ids(storage.current())).toEqual(["p1", "p2"]);
  });

  it("stays unsaved while it cannot find out what happened", async () => {
    const storage = createMemoryStorage(household());
    const { client, connection } = await device(storage);
    connection.failNext("lose-response", "offline");
    await client.update(cook("p1"));

    expect(await client.retry()).toBe(false);
    expect(client.getState().save).toBe("unsaved");
    expect(connection.puts()).toBe(1);

    expect(await client.retry()).toBe(true);
    expect(connection.puts()).toBe(1);
  });

  it("treats a server error as unconfirmed and recovers on retry", async () => {
    const storage = createMemoryStorage(household());
    const { client, connection } = await device(storage);
    connection.failNext("server-error");

    expect(await client.update(cook("p1"))).toMatchObject({ ok: false, reason: "unsaved" });
    expect(await client.retry()).toBe(true);

    expect(ids(storage.current())).toEqual(["p1"]);
    expect(storage.current()).toMatchObject({ rev: 5 });
  });

  it("recovers when the server could not write its backup", async () => {
    const storage = createMemoryStorage(household());
    const { client } = await device(storage);
    storage.failNextBackup();

    expect(await client.update(cook("p1"))).toMatchObject({ ok: false, reason: "unsaved" });
    expect(ids(storage.current())).toEqual([]);
    expect(await client.retry()).toBe(true);
    expect(ids(storage.current())).toEqual(["p1"]);
  });

  it("reports a conflict when another device saved while the outcome was unknown", async () => {
    const storage = createMemoryStorage(household());
    const phone = await device(storage);
    const kitchen = await device(storage);
    phone.connection.failNext("offline");
    await phone.client.update(cook("phone"));
    await kitchen.client.update(cook("kitchen"));

    expect(await phone.client.retry()).toBe(false);

    expect(phone.client.getState()).toMatchObject({ save: "conflict" });
    expect(ids(phone.client.getState().store)).toEqual(["phone"]);
    expect(ids(storage.current())).toEqual(["kitchen"]);
  });

  it("asks for sign-in when the session is rejected, keeping the edit", async () => {
    const storage = createMemoryStorage(household());
    const { client, connection } = await device(storage);
    connection.failNext("signed-out");

    await client.update(cook("p1"));

    expect(client.getState()).toMatchObject({ save: "unsaved", message: MESSAGES.signIn });
    expect(await client.retry()).toBe(true);
    expect(ids(storage.current())).toEqual(["p1"]);
  });
});

describe("drafts across reloads", () => {
  it("restores an unsaved edit after a reload and saves it once on retry", async () => {
    const storage = createMemoryStorage(household());
    const local = memoryLocalStorage();
    const before = await device(storage, { local });
    before.connection.failNext("offline");
    await before.client.update(cook("p1"));

    const after = await device(storage, { local });

    expect(after.client.getState()).toMatchObject({ phase: "ready", save: "unsaved", message: MESSAGES.restored });
    expect(ids(after.client.getState().store)).toEqual(["p1"]);
    expect(ids(storage.current())).toEqual([]);

    expect(await after.client.retry()).toBe(true);
    expect(ids(storage.current())).toEqual(["p1"]);
    expect(local.items.has(DRAFT_STORAGE_KEY)).toBe(false);
  });

  it("recognizes after a reload that the earlier save had already landed", async () => {
    const storage = createMemoryStorage(household());
    const local = memoryLocalStorage();
    const before = await device(storage, { local });
    before.connection.failNext("lose-response");
    await before.client.update(cook("p1"));
    expect(local.items.has(DRAFT_STORAGE_KEY)).toBe(true);

    const after = await device(storage, { local });

    expect(after.client.getState()).toMatchObject({ save: "saved", message: null, store: { rev: 5 } });
    expect(after.connection.puts()).toBe(0);
    expect(ids(storage.current())).toEqual(["p1"]);
    expect(local.items.has(DRAFT_STORAGE_KEY)).toBe(false);
  });

  it("keeps a restored draft as a conflict when the household moved on meanwhile", async () => {
    const storage = createMemoryStorage(household());
    const local = memoryLocalStorage();
    const before = await device(storage, { local });
    before.connection.failNext("offline");
    await before.client.update(cook("phone"));
    await (await device(storage)).client.update(cook("kitchen"));

    const after = await device(storage, { local });

    expect(after.client.getState()).toMatchObject({ save: "conflict" });
    expect(ids(after.client.getState().store)).toEqual(["phone"]);
    expect(ids(after.client.getState().remote)).toEqual(["kitchen"]);
    expect(local.items.has(DRAFT_STORAGE_KEY)).toBe(true);
  });

  it("clears the kept draft once everything is saved", async () => {
    const local = memoryLocalStorage();
    const { client, connection } = await device(createMemoryStorage(household()), { local });
    const release = connection.hold();

    const result = client.update(cook("p1"));
    expect(local.items.has(DRAFT_STORAGE_KEY)).toBe(true);
    release();
    await result;

    expect(local.items.has(DRAFT_STORAGE_KEY)).toBe(false);
  });

  it("warns when the device cannot keep an unsaved draft", async () => {
    const local = memoryLocalStorage();
    const { client, connection } = await device(createMemoryStorage(household()), { local });
    local.setItem = () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    };
    connection.failNext("offline");

    await client.update(cook("p1"));
    expect(client.getState()).toMatchObject({ save: "unsaved", draftKept: false });

    await client.retry();
    expect(client.getState()).toMatchObject({ save: "saved", draftKept: true });
  });
});

describe("offline", () => {
  it("shows the last confirmed household read-only when the server cannot be reached at startup", async () => {
    const storage = createMemoryStorage(household());
    const local = memoryLocalStorage();
    const online = await device(storage, { local });
    await online.client.update(cook("p1"));

    const offline = await device(storage, { local, offline: true });

    expect(offline.client.getState()).toMatchObject({
      phase: "ready",
      offline: true,
      save: "saved",
      syncedAt: "2026-11-25T02:30:00.000Z",
      store: { rev: 5 },
    });
    expect(ids(offline.client.getState().store)).toEqual(["p1"]);
    expect(await offline.client.update(cook("p2"))).toMatchObject({ ok: false, reason: "offline" });
    expect(ids(offline.client.getState().store)).toEqual(["p1"]);
    expect(offline.connection.puts()).toBe(0);
  });

  it("returns to live data, including other devices' changes, once the server is reachable", async () => {
    const storage = createMemoryStorage(household());
    const local = memoryLocalStorage();
    await device(storage, { local });
    const phone = await device(storage, { local, offline: true });
    await (await device(storage)).client.update(cook("kitchen"));

    phone.connection.failNext("offline");
    expect(await phone.client.refresh()).toBe(false);
    expect(phone.client.getState()).toMatchObject({ phase: "ready", offline: true });

    expect(await phone.client.refresh()).toBe(true);
    expect(phone.client.getState()).toMatchObject({ phase: "ready", offline: false });
    expect(ids(phone.client.getState().store)).toEqual(["kitchen"]);
    expect(await phone.client.update(cook("phone"))).toEqual({ ok: true });
  });

  it("keeps an unsaved draft through an offline launch and restores it when back online", async () => {
    const storage = createMemoryStorage(household());
    const local = memoryLocalStorage();
    const before = await device(storage, { local });
    before.connection.failNext("offline");
    await before.client.update(cook("p1"));

    const after = await device(storage, { local, offline: true });
    expect(after.client.getState()).toMatchObject({ offline: true });
    expect(ids(after.client.getState().store)).toEqual([]);

    await after.client.refresh();
    expect(after.client.getState()).toMatchObject({ offline: false, save: "unsaved", message: MESSAGES.restored });
    expect(await after.client.retry()).toBe(true);
    expect(ids(storage.current())).toEqual(["p1"]);
  });

  it("reports a load error when there is no kept copy, or the failure is not a connection problem", async () => {
    const storage = createMemoryStorage(household());
    const fresh = await device(storage, { local: memoryLocalStorage(), offline: true });
    expect(fresh.client.getState()).toMatchObject({ phase: "load-error", offline: false });

    const local = memoryLocalStorage();
    await device(storage, { local });
    const connection = connect(storage);
    connection.failNext("signed-out");
    const signedOut = createStoreClient({ fetcher: connection.fetcher, now, snapshot: createSnapshotStorage(local) });
    await signedOut.load();
    expect(signedOut.getState()).toMatchObject({ phase: "load-error", message: MESSAGES.signIn });
  });
});

describe("clearing this device", () => {
  it("removes the offline copy and unsaved edits, shows nothing, and leaves the household alone", async () => {
    const storage = createMemoryStorage(household());
    const local = memoryLocalStorage();
    const { client, connection } = await device(storage, { local });
    connection.failNext("offline", "offline");
    await client.update(cook("p1"));
    expect(local.items.size).toBe(2);

    client.forgetDevice();

    expect(local.items.size).toBe(0);
    expect(client.getState()).toMatchObject({ phase: "cleared", store: null, save: "saved", syncedAt: null });
    expect(storage.current()).toEqual(household());
    expect(await client.update(cook("p2"))).toMatchObject({ ok: false, reason: "not-ready" });
    expect(await client.refresh()).toBe(false);
    expect(await client.retry()).toBe(true);
    expect(connection.puts()).toBe(1);
    expect(local.items.size).toBe(0);
  });

  it("does not bring the data back when a save in flight finishes afterwards", async () => {
    const storage = createMemoryStorage(household());
    const local = memoryLocalStorage();
    const { client, connection } = await device(storage, { local });
    const release = connection.hold();
    const saving = client.update(cook("p1"));

    client.forgetDevice();
    release();

    expect(await saving).toMatchObject({ ok: false, reason: "not-ready" });
    await vi.waitFor(() => expect(ids(storage.current())).toEqual(["p1"]));
    expect(client.getState()).toMatchObject({ phase: "cleared", store: null });
    expect(local.items.size).toBe(0);
  });

  it("loads the household again on request", async () => {
    const storage = createMemoryStorage(household({ places: ["p1"] }));
    const local = memoryLocalStorage();
    const { client } = await device(storage, { local });
    client.forgetDevice();

    await client.load();

    expect(client.getState()).toMatchObject({ phase: "ready", save: "saved" });
    expect(ids(client.getState().store)).toEqual(["p1"]);
    expect(await client.update(cook("p2"))).toEqual({ ok: true });
    expect(local.items.size).toBe(1);
  });
});

describe("subscriptions and uploads", () => {
  it("notifies subscribers until they unsubscribe", async () => {
    const { client } = await device(createMemoryStorage(household()));
    const listener = vi.fn();
    const unsubscribe = client.subscribe(listener);

    await client.update(cook("p1"));
    const calls = listener.mock.calls.length;
    expect(calls).toBeGreaterThan(0);

    unsubscribe();
    await client.update(cook("p2"));
    expect(listener).toHaveBeenCalledTimes(calls);
  });

  it("uploads a photo and reports a failed upload", async () => {
    const { client, connection } = await device(createMemoryStorage(household()));
    const bytes = new Uint8Array(40);
    bytes.set(new TextEncoder().encode("RIFF"), 0);
    bytes.set(new TextEncoder().encode("WEBP"), 8);

    const uploaded = await client.uploadImage(new Blob([bytes], { type: "image/webp" }));
    expect(uploaded).toEqual({ ok: true, path: expect.stringMatching(/^\/media\/[a-f0-9]{32}\.webp$/) });

    expect(await client.uploadImage(new Blob(["not an image"]))).toEqual({
      ok: false,
      error: "The upload is not a WebP image.",
    });
    connection.failNext("offline");
    expect(await client.uploadImage(new Blob([bytes]))).toMatchObject({ ok: false });
  });
});
