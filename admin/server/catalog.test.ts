import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CatalogStore } from "./catalog";
import type { EditableMeal } from "../shared/types";

let directory: string;
let catalogPath: string;
let assetsPath: string;
let store: CatalogStore;

const tacos: EditableMeal = {
  name: "Tacos",
  ethnicity: "Mexican",
  difficulty: "easy",
  image: "assets/tacos.webp",
  disliked_by: [],
};

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "recipe-admin-"));
  catalogPath = join(directory, "meals.json");
  assetsPath = join(directory, "assets");
  await writeFile(catalogPath, JSON.stringify([tacos]), "utf8");
  store = new CatalogStore({ catalogPath, assetsPath });
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("CatalogStore", () => {
  it("adds a meal and writes its uploaded WebP using a unique filename", async () => {
    const image = Buffer.from("RIFF0000WEBPtest").toString("base64");
    const meals = await store.save({
      originalName: null,
      meal: {
        name: "Vegetable Curry",
        ethnicity: "Indian",
        difficulty: "medium",
        image: "",
        disliked_by: ["Jane"],
      },
      image: { data: image },
    });

    expect(meals).toHaveLength(2);
    expect(meals[1].image).toMatch(/^assets\/vegetable-curry-\d+-[a-f0-9]{6}\.webp$/);
    expect(await readFile(join(directory, meals[1].image), "utf8")).toBe("RIFF0000WEBPtest");
    expect(JSON.parse(await readFile(catalogPath, "utf8"))).toEqual(meals);
  });

  it("updates and removes a meal without deleting its asset", async () => {
    const updated = await store.save({
      originalName: "Tacos",
      meal: { ...tacos, name: "Bean Tacos", difficulty: "medium" },
    });
    expect(updated[0].name).toBe("Bean Tacos");

    const remaining = await store.remove("Bean Tacos");
    expect(remaining).toEqual([]);
  });

  it("rejects duplicate names and asset paths outside the public assets folder", async () => {
    await store.save({ originalName: null, meal: { ...tacos, name: "Soup", image: "assets/soup.webp" } });

    await expect(
      store.save({ originalName: "Soup", meal: { ...tacos, name: "tacos", image: "assets/other.webp" } }),
    ).rejects.toThrow("unique name");
    await expect(
      store.save({ originalName: "Soup", meal: { ...tacos, name: "Soup", image: "../secret.webp" } }),
    ).rejects.toThrow("assets folder");
  });

  it("normalizes optional legacy fields when reading the catalog", async () => {
    await writeFile(
      catalogPath,
      JSON.stringify([{ name: "Soup", ethnicity: "Various", difficulty: "easy", image: "assets/soup.webp" }]),
      "utf8",
    );

    expect(await store.list()).toEqual([
      { name: "Soup", ethnicity: "Various", difficulty: "easy", image: "assets/soup.webp", disliked_by: [] },
    ]);
  });
});
