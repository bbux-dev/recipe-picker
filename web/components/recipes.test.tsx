import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStorage, type MemoryStorage } from "../../server/memory-storage.ts";
import { App } from "@/components/app";
import { prepareImage } from "@/lib/image";
import { createDevice, household, recipe, RECIPES, showDraft, week } from "@/test/household";
import { memoryLocalStorage } from "@/test/support";

// The browser's canvas conversion is not available here; everything after it (upload, checks, save) is real.
vi.mock("@/lib/image", () => ({ prepareImage: vi.fn() }));

// 6:30 pm on Tuesday 2026-11-24 in Los Angeles; already the 25th in UTC.
const NOW = new Date("2026-11-25T02:30:00Z");
// The week being planned on that Tuesday starts on Monday the 23rd.
const WEEK = "2026-11-23";
const PLAN = { mon: "tacos", tue: "pasta", wed: "ramen", thu: "curry" };

function webp() {
  const bytes = new Uint8Array(64);
  bytes.set(new TextEncoder().encode("RIFF"), 0);
  bytes.set(new TextEncoder().encode("WEBP"), 8);
  return new Blob([bytes], { type: "image/webp" });
}

function open(storage: MemoryStorage, local?: ReturnType<typeof memoryLocalStorage>) {
  const device = createDevice(storage, local);
  const view = device.render(<App />);
  return { ...device, ...view, user: userEvent.setup() };
}

const recipes = (storage: MemoryStorage) => storage.current()!.recipes;
const named = (storage: MemoryStorage, name: string) => recipes(storage).find((entry) => entry.name === name);
const planNames = () =>
  screen.getAllByRole("heading", { level: 2, hidden: true }).flatMap((heading) =>
    heading.closest("section[aria-label='Dinner plan for the week']") ? [heading.textContent] : [],
  );

async function openMenuItem(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await user.click(screen.getByRole("button", { name: "Open menu" }));
  await user.click(screen.getByRole("menuitem", { name }));
}

async function openAddRecipe(storage: MemoryStorage, local?: ReturnType<typeof memoryLocalStorage>) {
  const opened = open(storage, local);
  await screen.findByRole("heading", { name: "Tacos" });
  await openMenuItem(opened.user, /Add recipe/);
  return { ...opened, form: screen.getByRole("dialog", { name: "Add recipe" }) };
}

