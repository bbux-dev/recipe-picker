import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { difficulties, type EditableMeal, type SaveMealRequest } from "../shared/types";

type CatalogStoreOptions = {
  catalogPath: string;
  assetsPath: string;
};

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function requiredText(value: unknown, label: string, maxLength = 120) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`);
  const result = value.trim();
  if (result.length > maxLength) throw new Error(`${label} must be ${maxLength} characters or fewer.`);
  return result;
}

function optionalText(value: unknown, label: string, maxLength = 120) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new Error(`${label} must be text.`);
  const result = value.trim();
  if (result.length > maxLength) throw new Error(`${label} must be ${maxLength} characters or fewer.`);
  return result || undefined;
}

function normalizeImagePath(value: unknown) {
  const image = requiredText(value, "Image", 240).replace(/^\//, "");
  if (!/^assets\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(image)) {
    throw new Error("Image must be a file in the meal assets folder.");
  }
  return image;
}

export function normalizeMeal(value: unknown): EditableMeal {
  if (!value || typeof value !== "object") throw new Error("Meal data is required.");
  const candidate = value as Record<string, unknown>;
  const difficulty = candidate.difficulty;
  if (typeof difficulty !== "string" || !difficulties.includes(difficulty as EditableMeal["difficulty"])) {
    throw new Error("Difficulty must be easy, medium, or hard.");
  }

  if (candidate.disliked_by !== undefined && !Array.isArray(candidate.disliked_by)) {
    throw new Error("Dislikes must be a list of people.");
  }
  const dislikedBy = [...new Set((candidate.disliked_by ?? []).map((person) => requiredText(person, "Person", 60)))];

  const seasonal = optionalText(candidate.seasonal, "Season", 80);
  return {
    name: requiredText(candidate.name, "Name"),
    ethnicity: requiredText(candidate.ethnicity, "Cuisine", 80),
    difficulty: difficulty as EditableMeal["difficulty"],
    image: normalizeImagePath(candidate.image),
    disliked_by: dislikedBy,
    ...(seasonal ? { seasonal } : {}),
  };
}

function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "meal"
  );
}

function decodeWebp(data: unknown) {
  if (typeof data !== "string" || !data) throw new Error("The uploaded image is empty.");
  const buffer = Buffer.from(data, "base64");
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) throw new Error("Images must be smaller than 8 MB.");
  if (buffer.subarray(0, 4).toString("ascii") !== "RIFF" || buffer.subarray(8, 12).toString("ascii") !== "WEBP") {
    throw new Error("The uploaded image could not be converted to WebP.");
  }
  return buffer;
}

export class CatalogStore {
  readonly catalogPath: string;
  readonly assetsPath: string;

  constructor({ catalogPath, assetsPath }: CatalogStoreOptions) {
    this.catalogPath = catalogPath;
    this.assetsPath = assetsPath;
  }

  async list() {
    const contents = await readFile(this.catalogPath, "utf8");
    const parsed: unknown = JSON.parse(contents);
    if (!Array.isArray(parsed)) throw new Error("The meal catalog must contain a JSON array.");
    return parsed.map(normalizeMeal);
  }

  async save(request: SaveMealRequest) {
    const meals = await this.list();
    const meal = normalizeMeal(
      request.image && !request.meal.image ? { ...request.meal, image: "assets/pending-upload.webp" } : request.meal,
    );
    const originalName = request.originalName === null ? null : requiredText(request.originalName, "Original name");
    const existingIndex = originalName === null ? -1 : meals.findIndex(({ name }) => name === originalName);

    if (originalName !== null && existingIndex < 0) throw new Error(`Could not find “${originalName}”. Refresh and try again.`);
    if (meals.some(({ name }, index) => index !== existingIndex && name.toLowerCase() === meal.name.toLowerCase())) {
      throw new Error("Every meal needs a unique name.");
    }

    let createdImagePath: string | undefined;
    if (request.image) {
      const image = decodeWebp(request.image.data);
      const filename = `${slugify(meal.name)}-${Date.now()}-${randomBytes(3).toString("hex")}.webp`;
      await mkdir(this.assetsPath, { recursive: true });
      await writeFile(join(this.assetsPath, filename), image, { flag: "wx" });
      createdImagePath = join(this.assetsPath, filename);
      meal.image = `assets/${filename}`;
    }

    if (originalName === null) meals.push(meal);
    else meals[existingIndex] = meal;

    try {
      await this.writeCatalog(meals);
    } catch (error) {
      if (createdImagePath) await unlink(createdImagePath).catch(() => undefined);
      throw error;
    }
    return meals;
  }

  async remove(nameValue: unknown) {
    const name = requiredText(nameValue, "Name");
    const meals = await this.list();
    const next = meals.filter((meal) => meal.name !== name);
    if (next.length === meals.length) throw new Error(`Could not find “${name}”. Refresh and try again.`);
    await this.writeCatalog(next);
    return next;
  }

  imagePath(filenameValue: string) {
    const filename = basename(filenameValue);
    if (filename !== filenameValue || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(filename)) {
      throw new Error("Invalid image name.");
    }
    return join(this.assetsPath, filename);
  }

  private async writeCatalog(meals: EditableMeal[]) {
    const temporaryPath = join(dirname(this.catalogPath), `.meals-${process.pid}-${Date.now()}.tmp`);
    await writeFile(temporaryPath, `${JSON.stringify(meals, null, 2)}\n`, "utf8");
    await rename(temporaryPath, this.catalogPath);
  }
}
