import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MacroList } from "./MacroList";
import { useMacros } from "./store";
import { autoClick } from "./testMacro";

afterEach(() => {
  cleanup();
  useMacros.setState({ macros: [], running: [], lastError: null });
});



test("empty list shows the empty state and the ban warning", () => {
  render(<MacroList />);
  expect(screen.getByText("No macros yet.")).toBeTruthy();
  expect(screen.getByText("Nothing is running.")).toBeTruthy();
  expect(screen.getByText(/get accounts banned/)).toBeTruthy();
});

test("a running macro is one row: name, short line, sentence as tooltip, switch, live state", () => {
  useMacros.setState({ macros: [autoClick], running: ["1"] });
  render(<MacroList />);
  const row = screen.getByRole("button", { name: "Edit Auto-click" });
  expect(row.textContent).toContain("Auto-click");
  expect(row.textContent).toContain("Ctrl+Alt+C starts and stops it · Any window · 1 step");
  expect(row.getAttribute("title")).toBe("While Ctrl+Alt+C is on, left-click every 80 ms wherever the mouse is.");
  expect(screen.getByRole("button", { name: "Auto-click is on" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("Running")).toBeTruthy();
  expect(screen.getByText("1 macro is running.")).toBeTruthy();
});