async function openCatalog(storage: MemoryStorage) {
  const opened = open(storage);
  await screen.findByRole("heading", { name: "Tacos" });
  await openMenuItem(opened.user, /View All/);
  return { ...opened, catalog: screen.getByRole("dialog", { name: "All meals" }) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(prepareImage).mockReset().mockResolvedValue(webp());
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
  window.localStorage.clear();
  showDraft(WEEK, PLAN);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("adding a recipe", () => {
  it("saves a dinner idea from only a name, and another device sees it", async () => {
    const storage = createMemoryStorage(household());
    const { user, form } = await openAddRecipe(storage);

    await user.type(within(form).getByLabelText("Recipe name"), "Lentil soup");
    await user.click(within(form).getByRole("button", { name: "Save recipe" }));

    await waitFor(() => expect(named(storage, "Lentil soup")).toBeTruthy());
    expect(named(storage, "Lentil soup")).toEqual({
      id: expect.stringMatching(/^lentil-soup-[0-9a-f]{8}$/),
      name: "Lentil soup",
      cuisine: "Various",
      difficulty: "easy",
      dislikedBy: [],
    });
    expect(recipes(storage)).toHaveLength(RECIPES.length + 1);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add recipe" })).toBeNull());
    // Adding a recipe does not disturb the plan on screen.
    expect(planNames()).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);

    cleanup();
    const other = open(storage, memoryLocalStorage());
    await screen.findByRole("heading", { name: "Tacos" });
    await openMenuItem(other.user, /View All/);
    expect(within(screen.getByRole("dialog", { name: "All meals" })).getByRole("button", { name: "Lentil soup" })).toBeTruthy();
  });

  it("saves every detail entered, and shows them when the recipe is opened", async () => {
    const storage = createMemoryStorage(household({ recipes: [...RECIPES, recipe("dal", "Dal", "Indian", { dislikedBy: ["Sam"] })] }));
    const { user, form } = await openAddRecipe(storage);

    await user.type(within(form).getByLabelText("Recipe name"), "Pad thai");
    await user.click(within(form).getByRole("button", { name: /^Medium/ }));
    await user.clear(within(form).getByLabelText("Or enter another cuisine"));
    await user.type(within(form).getByLabelText("Or enter another cuisine"), "Thai");
    await user.click(within(form).getByRole("button", { name: "Sam" }));
    await user.type(within(form).getByLabelText("Add a person"), "Lena{Enter}");
    await user.type(within(form).getByLabelText(/Link to the recipe/), "example.com/pad-thai");
    await user.type(within(form).getByLabelText(/Ingredients/), "rice noodles{Enter}2 eggs");
    await user.type(within(form).getByLabelText(/Instructions/), "Soak the noodles.");
    await user.type(within(form).getByLabelText(/Notes/), "Less sugar");
    await user.type(within(form).getByLabelText(/Season/), "Summer");
    await user.click(within(form).getByRole("button", { name: "Save recipe" }));

    await waitFor(() => expect(named(storage, "Pad thai")).toBeTruthy());
    expect(named(storage, "Pad thai")).toMatchObject({
      cuisine: "Thai",
      difficulty: "medium",
      dislikedBy: ["Sam", "Lena"],
      seasonal: "Summer",
      sourceUrl: "https://example.com/pad-thai",
      ingredients: ["rice noodles", "2 eggs"],
      instructions: "Soak the noodles.",
      notes: "Less sugar",
    });

    await openMenuItem(user, /View All/);
    await user.click(screen.getByRole("button", { name: "Pad thai" }));
    const details = screen.getByRole("dialog", { name: "Pad thai" });
    expect(within(details).getByText("rice noodles")).toBeTruthy();
    expect(within(details).getByText("Soak the noodles.")).toBeTruthy();
    expect(within(details).getByText("Not cooked yet")).toBeTruthy();
    const link = within(details).getByRole("link", { name: "Open the recipe link" });
    expect(link.getAttribute("href")).toBe("https://example.com/pad-thai");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("uploads a chosen photo before saving the recipe that refers to it", async () => {
    const storage = createMemoryStorage(household());
    const { user, form, connection } = await openAddRecipe(storage);

    await user.type(within(form).getByLabelText("Recipe name"), "Lentil soup");
    await user.upload(within(form).getByLabelText("Choose a photo"), new File(["x"], "soup.jpg", { type: "image/jpeg" }));
    expect(within(form).getByRole("img", { name: "Recipe photo" }).getAttribute("src")).toBe("blob:preview");
    expect(connection.requests.some((entry) => entry.startsWith("POST"))).toBe(false);

    await user.click(within(form).getByRole("button", { name: "Save recipe" }));

    await waitFor(() => expect(named(storage, "Lentil soup")).toBeTruthy());
    expect(named(storage, "Lentil soup")!.image).toMatch(/^\/media\/[0-9a-f]{32}\.webp$/);
    const writes = connection.requests.filter((entry) => !entry.startsWith("GET"));
    expect(writes).toEqual(["POST /api/images", "PUT /api/store"]);
  });

  it("saves nothing when the photo cannot be uploaded, and does not upload it twice once it has", async () => {
    const storage = createMemoryStorage(household());
    const { user, form, connection } = await openAddRecipe(storage);
    await user.type(within(form).getByLabelText("Recipe name"), "Lentil soup");
    await user.upload(within(form).getByLabelText("Choose a photo"), new File(["x"], "soup.jpg", { type: "image/jpeg" }));

    connection.failNext("server-error");
    await user.click(within(form).getByRole("button", { name: "Save recipe" }));
    expect((await within(form).findByRole("alert")).textContent).toContain("could not be uploaded");
    expect(recipes(storage)).toHaveLength(RECIPES.length);
    expect(connection.puts()).toBe(0);

    vi.mocked(prepareImage).mockRejectedValueOnce(new Error("Choose an image file."));
    await user.click(within(form).getByRole("button", { name: "Save recipe" }));
    expect((await within(form).findByRole("alert")).textContent).toBe("Choose an image file.");
    expect(recipes(storage)).toHaveLength(RECIPES.length);

    await user.click(within(form).getByRole("button", { name: "Save recipe" }));
    await waitFor(() => expect(named(storage, "Lentil soup")?.image).toMatch(/^\/media\//));
    expect(connection.requests.filter((entry) => entry === "POST /api/images")).toHaveLength(2);
  });

  it("points to the field that needs fixing and saves nothing", async () => {
    const storage = createMemoryStorage(household({ recipes: [...RECIPES, recipe("stew", "Stew", "Irish", { archivedAt: "2026-10-01T00:00:00Z" })] }));
    const { user, form, connection } = await openAddRecipe(storage);
    const name = within(form).getByLabelText("Recipe name");

    await user.click(within(form).getByRole("button", { name: "Save recipe" }));
    expect(within(form).getByRole("alert").textContent).toBe("Give the recipe a name.");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(name);

    await user.type(name, "tacos");
    await user.click(within(form).getByRole("button", { name: "Save recipe" }));
    expect(within(form).getByRole("alert").textContent).toContain("already a recipe called “Tacos”");

    await user.clear(name);
    await user.type(name, "Stew");
    await user.click(within(form).getByRole("button", { name: "Save recipe" }));
    expect(within(form).getByRole("alert").textContent).toContain("archived recipes");

    await user.clear(name);
    await user.type(name, "Soup");
    await user.type(within(form).getByLabelText(/Link to the recipe/), "javascript:alert(1)");
    await user.click(within(form).getByRole("button", { name: "Save recipe" }));
    expect(within(form).getByRole("alert").textContent).toContain("web link");

    expect(connection.puts()).toBe(0);
    expect(recipes(storage)).toHaveLength(RECIPES.length + 1);
  });
});

describe("an unfinished recipe", () => {
  it("is not saved by closing the form, and comes back as a draft until discarded", async () => {
    const storage = createMemoryStorage(household());
    const first = await openAddRecipe(storage);
    await first.user.type(within(first.form).getByLabelText("Recipe name"), "Lentil soup");
    await first.user.type(within(first.form).getByLabelText(/Ingredients/), "lentils");
    await first.user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(first.connection.puts()).toBe(0);
    expect(recipes(storage)).toHaveLength(RECIPES.length);

    // The page is reloaded, as a phone does after switching apps.
    cleanup();
    const { user, form } = await openAddRecipe(storage);
    expect((within(form).getByLabelText("Recipe name") as HTMLInputElement).value).toBe("Lentil soup");
    expect((within(form).getByLabelText(/Ingredients/) as HTMLTextAreaElement).value).toBe("lentils");
    expect(within(form).getByText(/unsaved draft from earlier/)).toBeTruthy();

    await user.click(within(form).getByRole("button", { name: "Discard draft" }));
    expect((within(form).getByLabelText("Recipe name") as HTMLInputElement).value).toBe("");
    await user.click(within(form).getByRole("button", { name: "Close" }));
    await openMenuItem(user, /Add recipe/);
    expect((screen.getByLabelText("Recipe name") as HTMLInputElement).value).toBe("");
    expect(screen.queryByText(/unsaved draft from earlier/)).toBeNull();
  });

  it("starts clean after a recipe is saved", async () => {
    const storage = createMemoryStorage(household());
    const { user, form } = await openAddRecipe(storage);
    await user.type(within(form).getByLabelText("Recipe name"), "Lentil soup");
    await user.click(within(form).getByRole("button", { name: "Save recipe" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await openMenuItem(user, /Add recipe/);
    expect((screen.getByLabelText("Recipe name") as HTMLInputElement).value).toBe("");
  });

  it("can be written while offline but not saved, and is kept as a draft", async () => {
    const storage = createMemoryStorage(household());
    const local = memoryLocalStorage();
    // An earlier visit left this device a copy of the household to show offline.
    open(storage, local);
    await screen.findByRole("heading", { name: "Tacos" });
    cleanup();

    const device = createDevice(storage, local);
    device.connection.failNext("offline");
    device.render(<App />);
    const user = userEvent.setup();
    await screen.findByText(/Offline — showing meals/);
    await openMenuItem(user, /Add recipe/);
    const form = screen.getByRole("dialog", { name: "Add recipe" });

    await user.type(within(form).getByLabelText("Recipe name"), "Lentil soup");
    expect((within(form).getByRole("button", { name: "Save recipe" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(form).getByText(/cannot be saved right now.*kept on this device as a draft/)).toBeTruthy();
    fireEvent.submit(within(form).getByLabelText("Recipe name").closest("form")!);
    expect(device.connection.puts()).toBe(0);
  });
});

describe("editing a recipe", () => {
  it("renames by ID so its history, lock, and place in the plan stay", async () => {
    const lastWeek = week("2026-11-16", { thu: "tacos" });
    const storage = createMemoryStorage(household({ weeks: [lastWeek] }));
    showDraft(WEEK, PLAN, ["mon"]);
    const { user, catalog } = await openCatalog(storage);

    await user.click(within(catalog).getByRole("button", { name: "Edit Tacos" }));
    const form = screen.getByRole("dialog", { name: "Edit recipe" });
    const name = within(form).getByLabelText("Recipe name");
    await user.clear(name);
    await user.type(name, "Fish tacos");
    await user.click(within(form).getByRole("button", { name: /^Hard/ }));
    await user.click(within(form).getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(named(storage, "Fish tacos")).toBeTruthy());
    expect(named(storage, "Fish tacos")).toEqual({ ...RECIPES[0], name: "Fish tacos", difficulty: "hard" });
    expect(recipes(storage)).toHaveLength(RECIPES.length);
    expect(storage.current()!.weeks).toEqual([lastWeek]);

    await waitFor(() => expect(planNames()[0]).toBe("Fish tacos"));
    const monday = screen.getByRole("article", { name: "Monday", hidden: true });
    expect(within(monday).getByRole("heading", { hidden: true }).textContent).toBe("Fish tacos");
    expect(within(monday).getByRole("checkbox", { hidden: true }).getAttribute("aria-checked")).toBe("true");
    expect(within(catalog).getByRole("button", { name: "Fish tacos" })).toBeTruthy();
    expect(within(catalog).queryByRole("button", { name: "Tacos" })).toBeNull();
  });

  it("opens from a suggestion's details and keeps the saved photo when other fields change", async () => {
    const storage = createMemoryStorage(household());
    const { user } = open(storage);
    await user.click(await screen.findByRole("button", { name: "Pasta" }));
    await user.click(within(screen.getByRole("dialog", { name: "Pasta" })).getByRole("button", { name: "Edit" }));

    const form = screen.getByRole("dialog", { name: "Edit recipe" });
    expect(screen.queryByRole("dialog", { name: "Pasta" })).toBeNull();
    await user.type(within(form).getByLabelText(/Notes/), "Use the big pot");
    await user.click(within(form).getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(named(storage, "Pasta")?.notes).toBe("Use the big pot"));
    expect(named(storage, "Pasta")).toEqual({ ...RECIPES[1], notes: "Use the big pot" });
  });

  it("changes nothing when the form is closed without saving", async () => {
    const storage = createMemoryStorage(household());
    const { user, catalog, connection } = await openCatalog(storage);
    await user.click(within(catalog).getByRole("button", { name: "Edit Tacos" }));
    const form = screen.getByRole("dialog", { name: "Edit recipe" });

    await user.type(within(form).getByLabelText("Recipe name"), " supreme");
    await user.click(within(form).getByRole("button", { name: "Close" }));

    expect(connection.puts()).toBe(0);
    expect(named(storage, "Tacos")).toEqual(RECIPES[0]);
    expect(within(catalog).getByRole("button", { name: "Tacos" })).toBeTruthy();
  });

  it("shows when the recipe was last on a saved plan, with no separate way to mark it cooked", async () => {
    const storage = createMemoryStorage(household({ weeks: [week(WEEK, { mon: "pasta" })] }));
    window.localStorage.clear();
    const { user } = open(storage);
    await user.click(await screen.findByRole("button", { name: "Pasta" }));

    const details = screen.getByRole("dialog", { name: "Pasta" });
    expect(within(details).getByText("Cooked yesterday")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Cooked this/ })).toBeNull();
  });
});

describe("archiving a recipe", () => {
  it("takes it out of the catalog, keeps it where it is already planned, and restores it unchanged", async () => {
    const lastWeek = week("2026-11-16", { tue: "tacos" });
    const storage = createMemoryStorage(household({ weeks: [lastWeek] }));
    const { user, catalog } = await openCatalog(storage);

    await user.click(within(catalog).getByRole("button", { name: "Edit Tacos" }));
    await user.click(within(screen.getByRole("dialog", { name: "Edit recipe" })).getByRole("button", { name: "Archive recipe" }));

    await waitFor(() => expect(named(storage, "Tacos")?.archivedAt).toBe(NOW.toISOString()));
    expect(recipes(storage)).toHaveLength(RECIPES.length);
    expect(storage.current()!.weeks).toEqual([lastWeek]);
    await waitFor(() => expect(within(catalog).queryByRole("button", { name: "Tacos" })).toBeNull());
    expect(within(catalog).getByText(`Browse all ${RECIPES.length - 1} recipes in the dinner rotation.`)).toBeTruthy();
    // The plan on screen is not rearranged; the next shuffle or a change of day replaces it.
    expect(planNames()).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);

    const archived = within(catalog).getByRole("region", { name: "Archived recipes" });
    await user.click(within(archived).getByRole("button", { name: "Restore Tacos" }));

    await waitFor(() => expect(named(storage, "Tacos")).toEqual(RECIPES[0]));
    await waitFor(() => expect(within(catalog).getByRole("button", { name: "Tacos" })).toBeTruthy());
    expect(within(catalog).queryByRole("region", { name: "Archived recipes" })).toBeNull();
    expect(planNames()).toEqual(["Tacos", "Pasta", "Ramen", "Curry"]);
  });

  it("is not suggested for a new week, and still shows in history", async () => {
    const storage = createMemoryStorage(
      household({
        recipes: RECIPES.map((entry) => (entry.id === "tacos" ? { ...entry, archivedAt: "2026-11-20T00:00:00Z" } : entry)),
        weeks: [week("2026-11-16", { tue: "tacos" })],
      }),
    );
    window.localStorage.clear();
    const { user } = open(storage);
    await screen.findByRole("heading", { name: "Pasta" });

    expect(planNames().sort()).toEqual(["Curry", "Pasta", "Quiche", "Ramen"]);
    await openMenuItem(user, /Dinner history/);
    expect(within(screen.getByRole("dialog", { name: "Dinner history" })).getByText("Tacos")).toBeTruthy();
  });
});

describe("finding a recipe", () => {
  it("searches by name or cuisine and filters by difficulty", async () => {
    const storage = createMemoryStorage(
      household({ recipes: [...RECIPES, recipe("lasagna", "Lasagna", "Italian", { difficulty: "hard" })] }),
    );
    const { user, catalog } = await openCatalog(storage);
    const shown = () => within(catalog).getAllByRole("article").map((entry) => within(entry).getByRole("heading").textContent);

    expect(shown()).toEqual(["Curry", "Lasagna", "Pasta", "Quiche", "Ramen", "Tacos"]);
    await user.type(within(catalog).getByLabelText("Search recipes"), "ital");
    expect(shown()).toEqual(["Lasagna", "Pasta"]);
    await user.click(within(catalog).getByRole("button", { name: "Hard" }));
    expect(shown()).toEqual(["Lasagna"]);
    await user.clear(within(catalog).getByLabelText("Search recipes"));
    await user.type(within(catalog).getByLabelText("Search recipes"), "zzz");
    expect(within(catalog).getByText("No matching recipes.")).toBeTruthy();
  });
});
