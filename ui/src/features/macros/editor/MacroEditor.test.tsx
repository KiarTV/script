import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MacroEditor } from "./MacroEditor";
import { useMacros } from "../store";
import type { Macro } from "../types";

vi.mock("../api", () => ({
  api: {
    saveMacro: vi.fn(async (m: Macro) => m),
    previewCode: vi.fn(async () => "-- code"),
  },
}));
const { api } = await import("../api");

afterEach(() => {
  cleanup();
  useMacros.setState({ macros: [], running: [], openId: null });
});

const autoClick: Macro = {
  id: "1",
  name: "Auto-click",
  version: 1,
  enabled: false,
  trigger: { kind: "hotkey", keys: "Ctrl+Alt+C", mode: "toggle" },
  window: null,
  loop: { every_ms: 80 },
  steps: [{ kind: "do", action: "left_click" }],
  code: null,
  code_manual: false,
  assets: [],
  permissions: ["input"],
};

test("editing the hotkey and saving sends the new trigger", async () => {
  useMacros.setState({ macros: [autoClick], openId: "1" });
  render(<MacroEditor saved={autoClick} />);

  fireEvent.change(screen.getByRole("textbox", { name: "Hotkey" }), { target: { value: "F8" } });
  fireEvent.click(screen.getByRole("button", { name: "Hold" }));
  expect(screen.getByText(/While you hold/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("Changes saved.")).toBeTruthy();
  expect(api.saveMacro).toHaveBeenCalledWith(
    expect.objectContaining({ trigger: { kind: "hotkey", keys: "F8", mode: "hold" } }),
  );
});

test("adding a step selects it and shows its settings", () => {
  useMacros.setState({ macros: [autoClick], openId: "1" });
  render(<MacroEditor saved={autoClick} />);
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Press a key" })[0]);
  expect(screen.getByRole("textbox", { name: "Key" })).toBeTruthy();
  expect(document.body.textContent).toContain("left-click, then press E every 80 ms");
});
