import { afterEach, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MacroList } from "./MacroList";
import { useMacros } from "./store";
import { autoClick } from "./testMacro";

afterEach(() => {
  cleanup();
  useMacros.setState({ macros: [], running: [], lastError: null });
});



test("empty list shows the empty state and the ban warning", () => {
  render(<MacroList />);
  expect(screen.getByText(/No macros yet/)).toBeTruthy();
  expect(screen.getByText("Nothing is running.")).toBeTruthy();
  expect(screen.getByText(/get accounts banned/)).toBeTruthy();
});

test("a running macro: row with keycap and tooltip, lit key with its callout, live state", () => {
  useMacros.setState({ macros: [autoClick], running: ["1"] });
  render(<MacroList />);
  const [row, callout] = screen.getAllByRole("button", { name: "Edit Auto-click" });
  expect(row.textContent).toBe("Auto-click");
  expect(row.getAttribute("title")).toBe("While Ctrl+Alt+C is on, left-click every 80 ms wherever the mouse is.");
  expect(callout.textContent).toBe("Auto-click");
  expect(screen.getAllByText("Ctrl+Alt+C")).toHaveLength(2); // list keycap + callout combo
  expect(screen.getByText("C").className).toContain("bg-lens");
  expect(screen.getByRole("button", { name: "Auto-click is on" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("Auto-click is running.")).toBeTruthy();
});

test("search filters the list by name or hotkey, the keyboard keeps every macro", () => {
  useMacros.setState({ macros: [autoClick, { ...autoClick, id: "2", name: "Auto-fish", trigger: { kind: "hotkey", keys: "F6", mode: "toggle" } }] });
  render(<MacroList />);
  const search = screen.getByRole("searchbox", { name: "Search macros" });
  fireEvent.change(search, { target: { value: "f6" } });
  const list = screen.getByRole("list");
  expect(list.textContent).toContain("Auto-fish");
  expect(list.textContent).not.toContain("Auto-click");
  expect(screen.getAllByRole("button", { name: "Edit Auto-click" })).toHaveLength(1); // its callout
  fireEvent.change(search, { target: { value: "zzz" } });
  expect(screen.getByText("No macro matches “zzz”.")).toBeTruthy();
});
