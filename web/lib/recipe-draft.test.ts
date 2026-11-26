import { describe, expect, it } from "vitest";
import { createRecipeDraftStorage, RECIPE_DRAFT_STORAGE_KEY } from "@/lib/recipe-draft";
import { EMPTY_RECIPE_FORM } from "@/lib/recipes";
import { memoryLocalStorage } from "@/test/support";

const draft = { ...EMPTY_RECIPE_FORM, name: "Soup", ingredients: "water" };

describe("recipe draft storage", () => {
  it("returns the draft for the recipe it was written for, across instances", () => {
    const local = memoryLocalStorage();
    expect(createRecipeDraftStorage(local).write("new", draft)).toBe(true);

    expect(createRecipeDraftStorage(local).read("new")).toEqual(draft);
    expect(createRecipeDraftStorage(local).read("tacos")).toBeNull();
  });

  it("keeps one draft and forgets it when cleared", () => {
    const local = memoryLocalStorage();
    const drafts = createRecipeDraftStorage(local);
    drafts.write("new", draft);
    drafts.write("tacos", { ...draft, name: "Fish tacos" });

    expect(drafts.read("new")).toBeNull();
    expect(drafts.read("tacos")?.name).toBe("Fish tacos");
    drafts.clear();
    expect(drafts.read("tacos")).toBeNull();
    expect(local.items.size).toBe(0);
  });

  it("ignores stored data that is not a usable draft", () => {
    const local = memoryLocalStorage();
    const drafts = createRecipeDraftStorage(local);

    local.setItem(RECIPE_DRAFT_STORAGE_KEY, "{not json");
    expect(drafts.read("new")).toBeNull();
    local.setItem(RECIPE_DRAFT_STORAGE_KEY, JSON.stringify({ target: "new", form: { name: 5 } }));
    expect(drafts.read("new")).toBeNull();
  });

  it("reports when the device cannot keep a draft instead of failing", () => {
    const refusing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    const drafts = createRecipeDraftStorage(refusing);

    expect(drafts.write("new", draft)).toBe(false);
    expect(drafts.read("new")).toBeNull();
    expect(() => drafts.clear()).not.toThrow();
  });
});
