import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStorage, type MemoryStorage } from "../../server/memory-storage.ts";
import { App } from "@/components/app";
import { cooked, createDevice, household, recipe, RECIPES, showPlan } from "@/test/household";
import { memoryLocalStorage } from "@/test/support";

// 6:30 pm on Tuesday 2026-11-24 in Los Angeles; already the 25th in UTC.
const NOW = new Date("2026-11-25T02:30:00Z");
const PLAN = ["tacos", "pasta", "ramen", "curry"];

function open(storage: MemoryStorage, local?: ReturnType<typeof memoryLocalStorage>) {
  const device = createDevice(storage, local);
  const view = device.render(<App />);
  return { ...device, ...view, user: userEvent.setup() };
}

// `hidden` so cards can still be inspected while a dialog covers the planner.
const card = (name: string) => screen.getByRole("heading", { level: 2, name, hidden: true }).closest("article")!;
const saved = (storage: MemoryStorage) => storage.current()!.preparations;

async function openMenuItem(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await user.click(screen.getByRole("button", { name: "Open menu" }));
  await user.click(screen.getByRole("menuitem", { name }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  window.localStorage.clear();
  showPlan(PLAN);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("starting up", () => {
  it("shows the household's suggestions once loaded, with when each was last cooked", async () => {
    const storage = createMemoryStorage(
      household({ preparations: [cooked("p1", "tacos", "2026-11-23"), cooked("p2", "tacos", "2026-11-10")] }),
    );
    open(storage);

    expect(screen.getByRole("status").textContent).toContain("Loading");
    expect(await screen.findAllByRole("heading", { level: 2 })).toHaveLength(4);
    expect(within(card("Tacos")).getByText("Cooked yesterday")).toBeTruthy();
    expect(within(card("Pasta")).getByText("Not cooked yet")).toBeTruthy();
  });

  it("suggests four meals from the household catalog when nothing is cached", async () => {
    window.localStorage.clear();
    open(createMemoryStorage(household()));

    const names = (await screen.findAllByRole("heading", { level: 2 })).map((heading) => heading.textContent);
    expect(new Set(names).size).toBe(4);
    expect(names.every((name) => RECIPES.some((entry) => entry.name === name))).toBe(true);
  });

  it("explains a household that has not been set up, without creating one", async () => {
    const storage = createMemoryStorage(null);
    open(storage);

    expect((await screen.findByRole("alert")).textContent).toContain("No household data has been set up yet.");
    expect(storage.current()).toBeNull();
  });

  it("offers a retry when loading fails", async () => {
    const storage = createMemoryStorage(household());
    const device = createDevice(storage);
    device.connection.failNext("offline");
    device.render(<App />);
    const user = userEvent.setup();

    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load");
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findAllByRole("heading", { level: 2 })).toHaveLength(4);
  });
});

describe("recording a cooked meal", () => {
  it("saves today's date by default and shows it on the card only after the server confirms", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });

    await user.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));
    const dialog = screen.getByRole("dialog", { name: "Cooked this" });
    expect(within(dialog).getByText("Tacos")).toBeTruthy();
    expect((within(dialog).getByLabelText("Date cooked") as HTMLInputElement).value).toBe("2026-11-24");

    const release = connection.hold();
    await user.click(within(dialog).getByRole("button", { name: "Save to history" }));
    expect((within(dialog).getByRole("button", { name: "Saving…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(saved(storage)).toEqual([]);
    release();

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saved(storage)).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        recipeId: "tacos",
        recipeNameAtTime: "Tacos",
        preparedOn: "2026-11-24",
        recordedAt: "2026-11-25T02:30:00.000Z",
      },
    ]);
    expect(within(card("Tacos")).getByText("Cooked today")).toBeTruthy();
    expect(await screen.findByText("Saved")).toBeTruthy();
    // The suggestion stays where it was.
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
      "Tacos",
      "Pasta",
      "Ramen",
      "Curry",
    ]);
  });

  it("records an earlier date with notes", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await screen.findByRole("heading", { name: "Pasta" });

    await user.click(screen.getByRole("button", { name: "Cooked this: Pasta" }));
    fireEvent.change(screen.getByLabelText("Date cooked"), { target: { value: "2026-11-20" } });
    await user.type(screen.getByLabelText(/Notes/), "Added peas");
    await user.click(screen.getByRole("button", { name: "Save to history" }));

    await waitFor(() => expect(saved(storage)).toHaveLength(1));
    expect(saved(storage)[0]).toMatchObject({ recipeId: "pasta", preparedOn: "2026-11-20", notes: "Added peas" });
    expect(await within(card("Pasta")).findByText("Cooked 4 days ago")).toBeTruthy();
  });

  it("refuses a future or missing date beside the field and saves nothing", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });
    await user.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));
    const date = screen.getByLabelText("Date cooked");

    fireEvent.change(date, { target: { value: "2026-11-25" } });
    await user.click(screen.getByRole("button", { name: "Save to history" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose today or an earlier date.");
    expect(date.getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(date, { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "Save to history" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose the date it was cooked.");

    expect(screen.getByRole("dialog", { name: "Cooked this" })).toBeTruthy();
    expect(connection.puts()).toBe(0);
  });

  it("records nothing when the form is cancelled or dismissed", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });

    await user.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));
    await user.type(screen.getByLabelText(/Notes/), "Never mind");
    await user.click(screen.getAllByRole("button", { name: "Cancel" })[1]);
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));
    expect((screen.getByLabelText(/Notes/) as HTMLTextAreaElement).value).toBe("");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();

    expect(connection.puts()).toBe(0);
    expect(saved(storage)).toEqual([]);
  });

  it("creates no record from keeping or shuffling suggestions", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });

    await user.click(screen.getByRole("checkbox", { name: "Lock Tacos" }));
    await user.click(screen.getByRole("button", { name: "Shuffle unlocked meals" }));

    expect(screen.getAllByRole("heading", { level: 2 })[0].textContent).toBe("Tacos");
    expect(connection.puts()).toBe(0);
    expect(saved(storage)).toEqual([]);
    expect(within(card("Tacos")).getByText("Not cooked yet")).toBeTruthy();
  });

  it("records a meal from the full catalog that was not suggested", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });

    await openMenuItem(user, /View All/);
    const catalog = screen.getByRole("dialog", { name: "All meals" });
    expect(within(catalog).getAllByRole("article")).toHaveLength(5);
    await user.click(within(catalog).getByRole("button", { name: "Cooked this: Quiche" }));
    await user.click(screen.getByRole("button", { name: "Save to history" }));

    await waitFor(() => expect(saved(storage)).toHaveLength(1));
    expect(saved(storage)[0]).toMatchObject({ recipeId: "quiche", recipeNameAtTime: "Quiche", preparedOn: "2026-11-24" });
    expect(await within(catalog).findByText(/Cooked today/)).toBeTruthy();
  });
});

