import { expect, test } from "vitest";
import { useTheme } from "./theme";

test("the picked theme lands on <html> and is saved; system falls back to light", () => {
  useTheme.getState().set("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem("macro-tool:theme")).toBe("dark");
  // jsdom has no matchMedia, so "like Windows" resolves to light.
  useTheme.getState().set("system");
  expect(document.documentElement.dataset.theme).toBe("light");
});
