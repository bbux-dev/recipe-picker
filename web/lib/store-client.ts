import {
  REQUEST_HEADER,
  REQUEST_HEADER_VALUE,
  sameStoreContent,
  type ApiErrorBody,
  type ImageResponse,
} from "@shared/api.ts";
import type { Store } from "@shared/types.ts";
import { validateStore } from "@shared/validation.ts";

/**
 * `saved`: everything shown is confirmed by the server. `saving`: a save is in flight.
 * `unsaved`: the last attempt failed or could not be confirmed; edits are kept and can be retried.
 * `conflict`: the household changed elsewhere; saving is paused until the person decides.
 */
export type SaveState = "saved" | "saving" | "unsaved" | "conflict";

export type StoreClientState = {
  /** `cleared`: this device's copy was deliberately removed; nothing loads until `load` is called again. */
  phase: "idle" | "loading" | "ready" | "uninitialized" | "load-error" | "cleared";
  /** The household as this device sees it, including edits not yet confirmed. */
  store: Store | null;
  save: SaveState;
  /** Explains a load error, an unsaved state, or a conflict. */
  message: string | null;
  /** In a conflict, the latest document from the server. */
  remote: Store | null;
  /** False when unsaved edits could not be kept on this device and would not survive a reload. */
  draftKept: boolean;
  /** True while showing the last confirmed copy because the server could not be reached. Edits are refused. */
  offline: boolean;
  /** When the shown data was last confirmed by the server (UTC timestamp). */
  syncedAt: string | null;
};

export type EditResult =
  | { ok: true }
  | { ok: false; reason: "not-ready" | "offline" | "invalid" | "unsaved" | "conflict"; errors: string[] };

/** Keeps unsaved edits across reloads. Separate from the suggestion cache and its expiry. */
export type DraftPersistence = {
  read(): unknown;
  /** `null` clears the draft. Returns false when the device could not keep it. */
  write(draft: Store | null): boolean;
};

/** The last server-confirmed household, kept on this device for read-only use while offline. */
export type SnapshotPersistence = {
  read(): unknown;
  write(snapshot: { store: Store; syncedAt: string } | null): boolean;
};

export type StoreClientOptions = {
  fetcher?: typeof fetch;
  now?: () => Date;
  persistence?: DraftPersistence;
  snapshot?: SnapshotPersistence;
};

export const MESSAGES = {
  conflict:
    "Changed elsewhere — saving is paused. Your edits are kept on this device; export a copy before loading the latest data.",
  unconfirmed: "Couldn't confirm the save. Your changes are kept here — retry when the connection is back.",
  restored: "Changes from earlier were not saved. They are kept here — retry to save them.",
  signIn: "Sign in again to continue.",
  uninitialized: "No household data has been set up yet.",
  loadFailed: "Couldn't load the household data. Check the connection and try again.",
  offline: "You're offline. Reconnect to record meals or change recipes.",
  unreadable: "The household data from the server could not be read by this version of the app.",
} as const;

type Remote =
  | { kind: "ok"; store: Store }
  | { kind: "uninitialized" }
  | { kind: "error"; message: string; unreachable?: boolean };

const WRITE_HEADERS = { [REQUEST_HEADER]: REQUEST_HEADER_VALUE };

async function errorBody(response: Response): Promise<Partial<ApiErrorBody>> {
  try {
    const body: unknown = await response.json();
    return body !== null && typeof body === "object" ? (body as Partial<ApiErrorBody>) : {};
  } catch {
    return {};
  }
}

/**
 * Optimistic household state with one save in flight at a time. Edits made during a save are
 * sent afterwards. Nothing is reported saved before the server confirms it, and a conflict is
 * never resolved by silently resubmitting over newer data.
 */