describe("cooking history", () => {
  const history = [
    cooked("p1", "tacos", "2026-11-23", { notes: "Extra salsa" }),
    cooked("p2", "pasta", "2026-11-23"),
    cooked("p3", "tacos", "2026-11-10"),
  ];

  async function openHistory(storage: MemoryStorage) {
    const opened = open(storage);
    await screen.findByRole("heading", { name: "Ramen" });
    await openMenuItem(opened.user, /Cooking history/);
    return { ...opened, dialog: screen.getByRole("dialog", { name: "Cooking history" }) };
  }

  it("lists what was cooked by day, newest first, and filters by recipe", async () => {
    const { user, dialog } = await openHistory(createMemoryStorage(household({ preparations: history })));

    expect(within(dialog).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Monday, November 23",
      "Tuesday, November 10",
    ]);
    expect(within(dialog).getByText("Extra salsa")).toBeTruthy();
    expect(within(dialog).getByText("3 meals recorded.")).toBeTruthy();

    await user.selectOptions(within(dialog).getByLabelText("Show"), "Pasta");
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(1);
    expect(within(dialog).getAllByRole("heading", { level: 3 })).toHaveLength(1);
  });

  it("explains an empty history", async () => {
    const { dialog } = await openHistory(createMemoryStorage(household()));

    expect(within(dialog).getByText(/Nothing recorded yet/)).toBeTruthy();
  });

  it("corrects a record's date and notes without changing which record it is", async () => {
    const storage = createMemoryStorage(household({ preparations: history }));
    const { user } = await openHistory(storage);

    await user.click(screen.getByRole("button", { name: "Edit Tacos, Nov 23" }));
    const editor = screen.getByRole("dialog", { name: "Edit cooking record" });
    expect((within(editor).getByLabelText("Date cooked") as HTMLInputElement).value).toBe("2026-11-23");
    fireEvent.change(within(editor).getByLabelText("Date cooked"), { target: { value: "2026-11-22" } });
    await user.clear(within(editor).getByLabelText(/Notes/));
    await user.click(within(editor).getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(saved(storage)[0].preparedOn).toBe("2026-11-22"));
    expect(saved(storage)).toEqual([
      { ...history[0], preparedOn: "2026-11-22", notes: undefined },
      history[1],
      history[2],
    ].map((entry) => JSON.parse(JSON.stringify(entry))));
    expect(await screen.findByRole("heading", { level: 3, name: "Sunday, November 22" })).toBeTruthy();
  });

  it("removes a mistaken record and restores the identical record on undo", async () => {
    const storage = createMemoryStorage(household({ preparations: history }));
    const { user, dialog } = await openHistory(storage);

    await user.click(within(dialog).getByRole("button", { name: "Remove Pasta, Nov 23" }));
    await waitFor(() => expect(saved(storage).map((entry) => entry.id)).toEqual(["p1", "p3"]));
    expect(within(dialog).getByText("Removed Pasta from Nov 23.")).toBeTruthy();
    expect(within(card("Pasta")).getByText("Not cooked yet")).toBeTruthy();

    await user.click(within(dialog).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(saved(storage)).toHaveLength(3));
    expect(saved(storage)).toContainEqual(history[1]);
    expect(within(dialog).queryByText(/Removed Pasta/)).toBeNull();
  });

  it("keeps history under a renamed recipe and after a recipe is archived", async () => {
    const recipes = [
      recipe("tacos", "Street Tacos", "Mexican"),
      recipe("pasta", "Pasta", "Italian", { archivedAt: "2026-11-24T00:00:00Z" }),
      ...RECIPES.slice(2),
    ];
    const { dialog } = await openHistory(createMemoryStorage(household({ recipes, preparations: history })));

    const entries = within(dialog).getAllByRole("listitem").map((item) => item.textContent);
    expect(entries.filter((text) => text?.includes("Street Tacos") && text.includes("Recorded as Tacos"))).toHaveLength(2);
    expect(entries.some((text) => text?.includes("Pasta"))).toBe(true);
    // The renamed recipe keeps its slot and its history; the archived one leaves the suggestions.
    expect(within(card("Street Tacos")).getByText("Cooked yesterday")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Pasta", hidden: true })).toBeNull();
  });
});

