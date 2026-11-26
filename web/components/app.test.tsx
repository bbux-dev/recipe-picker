import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@shared/types.ts";
import { createMemoryStorage, type MemoryStorage } from "../../server/memory-storage.ts";
import { App } from "@/components/app";
import { createDevice, household, recipe, RECIPES, showDraft, week } from "@/test/household";
import { memoryLocalStorage } from "@/test/support";

// 6:30 pm on Tuesday 2026-11-24 in Los Angeles; already the 25th in UTC.
const NOW = new Date("2026-11-25T02:30:00Z");
// The week being planned on that Tuesday starts on Monday the 23rd.
const WEEK = "2026-11-23";
const PLAN = { mon: "tacos", tue: "pasta", wed: "ramen", thu: "curry" };
const PLAN_DAYS = week(WEEK, PLAN).days;
const DRAFT_KEY = "recipe-picker-plan-v2";

function open(storage: MemoryStorage, local?: ReturnType<typeof memoryLocalStorage>) {
  const device = createDevice(storage, local);
  const view = device.render(<App />);
  return { ...device, ...view, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

// `hidden` so cards can still be inspected while a dialog covers the planner.
const day = (name: string) => screen.getByRole("article", { name, hidden: true });
const dinnerOn = (name: string) => within(day(name)).queryByRole("heading", { level: 2, hidden: true })?.textContent ?? null;
const weekShown = () => ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map(dinnerOn);
const savedWeeks = (storage: MemoryStorage) => storage.current()!.weeks;
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const ready = () => screen.findByRole("region", { name: "Dinner plan for the week" });

function withUsual(usualDinners: Store["settings"]["usualDinners"], overrides: Partial<Store> = {}) {
  return household({ settings: { timeZone: "America/Los_Angeles", repeatCooldownDays: 7, usualDinners }, ...overrides });
}

async function openMenuItem(user: User, name: RegExp) {
  await user.click(screen.getByRole("button", { name: "Open menu" }));
  await user.click(screen.getByRole("menuitem", { name }));
}

/** Open the choices for a day, whether it has a dinner yet or not. */
async function choose(user: User, name: string) {
  await user.click(within(day(name)).getByRole("button", { name: new RegExp(`^(Change|Choose) dinner for ${name}$`) }));
  return screen.getByRole("dialog", { name: `${name} dinner` });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  window.localStorage.clear();
  showDraft(WEEK, PLAN);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("starting up", () => {
  it("shows the week's days with their dates, and when each recipe was last cooked", async () => {
    const storage = createMemoryStorage(household({ weeks: [week("2026-11-16", { thu: "tacos", fri: "pasta" })] }));
    open(storage);

    expect(screen.getByRole("status").textContent).toContain("Loading");
    await ready();
    expect(weekShown()).toEqual(["Tacos", "Pasta", "Ramen", "Curry", null, null, null]);
    expect(screen.getByText(/This week · Nov 23 – Nov 29/)).toBeTruthy();
    expect(day("Monday").textContent).toContain("Nov 23");
    expect(day("Tuesday").textContent).toContain("Today");
    expect(within(day("Monday")).getByText("Cooked 5 days ago")).toBeTruthy();
    expect(within(day("Wednesday")).getByText("Not cooked yet")).toBeTruthy();
    expect(screen.getByText(/Not saved yet/)).toBeTruthy();
  });

  it("starts a new week with the usual dinners and suggestions for the other weeknights", async () => {
    window.localStorage.clear();
    const salmon = recipe("salmon", "Salmon with Veggie", "American");
    open(createMemoryStorage(withUsual({ mon: { kind: "recipe", recipeId: "salmon" }, fri: { kind: "out" } }, { recipes: [...RECIPES, salmon] })));
    await ready();

    const shown = weekShown();
    expect(shown[0]).toBe("Salmon with Veggie");
    expect(shown[4]).toBe("Eat out");
    expect(shown.slice(5)).toEqual([null, null]);
    const suggested = shown.slice(1, 4);
    expect(new Set(suggested).size).toBe(3);
    expect(suggested.every((name) => RECIPES.some((entry) => entry.name === name))).toBe(true);
    // The usual dinners are kept through a shuffle, and marked as every week's.
    expect(within(day("Monday")).getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
    expect(within(day("Monday")).getByRole("button", { name: "Every Monday" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(day("Friday")).getByRole("button", { name: "Every Friday" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(day("Tuesday")).getByRole("button", { name: "Every Tuesday" }).getAttribute("aria-pressed")).toBe("false");
    expect(within(day("Saturday")).getByText("Nothing planned.")).toBeTruthy();
  });

  it("plans the coming week when opened on a Saturday or Sunday", async () => {
    window.localStorage.clear();
    vi.setSystemTime(new Date("2026-11-28T18:00:00Z")); // Saturday morning in Los Angeles
    open(createMemoryStorage(household()));
    await ready();

    expect(screen.getByText(/Next week · Nov 30 – Dec 6/)).toBeTruthy();
    expect(day("Monday").textContent).toContain("Nov 30");
    expect(weekShown().slice(0, 4).every(Boolean)).toBe(true);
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

    await ready();
    expect(weekShown().slice(0, 4)).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);
  });
});

describe("planning the week", () => {
  it("saves nothing while suggestions are viewed, kept, and shuffled", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await ready();

    await user.click(within(day("Monday")).getByRole("checkbox"));
    await user.click(button("Shuffle unlocked meals"));
    await user.click(button("Tacos"));
    await user.click(screen.getByRole("button", { name: "Close recipe" }));

    expect(connection.puts()).toBe(0);
    expect(storage.current()).toEqual(household());
    expect(screen.queryByRole("button", { name: /Cooked this/ })).toBeNull();
  });

  it("keeps the days marked to keep through a shuffle and replaces the others", async () => {
    // Enough recipes that both unlocked nights can change.
    const recipes = [...RECIPES, recipe("burgers", "Burgers", "American"), recipe("stew", "Stew", "Irish")];
    const { user } = open(createMemoryStorage(household({ recipes })));
    await ready();
    await user.click(within(day("Monday")).getByRole("checkbox"));
    await user.click(within(day("Wednesday")).getByRole("checkbox"));

    await user.click(button("Shuffle unlocked meals"));

    const shown = weekShown();
    expect([shown[0], shown[2]]).toEqual(["Tacos", "Ramen"]);
    expect(["Quiche", "Burgers", "Stew"]).toEqual(expect.arrayContaining([shown[1], shown[3]]));
    expect(shown.slice(4)).toEqual([null, null, null]);
  });

  it("saves the plan for the household only when asked, and then shows it as saved", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await ready();

    await user.click(button("Save this week's plan"));

    await waitFor(() => expect(savedWeeks(storage)).toEqual([{ weekOf: WEEK, days: PLAN_DAYS }]));
    expect(await screen.findByText(/This plan is saved for the household/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save this week's plan" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Shuffle unlocked meals" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(weekShown().slice(0, 4)).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);
  });

  it("puts a chosen recipe on a day, and keeps it through a shuffle", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await ready();

    const choices = await choose(user, "Wednesday");
    expect(within(choices).getByRole("button", { name: /^Ramen/ }).getAttribute("aria-pressed")).toBe("true");
    await user.type(within(choices).getByLabelText("Search recipes"), "qui");
    await user.click(within(choices).getByRole("button", { name: /^Quiche/ }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(dinnerOn("Wednesday")).toBe("Quiche");
    expect(within(day("Wednesday")).getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
    await user.click(button("Shuffle unlocked meals"));
    expect(dinnerOn("Wednesday")).toBe("Quiche");
    expect(connection.puts()).toBe(0);
  });

  it("plans a dinner out somewhere new, remembers the place, and offers it next time", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await ready();

    let choices = await choose(user, "Friday");
    await user.type(within(choices).getByLabelText("Somewhere new"), " Andy's Sushi ");
    await user.click(within(choices).getByRole("button", { name: "Eat here" }));

    expect(dinnerOn("Friday")).toBe("Andy's Sushi");
    expect(within(day("Friday")).getByText("Eating out")).toBeTruthy();
    await waitFor(() => expect(storage.current()!.places).toEqual(["Andy's Sushi"]));
    // The place is remembered, but the week itself is still not saved.
    expect(savedWeeks(storage)).toEqual([]);

    choices = await choose(user, "Saturday");
    await user.click(within(choices).getByRole("button", { name: "Andy's Sushi" }));
    expect(dinnerOn("Saturday")).toBe("Andy's Sushi");

    await user.click(button("Save this week's plan"));
    await waitFor(() => expect(savedWeeks(storage)).toHaveLength(1));
    expect(savedWeeks(storage)[0].days).toEqual({
      ...PLAN_DAYS,
      fri: { kind: "out", place: "Andy's Sushi" },
      sat: { kind: "out", place: "Andy's Sushi" },
    });
  });

  it("plans a dinner out before the place is decided", async () => {
    const { user } = open(createMemoryStorage(household()));
    await ready();

    await user.click(within(await choose(user, "Friday")).getByRole("button", { name: "Not sure where yet" }));

    expect(dinnerOn("Friday")).toBe("Eat out");
    expect(within(day("Friday")).getByText("No place chosen yet.")).toBeTruthy();
  });

  it("adds a weekend dinner only when asked, and clears a day back to nothing planned", async () => {
    const { user } = open(createMemoryStorage(household()));
    await ready();
    expect(dinnerOn("Sunday")).toBeNull();

    await user.click(within(await choose(user, "Sunday")).getByRole("button", { name: /^Quiche/ }));
    expect(dinnerOn("Sunday")).toBe("Quiche");

    await user.click(within(await choose(user, "Tuesday")).getByRole("button", { name: "Nothing planned" }));
    expect(dinnerOn("Tuesday")).toBeNull();
    // A night cleared by hand stays clear when the rest is shuffled.
    await user.click(button("Shuffle unlocked meals"));
    expect(dinnerOn("Tuesday")).toBeNull();
    expect(dinnerOn("Sunday")).toBe("Quiche");
  });

  it("changes nothing when the choices are cancelled or dismissed", async () => {
    const { user } = open(createMemoryStorage(household()));
    await ready();

    await user.click(within(await choose(user, "Monday")).getByRole("button", { name: "Cancel" }));
    await choose(user, "Monday");
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(weekShown().slice(0, 4)).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);
  });

  it("picks a recipe for a day that is not already in the week", async () => {
    const { user } = open(createMemoryStorage(household()));
    await ready();

    await user.click(within(await choose(user, "Thursday")).getByRole("button", { name: "Pick for me" }));

    // Quiche is the only recipe not on another night.
    expect(dinnerOn("Thursday")).toBe("Quiche");
  });

  it("says so when no other recipe fits, and leaves the day as it was", async () => {
    const { user } = open(createMemoryStorage(household({ recipes: RECIPES.slice(0, 4) })));
    await ready();

    const choices = await choose(user, "Thursday");
    await user.click(within(choices).getByRole("button", { name: "Pick for me" }));

    expect(within(choices).getByText(/No other recipe fits/)).toBeTruthy();
    expect(dinnerOn("Thursday")).toBe("Curry");
  });

  it("explains nights it could not fill", async () => {
    window.localStorage.clear();
    open(createMemoryStorage(household({ recipes: RECIPES.slice(0, 2) })));
    await ready();

    expect(weekShown().filter(Boolean)).toHaveLength(2);
    expect(screen.getByText(/There were not enough recipes that fit together to fill every night/)).toBeTruthy();
  });

  it("marks a recent meal it had to fall back on", async () => {
    window.localStorage.clear();
    const lastWeek = week("2026-11-16", { tue: "tacos", wed: "pasta", thu: "ramen", fri: "curry" });
    open(createMemoryStorage(household({ recipes: RECIPES.slice(0, 4), weeks: [lastWeek] })));
    await ready();

    expect(screen.getAllByText("Recent repeat")).toHaveLength(4);
    expect(screen.getByText(/cooked in the 7 days before this week/)).toBeTruthy();
  });
});

describe("a dinner we have every week", () => {
  it("starts later weeks with it once a day is marked, and stops when unmarked", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await ready();

    await user.click(within(day("Monday")).getByRole("button", { name: "Every Monday" }));

    await waitFor(() => expect(storage.current()!.settings.usualDinners).toEqual({ mon: { kind: "recipe", recipeId: "tacos" } }));
    expect(within(day("Monday")).getByRole("button", { name: "Every Monday" }).getAttribute("aria-pressed")).toBe("true");
    // Marking a usual dinner does not save this week's plan.
    expect(savedWeeks(storage)).toEqual([]);

    await user.click(button("Next week"));
    expect(dinnerOn("Monday")).toBe("Tacos");
    expect(within(day("Monday")).getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
    expect(weekShown().slice(1, 4)).not.toContain("Tacos");

    await user.click(within(day("Monday")).getByRole("button", { name: "Every Monday" }));
    await waitFor(() => expect(storage.current()!.settings.usualDinners).toEqual({}));
  });

  it("can be a place to eat out, and a different dinner that week leaves the usual one alone", async () => {
    const storage = createMemoryStorage(withUsual({ fri: { kind: "out" } }, { places: ["Andy's Sushi"] }));
    const { user } = open(storage);
    await ready();
    showDraft(WEEK, PLAN);

    await user.click(within(await choose(user, "Friday")).getByRole("button", { name: "Andy's Sushi" }));
    expect(within(day("Friday")).getByRole("button", { name: "Every Friday" }).getAttribute("aria-pressed")).toBe("false");
    expect(storage.current()!.settings.usualDinners).toEqual({ fri: { kind: "out" } });

    await user.click(within(day("Friday")).getByRole("button", { name: "Every Friday" }));
    await waitFor(() =>
      expect(storage.current()!.settings.usualDinners).toEqual({ fri: { kind: "out", place: "Andy's Sushi" } }),
    );
  });
});

describe("a saved week", () => {
  const savedHome = () => household({ weeks: [week(WEEK, PLAN, { fri: true })] });

  it("shows the household's plan rather than this device's draft", async () => {
    showDraft(WEEK, { mon: "quiche" });
    open(createMemoryStorage(savedHome()));
    await ready();

    expect(weekShown()).toEqual(["Tacos", "Pasta", "Ramen", "Curry", "Eat out", null, null]);
    expect(screen.getByText(/This plan is saved for the household/)).toBeTruthy();
  });

  it("saves a change to one day straight away", async () => {
    const storage = createMemoryStorage(savedHome());
    const { user } = open(storage);
    await ready();

    await user.click(within(await choose(user, "Wednesday")).getByRole("button", { name: /^Quiche/ }));
    await waitFor(() => expect(savedWeeks(storage)[0].days.wed).toEqual({ kind: "recipe", recipeId: "quiche" }));

    const choices = await choose(user, "Friday");
    await user.type(within(choices).getByLabelText("Somewhere new"), "Thai Palace");
    await user.click(within(choices).getByRole("button", { name: "Eat here" }));
    await waitFor(() => expect(savedWeeks(storage)[0].days.fri).toEqual({ kind: "out", place: "Thai Palace" }));
    expect(storage.current()!.places).toEqual(["Thai Palace"]);

    await user.click(within(await choose(user, "Monday")).getByRole("button", { name: "Nothing planned" }));
    await waitFor(() => expect(savedWeeks(storage)[0].days.mon).toBeUndefined());
    expect(savedWeeks(storage)[0].days.tue).toEqual({ kind: "recipe", recipeId: "pasta" });
  });

  it("still shows a recipe that was archived after it was planned", async () => {
    const recipes = RECIPES.map((entry) => (entry.id === "tacos" ? { ...entry, archivedAt: "2026-11-24T00:00:00Z" } : entry));
    open(createMemoryStorage(household({ recipes, weeks: [week(WEEK, PLAN)] })));
    await ready();

    expect(dinnerOn("Monday")).toBe("Tacos");
  });
});

describe("moving between weeks", () => {
  it("suggests a fresh plan for next week and comes back to the week being planned", async () => {
    const storage = createMemoryStorage(household({ weeks: [week(WEEK, PLAN)] }));
    const { user, connection } = open(storage);
    await ready();

    await user.click(button("Next week"));

    expect(screen.getByText(/Next week · Nov 30 – Dec 6/)).toBeTruthy();
    expect(screen.getByText(/Not saved yet/)).toBeTruthy();
    expect(weekShown().slice(0, 4).filter(Boolean)).toHaveLength(4);
    // Quiche was not cooked this week, so it is always among next week's suggestions.
    expect(weekShown()).toContain("Quiche");

    await user.click(button("Back to the week we're planning"));
    expect(screen.getByText(/This week · Nov 23 – Nov 29/)).toBeTruthy();
    expect(weekShown().slice(0, 4)).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);
    expect(connection.puts()).toBe(0);
  });

  it("opens an unplanned past week empty, to be filled in and saved", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await ready();

    await user.click(button("Previous week"));

    expect(screen.getByText(/Week of · Nov 16 – Nov 22/)).toBeTruthy();
    expect(weekShown()).toEqual([null, null, null, null, null, null, null]);
    expect(screen.getByText(/No plan was saved for this week/)).toBeTruthy();
    expect(button("Shuffle unlocked meals").disabled).toBe(true);

    await user.click(within(await choose(user, "Thursday")).getByRole("button", { name: /^Ramen/ }));
    await user.click(button("Save this week's plan"));
    await waitFor(() => expect(savedWeeks(storage)).toEqual([week("2026-11-16", { thu: "ramen" })]));
  });
});

describe("dinner history", () => {
  const weeks = [
    week(WEEK, { mon: "tacos", tue: "pasta", thu: "curry" }, { fri: "Andy's Sushi" }),
    week("2026-11-16", { wed: "ramen" }, { fri: "Thai Palace", sat: true }),
  ];

  /** The grid as text: one row per week, the week label first, then Monday to Sunday. */
  const gridRows = () =>
    within(screen.getByRole("dialog", { name: "Dinner history" }))
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));
  const weekLabels = () =>
    within(screen.getByRole("dialog", { name: "Dinner history" }))
      .getAllByRole("rowheader")
      .map((header) => header.textContent);

  it("shows the last weeks as a grid, one row per week and a column per day, newest first", async () => {
    const { user } = open(createMemoryStorage(household({ weeks })));
    await ready();
    await openMenuItem(user, /Dinner history/);

    const history = screen.getByRole("dialog", { name: "Dinner history" });
    expect(within(history).getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "Week of", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun",
    ]);
    // Eight weeks by default, ending with this one; weeks nobody planned are empty rows.
    expect(weekLabels()).toEqual(["Nov 23", "Nov 16", "Nov 9", "Nov 2", "Oct 26", "Oct 19", "Oct 12", "Oct 5"]);
    expect(gridRows().slice(0, 3)).toEqual([
      // Today is Tuesday: Thursday and Friday are still ahead, so they are marked as planned.
      ["Tacos", "Pasta", "–", "Curryplanned", "Andy's Sushiplanned", "–", "–"],
      ["–", "–", "Ramen", "–", "Thai Palace", "Ate out", "–"],
      ["–", "–", "–", "–", "–", "–", "–"],
    ]);
    expect(within(history).getByText("3 cooked at home and 2 eaten out in these 8 weeks.")).toBeTruthy();
    expect(within(history).getByText(/Pasta ×1 · Ramen ×1 · Tacos ×1/)).toBeTruthy();
  });

  it("offers the other half of the week in place of sideways scrolling on a phone", async () => {
    const { user } = open(createMemoryStorage(household({ weeks })));
    await ready();
    await openMenuItem(user, /Dinner history/);
    const history = screen.getByRole("dialog", { name: "Dinner history" });
    expect(within(history).queryByRole("button", { name: "Show Monday to Thursday" })).toBeNull();

    await user.click(within(history).getByRole("button", { name: "Show Friday to Sunday" }));
    expect(within(history).queryByRole("button", { name: "Show Friday to Sunday" })).toBeNull();

    await user.click(within(history).getByRole("button", { name: "Show Monday to Thursday" }));
    expect(within(history).getByRole("button", { name: "Show Friday to Sunday" })).toBeTruthy();
    // Wider screens show all seven days whichever half a phone would be on.
    expect(gridRows()[0]).toHaveLength(7);
  });

  it("goes back as many weeks as asked", async () => {
    const old = week("2026-09-28", { mon: "quiche" });
    const { user } = open(createMemoryStorage(household({ weeks: [...weeks, old] })));
    await ready();
    await openMenuItem(user, /Dinner history/);
    const history = screen.getByRole("dialog", { name: "Dinner history" });

    await user.click(within(history).getByRole("button", { name: "4 weeks" }));
    expect(weekLabels()).toEqual(["Nov 23", "Nov 16", "Nov 9", "Nov 2"]);

    await user.click(within(history).getByRole("button", { name: "12 weeks" }));
    expect(weekLabels()).toHaveLength(12);

    // "All" reaches back to the earliest saved week and no further.
    await user.click(within(history).getByRole("button", { name: "All" }));
    expect(weekLabels()).toHaveLength(9);
    expect(weekLabels().at(-1)).toBe("Sep 28");
    expect(gridRows().at(-1)![0]).toBe("Quiche");
  });

  it("filters to dinners cooked at home or to eating out", async () => {
    const { user } = open(createMemoryStorage(household({ weeks })));
    await ready();
    await openMenuItem(user, /Dinner history/);
    const history = screen.getByRole("dialog", { name: "Dinner history" });

    await user.click(within(history).getByRole("button", { name: "Cooked at home" }));
    expect(gridRows().slice(0, 2)).toEqual([
      ["Tacos", "Pasta", "–", "Curryplanned", "–", "–", "–"],
      ["–", "–", "Ramen", "–", "–", "–", "–"],
    ]);

    await user.click(within(history).getByRole("button", { name: "Eating out" }));
    expect(gridRows().slice(0, 2)).toEqual([
      ["–", "–", "–", "–", "Andy's Sushiplanned", "–", "–"],
      ["–", "–", "–", "–", "Thai Palace", "Ate out", "–"],
    ]);

    await user.click(within(history).getByRole("button", { name: "Everything" }));
    expect(gridRows()[1]).toEqual(["–", "–", "Ramen", "–", "Thai Palace", "Ate out", "–"]);
  });

  it("counts a plan as history without any further step, and not before it is saved", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await ready();

    await openMenuItem(user, /Dinner history/);
    expect(screen.getByText(/Nothing yet. Save a week's plan/)).toBeTruthy();
    expect(gridRows()[0]).toEqual(["–", "–", "–", "–", "–", "–", "–"]);
    await user.click(screen.getByRole("button", { name: "Close dinner history" }));

    await user.click(button("Save this week's plan"));
    await waitFor(() => expect(savedWeeks(storage)).toHaveLength(1));
    await openMenuItem(user, /Dinner history/);

    expect(gridRows()[0]).toEqual(["Tacos", "Pasta", "Ramenplanned", "Curryplanned", "–", "–", "–"]);
    expect(screen.getByText("2 cooked at home and 0 eaten out in these 8 weeks.")).toBeTruthy();
  });

  it("opens a past week on the planning screen, where a day can be corrected", async () => {
    const storage = createMemoryStorage(household({ weeks }));
    const { user } = open(storage);
    await ready();
    await openMenuItem(user, /Dinner history/);

    await user.click(screen.getByRole("button", { name: "Open the week of Nov 16" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(weekShown()).toEqual([null, null, "Ramen", null, "Thai Palace", "Eat out", null]);
    await user.click(within(await choose(user, "Saturday")).getByRole("button", { name: /^Quiche/ }));
    await waitFor(() => expect(savedWeeks(storage)[0].days.sat).toEqual({ kind: "recipe", recipeId: "quiche" }));
  });

  it("shows a renamed recipe under its new name", async () => {
    const recipes = RECIPES.map((entry) => (entry.id === "tacos" ? { ...entry, name: "Fish tacos" } : entry));
    const { user } = open(createMemoryStorage(household({ recipes, weeks })));
    await ready();
    await openMenuItem(user, /Dinner history/);

    expect(within(screen.getByRole("dialog", { name: "Dinner history" })).getByText("Fish tacos")).toBeTruthy();
  });
});

describe("places we eat out", () => {
  it("adds and removes places, and refuses a repeat", async () => {
    const storage = createMemoryStorage(household({ places: ["Thai Palace"], weeks: [week("2026-11-16", {}, { fri: "Thai Palace" })] }));
    const { user } = open(storage);
    await ready();
    await openMenuItem(user, /Places we eat out/);
    const places = screen.getByRole("dialog", { name: "Places we eat out" });

    await user.type(within(places).getByLabelText("Add a place"), "thai palace");
    expect(within(places).getByText("That place is already on the list.")).toBeTruthy();
    expect((within(places).getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);

    await user.clear(within(places).getByLabelText("Add a place"));
    await user.type(within(places).getByLabelText("Add a place"), "Andy's Sushi{Enter}");
    await waitFor(() => expect(storage.current()!.places).toEqual(["Andy's Sushi", "Thai Palace"]));
    expect(within(places).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Andy's Sushi", "Thai Palace"]);

    await user.click(within(places).getByRole("button", { name: "Remove Thai Palace" }));
    await waitFor(() => expect(storage.current()!.places).toEqual(["Andy's Sushi"]));
    // The dinner already planned there keeps its name.
    expect(savedWeeks(storage)[0].days.fri).toEqual({ kind: "out", place: "Thai Palace" });
  });
});

describe("more than one device", () => {
  it("shows the plan another device saved when this one comes back into view", async () => {
    const storage = createMemoryStorage(household());
    open(storage);
    await ready();

    const other = createDevice(storage, memoryLocalStorage());
    await other.client.load();
    await other.client.update((store) => ({ ...store, weeks: [week(WEEK, { mon: "quiche" }, { fri: "Andy's Sushi" })] }));

    fireEvent.focus(window);

    await waitFor(() => expect(weekShown()).toEqual(["Quiche", null, null, null, "Andy's Sushi", null, null]));
    expect(screen.getByText(/This plan is saved for the household/)).toBeTruthy();
  });

  it("does not save over a change made elsewhere, and keeps this device's plan to save afterwards", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await ready();
    const other = createDevice(storage, memoryLocalStorage());
    await other.client.load();
    await other.client.update((store) => ({ ...store, places: ["Andy's Sushi"] }));

    await user.click(button("Save this week's plan"));

    expect((await screen.findByRole("alert")).textContent).toContain("Changed elsewhere");
    expect(savedWeeks(storage)).toEqual([]);
    expect(screen.getByText(/has not reached the household yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export my copy" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Discard my changes" }));
    // The plan is still on this device as a draft, and can now be saved on top of the other change.
    await waitFor(() => expect(button("Save this week's plan").disabled).toBe(false));
    expect(weekShown().slice(0, 4)).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);
    await user.click(button("Save this week's plan"));
    await waitFor(() => expect(savedWeeks(storage)).toEqual([{ weekOf: WEEK, days: PLAN_DAYS }]));
    expect(storage.current()!.places).toEqual(["Andy's Sushi"]);
  });
});

describe("when saving fails", () => {
  it("never claims success, keeps the plan, and saves it exactly once on retry", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await ready();
    connection.failNext("lose-response");

    await user.click(button("Save this week's plan"));

    expect(await screen.findByText(/Couldn't confirm the save/)).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.queryByText(/This plan is saved for the household/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(savedWeeks(storage)).toEqual([{ weekOf: WEEK, days: PLAN_DAYS }]);
    expect(storage.current()).toMatchObject({ rev: 5 });
  });

  it("restores an unsaved plan after the page is reopened", async () => {
    const storage = createMemoryStorage(household());
    const first = open(storage);
    await ready();
    first.connection.failNext("offline");
    await first.user.click(button("Save this week's plan"));
    await screen.findByText(/Couldn't confirm the save/);
    first.unmount();

    const second = open(storage);

    expect(await screen.findByText(/Changes from earlier were not saved/)).toBeTruthy();
    expect(weekShown().slice(0, 4)).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);
    expect(savedWeeks(storage)).toEqual([]);
    await second.user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(savedWeeks(storage)).toHaveLength(1));
  });

  it("shows the last loaded plan read-only when opened offline", async () => {
    const storage = createMemoryStorage(household({ weeks: [week("2026-11-16", { fri: "tacos" })] }));
    const first = open(storage);
    await ready();
    first.unmount();

    const device = createDevice(storage);
    device.connection.failNext("offline");
    device.render(<App />);

    expect(await screen.findByText(/Offline — showing meals as of/)).toBeTruthy();
    expect(within(day("Monday")).getByText("Cooked 4 days ago")).toBeTruthy();
    expect(button("Save this week's plan").disabled).toBe(true);
    expect(button("Every Monday").disabled).toBe(true);

    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/Offline/)).toBeNull());
    expect(button("Save this week's plan").disabled).toBe(false);
  });
});

describe("this device's data", () => {
  const stored = () => household({ places: ["Andy's Sushi"], weeks: [week("2026-11-16", { mon: "tacos" }, { fri: "Andy's Sushi" })] });

  it("exports the whole household as a JSON file", async () => {
    const { user } = open(createMemoryStorage(stored()));
    await ready();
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
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(files[0]);
    });
    expect(JSON.parse(text)).toEqual(stored());
  });

  it("clears what is kept here only after confirming, and never changes the household", async () => {
    const storage = createMemoryStorage(stored());
    const { user, connection } = open(storage);
    await ready();
    window.localStorage.setItem("unrelated", "kept");
    window.localStorage.setItem("recipe-picker-plan-v1", "left by an earlier release");
    const appKeys = () => Object.keys(window.localStorage).filter((key) => key.startsWith("recipe-picker"));
    expect(appKeys()).toContain(DRAFT_KEY);

    await openMenuItem(user, /Clear this device/);
    const prompt = screen.getByRole("alertdialog", { name: "Clear this device's data?" });
    expect(within(prompt).queryByText(/have not been saved/)).toBeNull();
    await user.click(within(prompt).getByRole("button", { name: "Cancel" }));
    expect(appKeys()).toContain(DRAFT_KEY);
    expect(dinnerOn("Monday")).toBe("Tacos");

    await openMenuItem(user, /Clear this device/);
    await user.click(screen.getByRole("button", { name: "Clear this device" }));

    expect(await screen.findByText(/This device's data was cleared/)).toBeTruthy();
    expect(screen.queryByRole("article")).toBeNull();
    expect(appKeys()).toEqual([]);
    expect(window.localStorage.getItem("unrelated")).toBe("kept");
    expect(storage.current()).toEqual(stored());
    expect(connection.puts()).toBe(0);

    // Coming back to the tab must not quietly put the data back.
    fireEvent.focus(window);
    await Promise.resolve();
    expect(appKeys()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Open Recipe Picker again" }));
    await ready();
    expect(weekShown().slice(0, 4).filter(Boolean)).toHaveLength(4);
  });

  it("warns before discarding changes that were never saved", async () => {
    const storage = createMemoryStorage(household());
    const { user, connection } = open(storage);
    await ready();
    connection.failNext("offline", "offline");
    await user.click(button("Save this week's plan"));
    await screen.findByRole("button", { name: "Retry" });

    await openMenuItem(user, /Clear this device/);
    expect(screen.getByText(/have not been saved to the household. Clearing discards them/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Clear this device" }));

    await screen.findByText(/This device's data was cleared/);
    expect(savedWeeks(storage)).toEqual([]);
    expect(Object.keys(window.localStorage).filter((key) => key.startsWith("recipe-picker"))).toEqual([]);
  });
});
