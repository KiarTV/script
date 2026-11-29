import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MacroList } from "./MacroList";
import { useMacros } from "./store";
import type { Macro } from "./types";

afterEach(() => {
  cleanup();
  useMacros.setState({ macros: [], running: [], lastError: null });
});

const autoClick: Macro = {
  id: "1",
  name: "Auto-click",
  version: 1,
  enabled: true,
  trigger: { kind: "hotkey", keys: "Ctrl+Alt+C", mode: "toggle" },
  window: null,
  loop: { every_ms: 80 },
  steps: [{ kind: "do", action: "left_click" }],
  code: null,
  code_manual: false,
  assets: [],
  permissions: ["input"],
};

test("empty list shows the empty state, the legend and the ban warning", () => {
  render(<MacroList />);
  expect(screen.getByText("No macros yet.")).toBeTruthy();
  expect(screen.getByText("Nothing is running.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "How to read a macro" })).toBeTruthy();
  expect(screen.getByText(/get accounts banned/)).toBeTruthy();
});

test("a running macro shows its sentence, switch and live state", () => {
  useMacros.setState({ macros: [autoClick], running: ["1"] });
  render(<MacroList />);
  const card = screen.getByRole("button", { name: "Edit Auto-click" });
  expect(card.textContent).toBe("While Ctrl+Alt+C is on, left-click every 80 ms wherever the mouse is.");
  expect(screen.getByRole("button", { name: "Auto-click is on" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("Running")).toBeTruthy();
  expect(screen.getByText("1 macro is running.")).toBeTruthy();
});