describe("suggestions and cooking history", () => {
  const names = () => screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

  it("leaves a recently cooked meal out of a new plan when enough others fit", async () => {
    window.localStorage.clear();
    open(createMemoryStorage(household({ preparations: [cooked("p1", "tacos", "2026-11-23")] })));

    await screen.findAllByRole("heading", { level: 2 });
    expect(names().sort()).toEqual(["Curry", "Pasta", "Quiche", "Ramen"]);
    expect(screen.queryByText("Recent repeat")).toBeNull();
  });

  it("suggests a meal cooked again after the household's cooldown has passed", async () => {
    window.localStorage.clear();
    const preparations = [cooked("p1", "tacos", "2026-11-23"), cooked("p2", "pasta", "2026-11-17")];
    open(createMemoryStorage(household({ preparations })));

    await screen.findAllByRole("heading", { level: 2 });
    expect(names().sort()).toEqual(["Curry", "Pasta", "Quiche", "Ramen"]);
    expect(screen.queryByText("Recent repeat")).toBeNull();
  });

  it("falls back to the least recent meal and says so when the others cannot fill the plan", async () => {
    window.localStorage.clear();
    const preparations = [cooked("p1", "tacos", "2026-11-23"), cooked("p2", "pasta", "2026-11-20")];
    open(createMemoryStorage(household({ preparations })));

    await screen.findAllByRole("heading", { level: 2 });
    expect(names().sort()).toEqual(["Curry", "Pasta", "Quiche", "Ramen"]);
    expect(within(card("Pasta")).getByText("Recent repeat")).toBeTruthy();
    expect(screen.getAllByText("Recent repeat")).toHaveLength(1);
    expect(screen.getByText(/Pasta was cooked in the last 7 days/)).toBeTruthy();
  });

  it("keeps the visible plan when a meal is recorded, then replaces that meal on the next shuffle", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });

    await user.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));
    await user.click(screen.getByRole("button", { name: "Save to history" }));
    await waitFor(() => expect(saved(storage)).toHaveLength(1));
    expect(names()).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);

    await user.click(screen.getByRole("button", { name: "Shuffle unlocked meals" }));
    expect(names().sort()).toEqual(["Curry", "Pasta", "Quiche", "Ramen"]);
    expect(screen.queryByText("Recent repeat")).toBeNull();
  });

  it("keeps a locked meal through a shuffle even though it was just cooked", async () => {
    const storage = createMemoryStorage(household({ preparations: [cooked("p1", "tacos", "2026-11-23")] }));
    const { user } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });

    await user.click(screen.getByRole("checkbox", { name: "Lock Tacos" }));
    await user.click(screen.getByRole("button", { name: "Shuffle unlocked meals" }));

    expect(names()[0]).toBe("Tacos");
    expect(names()).toContain("Quiche");
    expect(screen.queryByText("Recent repeat")).toBeNull();
  });

  it("shows fewer meals with the reason when the recipes cannot be combined", async () => {
    window.localStorage.clear();
    const recipes = ["a", "b", "c", "d", "e"].map((id) => recipe(id, `Taco ${id}`, "Mexican"));
    open(createMemoryStorage(household({ recipes })));

    expect(await screen.findAllByRole("heading", { level: 2 })).toHaveLength(1);
    expect(screen.getByText(/Only 1 of your recipes fit together/)).toBeTruthy();
  });

  it("keeps locked meals that a recipe change made incompatible, explains it, and adds no more", async () => {
    const recipes = [
      recipe("tacos", "Tacos", "Mexican", { difficulty: "hard" }),
      recipe("pasta", "Pasta", "Italian", { difficulty: "hard" }),
      recipe("ramen", "Ramen", "Japanese"),
      recipe("curry", "Curry", "Indian"),
      recipe("stew", "Stew", "Irish", { difficulty: "hard" }),
      recipe("quiche", "Quiche", "French"),
      recipe("soup", "Soup", "Thai"),
    ];
    showPlan(PLAN, ["tacos", "pasta"]);
    const { user } = open(createMemoryStorage(household({ recipes })));
    await screen.findByRole("heading", { name: "Tacos" });

    expect(screen.getByText(/The meals you kept include more than one hard meal/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Shuffle unlocked meals" }));

    expect(names().slice(0, 2)).toEqual(["Tacos", "Pasta"]);
    expect(names().slice(2).sort()).toEqual(["Quiche", "Soup"]);
  });
});