export function createStoreClient({
  fetcher = (...args) => fetch(...args),
  now = () => new Date(),
  persistence,
  snapshot,
}: StoreClientOptions = {}) {
  let state: StoreClientState = {
    phase: "idle",
    store: null,
    save: "saved",
    message: null,
    remote: null,
    draftKept: true,
    offline: false,
    syncedAt: null,
  };
  const listeners = new Set<() => void>();
  /** Counts local edits; `savedEdit` is the last one the server has confirmed. */
  let latestEdit = 0;
  let savedEdit = 0;
  /** A submission whose outcome is unknown: it may or may not have been committed. */
  let unconfirmed: { snapshot: Store; edit: number } | null = null;
  let running: Promise<void> | null = null;
  let requested = false;
  let waiters: { edit: number; resolve: (result: EditResult) => void }[] = [];
  /** Set by `forgetDevice`: nothing is shown or kept on this device until `load` is called again. */
  let forgotten = false;

  function set(patch: Partial<StoreClientState>) {
    // A request still in flight when the device was cleared must not bring the data back.
    if (forgotten) return;
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  function keepDraft() {
    if (!persistence || forgotten) return;
    const dirty = latestEdit > savedEdit;
    const kept = persistence.write(dirty ? state.store : null);
    if (state.draftKept !== (kept || !dirty)) set({ draftKept: kept || !dirty });
  }

  /** Record that `store` is exactly what the server holds, and keep it for offline use. */
  function markSynced(store: Store) {
    if (forgotten) return;
    const syncedAt = now().toISOString();
    snapshot?.write({ store, syncedAt });
    set({ offline: false, syncedAt });
  }

  function settle(upTo: number, result: EditResult) {
    const settled = waiters.filter((waiter) => waiter.edit <= upTo);
    waiters = waiters.filter((waiter) => waiter.edit > upTo);
    for (const waiter of settled) waiter.resolve(result);
  }

  function pause(save: "unsaved" | "conflict", message: string, remote: Store | null = null) {
    set({ save, message, remote });
    // Edits queued behind the failed save wait for a deliberate retry or the next edit.
    requested = false;
    settle(Infinity, { ok: false, reason: save, errors: [message] });
  }

  function confirm(edit: number, rev: number) {
    savedEdit = edit;
    unconfirmed = null;
    // Edits made while the request was pending keep their values and move to the new revision.
    const store = state.store && { ...state.store, rev };
    const done = latestEdit === savedEdit;
    set({ store, save: done ? "saved" : "saving", message: null, remote: null });
    keepDraft();
    if (done && store) markSynced(store);
    settle(edit, { ok: true });
  }

  async function fetchRemote(): Promise<Remote> {
    let response: Response;
    try {
      response = await fetcher("/api/store", { cache: "no-store" });
    } catch {
      return { kind: "error", message: MESSAGES.loadFailed, unreachable: true };
    }
    if (response.status === 401 || response.status === 403) return { kind: "error", message: MESSAGES.signIn };
    if (response.status === 404 && (await errorBody(response)).code === "uninitialized") return { kind: "uninitialized" };
    if (!response.ok) return { kind: "error", message: MESSAGES.loadFailed, unreachable: response.status >= 500 };
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { kind: "error", message: MESSAGES.loadFailed };
    }
    const validation = validateStore(body, { now: null });
    return validation.ok ? { kind: "ok", store: validation.store } : { kind: "error", message: MESSAGES.unreadable };
  }

  /** Find out whether a submission of unknown outcome was committed. Returns whether saving may continue. */
  async function reconcile(pending: { snapshot: Store; edit: number }) {
    const remote = await fetchRemote();
    if (remote.kind !== "ok") {
      pause("unsaved", remote.kind === "error" ? remote.message : MESSAGES.uninitialized);
      return false;
    }
    if (remote.store.rev === pending.snapshot.rev) {
      // Not committed. The loop submits the current draft again with the same record IDs.
      unconfirmed = null;
      return true;
    }
    if (remote.store.rev === pending.snapshot.rev + 1 && sameStoreContent(remote.store, pending.snapshot)) {
      confirm(pending.edit, remote.store.rev);
      return true;
    }
    unconfirmed = null;
    pause("conflict", MESSAGES.conflict, remote.store);
    return false;
  }

  async function submit(snapshot: Store, edit: number) {
    let response: Response;
    try {
      response = await fetcher("/api/store", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...WRITE_HEADERS },
        body: JSON.stringify(snapshot),
      });
    } catch {
      unconfirmed = { snapshot, edit };
      pause("unsaved", MESSAGES.unconfirmed);
      return false;
    }

    if (response.ok) {
      const result = (await errorBody(response)) as { rev?: unknown };
      if (Number.isSafeInteger(result.rev)) {
        confirm(edit, result.rev as number);
        return true;
      }
    } else if (response.status === 409) {
      const validation = validateStore((await errorBody(response)).store, { now: null });
      if (validation.ok) {
        pause("conflict", MESSAGES.conflict, validation.store);
        return false;
      }
    } else if (response.status < 500) {
      // The server definitely refused, so nothing was committed.
      const body = await errorBody(response);
      const message = response.status === 401 ? MESSAGES.signIn : `Not saved — ${body.error ?? "the server rejected the change."}`;
      set({ save: "unsaved", message, remote: null });
      requested = false;
      settle(Infinity, { ok: false, reason: "unsaved", errors: body.details?.length ? body.details : [message] });
      return false;
    }

    // A server error or unreadable reply: the save may have been committed.
    unconfirmed = { snapshot, edit };
    pause("unsaved", MESSAGES.unconfirmed);
    return false;
  }

  async function saveLoop() {
    while (state.store && latestEdit > savedEdit && state.save !== "conflict") {
      set({ save: "saving", message: null });
      if (unconfirmed) {
        if (!(await reconcile(unconfirmed))) return;
        continue;
      }
      if (!(await submit(state.store, latestEdit))) return;
    }
  }

  /**
   * Start saving, or ask the running loop for another pass. The loop clears `running` in the
   * same step that it sees no further request, so a call arriving as it finishes is never lost.
   */
  function flush() {
    requested = true;
    running ??= (async () => {
      try {
        while (requested) {
          requested = false;
          await saveLoop();
        }
      } finally {
        running = null;
      }
    })();
    return running;
  }

  function adopt(store: Store) {
    latestEdit = 0;
    savedEdit = 0;
    unconfirmed = null;
    set({ phase: "ready", store, save: "saved", message: null, remote: null });
    keepDraft();
    markSynced(store);
  }

  function restoreDraft(remote: Store) {
    const validation = validateStore(persistence?.read(), { now: null });
    if (!validation.ok || sameStoreContent(validation.store, remote)) return adopt(remote);

    const draft = validation.store;
    latestEdit = 1;
    savedEdit = 0;
    unconfirmed = null;
    if (draft.rev === remote.rev) {
      set({ phase: "ready", store: draft, save: "unsaved", message: MESSAGES.restored, remote: null });
    } else {
      set({ phase: "ready", store: draft, save: "conflict", message: MESSAGES.conflict, remote });
    }
  }

  /** Show the last confirmed copy, read-only, when the server cannot be reached at startup. */
  function showSnapshot() {
    const kept = snapshot?.read() as { store?: unknown; syncedAt?: unknown } | null | undefined;
    const validation = validateStore(kept?.store, { now: null });
    if (!validation.ok || typeof kept?.syncedAt !== "string") return false;
    set({ phase: "ready", store: validation.store, save: "saved", message: null, offline: true, syncedAt: kept.syncedAt });
    return true;
  }

  /** Load the household, restoring any edits this device kept from an earlier unsaved session. */
  async function load() {
    if (running) await running;
    forgotten = false;
    if (!state.store) set({ phase: "loading", message: null });
    const remote = await fetchRemote();
    if (remote.kind === "ok") {
      set({ offline: false });
      restoreDraft(remote.store);
    } else if (remote.kind === "uninitialized") {
      set({ phase: "uninitialized", store: null, message: MESSAGES.uninitialized });
    } else if (state.store) {
      // Keep showing what we have; an offline copy stays offline.
      if (!state.offline) set({ phase: "ready", message: remote.message });
    } else if (!(remote.unreachable && showSnapshot())) {
      set({ phase: "load-error", message: remote.message });
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    load,

    /** Pick up changes from other devices. Does nothing while this device has unconfirmed edits. */
    async refresh() {
      if (state.offline) {
        await load();
        return !state.offline;
      }
      if (state.phase !== "ready" || state.save !== "saved" || running) return false;
      const remote = await fetchRemote();
      const untouched = state.save === "saved" && !running && latestEdit === savedEdit;
      if (remote.kind !== "ok" || !untouched || remote.store.rev === state.store?.rev) return false;
      set({ store: remote.store });
      markSynced(remote.store);
      return true;
    },

    /**
     * Apply an edit and save it. Resolves `ok` only once the server has confirmed a save that
     * includes this edit. A rejected edit that is not `invalid` stays in the draft.
     */
    update(change: (store: Store) => Store): Promise<EditResult> {
      const current = state.store;
      if (state.phase !== "ready" || !current) {
        return Promise.resolve({ ok: false, reason: "not-ready", errors: ["The household data has not loaded."] });
      }
      if (state.offline) return Promise.resolve({ ok: false, reason: "offline", errors: [MESSAGES.offline] });
      if (state.save === "conflict") {
        return Promise.resolve({ ok: false, reason: "conflict", errors: [MESSAGES.conflict] });
      }
      const validation = validateStore({ ...change(current), rev: current.rev }, { now: now() });
      if (!validation.ok) return Promise.resolve({ ok: false, reason: "invalid", errors: validation.errors });

      latestEdit += 1;
      const edit = latestEdit;
      set({ store: validation.store });
      keepDraft();
      const result = new Promise<EditResult>((resolve) => {
        waiters.push({ edit, resolve });
      });
      void flush();
      return result;
    },

    /** Try again after an unsaved state. Checks first whether the earlier attempt actually landed. */
    async retry() {
      if (state.save === "unsaved" && latestEdit > savedEdit) await flush();
      return state.save === "saved";
    },

    /** Deliberately replace this device's edits with the latest household data after a conflict. */
    async discardLocalChanges() {
      if (state.save === "conflict" && state.remote) adopt(state.remote);
      else if (state.save !== "saving") {
        persistence?.write(null);
        await load();
      }
    },

    /**
     * Remove everything this client keeps on the device (the offline copy and any unsaved edits)
     * and stop showing household data. The household itself is untouched, and the browser stays
     * signed in. Call `load` to start again.
     */
    forgetDevice() {
      set({
        phase: "cleared",
        store: null,
        save: "saved",
        message: null,
        remote: null,
        draftKept: true,
        offline: false,
        syncedAt: null,
      });
      forgotten = true;
      latestEdit = savedEdit;
      unconfirmed = null;
      requested = false;
      persistence?.write(null);
      snapshot?.write(null);
      settle(Infinity, { ok: false, reason: "not-ready", errors: ["This device's data was cleared."] });
    },

    /** Upload a prepared WebP and return its immutable `/media/…` path for a recipe to reference. */
    async uploadImage(image: Blob): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
      try {
        const response = await fetcher("/api/images", {
          method: "POST",
          headers: { "Content-Type": "image/webp", ...WRITE_HEADERS },
          body: image,
        });
        const body = (await errorBody(response)) as Partial<ImageResponse & ApiErrorBody>;
        if (response.ok && typeof body.path === "string") return { ok: true, path: body.path };
        return { ok: false, error: body.error ?? "The photo could not be uploaded." };
      } catch {
        return { ok: false, error: "The photo could not be uploaded. Check the connection and try again." };
      }
    },
  };
}

export type StoreClient = ReturnType<typeof createStoreClient>;
