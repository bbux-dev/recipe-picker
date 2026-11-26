import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Recipe } from "@shared/types.ts";
import { MealCard } from "@/components/meal-card";

const tacos: Recipe = {
  id: "tacos",
  name: "Tacos",
  cuisine: "Mexican",
  difficulty: "easy",
  image: "/assets/tacos.webp",
  dislikedBy: [],
};

function renderCard(overrides: Partial<Parameters<typeof MealCard>[0]> = {}) {
  const props = {
    meal: tacos,
    index: 0,
    locked: false,
    lastCooked: "Cooked yesterday",
    canRecord: true,
    onLockChange: vi.fn(),
    onCooked: vi.fn(),
    onView: vi.fn(),
    ...overrides,
  };
  render(<MealCard {...props} />);
  return props;
}

afterEach(cleanup);

describe("MealCard", () => {
  it("renders meal details and exposes the lock action", () => {
    const { onLockChange, onCooked } = renderCard();

    expect(screen.getByRole("heading", { name: "Tacos" })).toBeTruthy();
    expect(screen.getByText("Mexican")).toBeTruthy();
    expect(screen.getByText("Easy night")).toBeTruthy();
    expect(screen.getByText("Cooked yesterday")).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: "Lock Tacos" }));
    expect(onLockChange).toHaveBeenCalledWith("tacos", true);
    expect(onCooked).not.toHaveBeenCalled();
  });

  it("keeps recording a cooked meal separate from locking it", () => {
    const { onLockChange, onCooked } = renderCard();

    fireEvent.click(screen.getByRole("button", { name: "Cooked this: Tacos" }));

    expect(onCooked).toHaveBeenCalledWith(tacos);
    expect(onLockChange).not.toHaveBeenCalled();
  });

  it("disables recording when records cannot be saved, leaving the lock usable", () => {
    const { onLockChange } = renderCard({ canRecord: false });

    expect((screen.getByRole("button", { name: "Cooked this: Tacos" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Lock Tacos" }));
    expect(onLockChange).toHaveBeenCalled();
  });

  it("shows a placeholder for a recipe without a photo", () => {
    renderCard({ meal: { ...tacos, image: undefined } });

    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("heading", { name: "Tacos" })).toBeTruthy();
  });
});