describe("more than one device", () => {
  it("shows a meal recorded on another device when this one comes back into view", async () => {
    const storage = createMemoryStorage(household());
    open(storage);
    await screen.findByRole("heading", { name: "Tacos" });

    const other = createDevice(storage, memoryLocalStorage());
    await other.client.load();
    await other.client.update((store) => ({ ...store, preparations: [cooked("p1", "ramen", "2026-11-24")] }));

    fireEvent.focus(window);

    expect(await within(card("Ramen")).findByText("Cooked today")).toBeTruthy();
  });

  it("pauses recording and keeps this device's entry when the household changed elsewhere", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });
    const other = createDevice(storage, memoryLocalStorage());
    await other.client.load();
    await other.client.update((store) => ({ ...store, preparations: [cooked("other", "ramen", "2026-11-24")] }));

    await user.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));
    await user.click(screen.getByRole("button", { name: "Save to history" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Changed elsewhere");
    expect(saved(storage).map((entry) => entry.id)).toEqual(["other"]);
    await user.click(screen.getAllByRole("button", { name: "Cancel" })[1]);
    expect((screen.getByRole("button", { name: "Cooked this: Tacos" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Export my copy" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Discard my changes" }));
    expect(await within(card("Ramen")).findByText("Cooked today")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Cooked this: Tacos" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("when saving fails", () => {
  it("never claims success, keeps the entry, and saves it exactly once on retry", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });
    connection.failNext("lose-response");

    await user.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));
    await user.click(screen.getByRole("button", { name: "Save to history" }));

    expect(await screen.findByText(/Couldn't confirm the save/)).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(saved(storage)).toHaveLength(1);
    expect(storage.current()).toMatchObject({ rev: 5 });
  });

  it("restores an unsaved entry after the page is reopened", async () => {
    const storage = createMemoryStorage(household());
    const first = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });
    first.connection.failNext("offline");
    await first.user.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));
    await first.user.click(screen.getByRole("button", { name: "Save to history" }));
    await screen.findByText(/Couldn't confirm the save/);
    first.unmount();

    const second = open(storage);

    expect(await screen.findByText(/Changes from earlier were not saved/)).toBeTruthy();
    expect(within(card("Tacos")).getByText("Cooked today")).toBeTruthy();
    expect(saved(storage)).toEqual([]);
    await second.user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(saved(storage)).toHaveLength(1));
  });

  it("shows the last loaded meals read-only when opened offline", async () => {
    const storage = createMemoryStorage(household({ preparations: [cooked("p1", "tacos", "2026-11-23")] }));
    const first = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });
    first.unmount();

    const device = createDevice(storage);
    device.connection.failNext("offline");
    device.render(<App />);

    expect(await screen.findByText(/Offline — showing meals as of/)).toBeTruthy();
    expect(within(card("Tacos")).getByText("Cooked yesterday")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Cooked this: Tacos" }) as HTMLButtonElement).disabled).toBe(true);

    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/Offline/)).toBeNull());
    expect((screen.getByRole("button", { name: "Cooked this: Tacos" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("this device's data", () => {
  it("exports the whole household as a JSON file", async () => {
    const stored = household({ preparations: [cooked("p1", "tacos", "2026-11-23")] });
    const { user } = open(createMemoryStorage(stored));
    await screen.findByRole("heading", { name: "Tacos" });
    const files: Blob[] = [];
    URL.createObjectURL = vi.fn((file: Blob) => (files.push(file), "blob:export"));
    URL.revokeObjectURL = vi.fn();
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("recipe-picker-household-rev-4.json");
    });

    await openMenuItem(user, /Export household data/);

    expect(clicked).toHaveBeenCalledTimes(1);
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(files[0]);
    });
    expect(JSON.parse(text)).toEqual(stored);
  });

  it("clears what is kept here only after confirming, and never changes the household", async () => {
    const stored = household({ preparations: [cooked("p1", "tacos", "2026-11-23")] });
    const storage = createMemoryStorage(stored);
    const { user, connection } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });
    window.localStorage.setItem("unrelated", "kept");
    const appKeys = () => Object.keys(window.localStorage).filter((key) => key.startsWith("recipe-picker"));
    expect(appKeys().length).toBeGreaterThanOrEqual(2);

    await openMenuItem(user, /Clear this device/);
    const prompt = screen.getByRole("alertdialog", { name: "Clear this device's data?" });
    expect(within(prompt).queryByText(/have not been saved/)).toBeNull();
    await user.click(within(prompt).getByRole("button", { name: "Cancel" }));
    expect(appKeys().length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("heading", { name: "Tacos" })).toBeTruthy();

    await openMenuItem(user, /Clear this device/);
    await user.click(screen.getByRole("button", { name: "Clear this device" }));

    expect(await screen.findByText(/This device's data was cleared/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Tacos" })).toBeNull();
    expect(appKeys()).toEqual([]);
    expect(window.localStorage.getItem("unrelated")).toBe("kept");
    expect(storage.current()).toEqual(stored);
    expect(connection.puts()).toBe(0);

    // Coming back to the tab must not quietly put the data back.
    fireEvent.focus(window);
    await Promise.resolve();
    expect(appKeys()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Open Recipe Picker again" }));
    expect(await screen.findAllByRole("heading", { level: 2 })).toHaveLength(4);
  });

  it("warns before discarding changes that were never saved", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await screen.findByRole("heading", { name: "Tacos" });
    connection.failNext("offline", "offline");
    await user.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));
    await user.click(screen.getByRole("button", { name: "Save to history" }));
    await screen.findByRole("button", { name: "Retry" });

    await openMenuItem(user, /Clear this device/);
    expect(screen.getByText(/have not been saved to the household. Clearing discards them/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Clear this device" }));

    await screen.findByText(/This device's data was cleared/);
    expect(saved(storage)).toEqual([]);
    expect(Object.keys(window.localStorage).filter((key) => key.startsWith("recipe-picker"))).toEqual([]);
  });
});
