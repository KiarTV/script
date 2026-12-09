import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MacroList } from "./MacroList";
import { useMacros } from "./store";
import { useBoardPrefs } from "./boardPrefs";
import { autoClick } from "./testMacro";
import type { Macro } from "./types";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));
vi.mock("./api", () => ({
  api: {
    saveMacro: vi.fn(async (m: Macro) => m),
    ghubBacklight: vi.fn(async () => null),
    gkeyBank: vi.fn(async () => 0),
  },
}));
const { api } = await import("./api");

afterEach(() => {
  cleanup();
  vi.mocked(api.saveMacro).mockClear();
  useMacros.setState({ macros: [], running: [], lastError: null, bank: 1, changed: {} });
});

const fish: Macro = { ...autoClick, id: "2", name: "Auto-fish", trigger: { kind: "hotkey", keys: "F16", mode: "toggle" } };


test("empty list shows the empty state", () => {
  render(<MacroList />);
  expect(screen.getByText(/No macros yet/)).toBeTruthy();
});

test("a running macro: row with its key and tooltip, lit key with its callout, live state", () => {
  useMacros.setState({ macros: [autoClick], running: ["1"] });
  render(<MacroList />);
  const [row, callout] = screen.getAllByRole("button", { name: "Edit Auto-click" });
  expect(row.textContent).toBe("Auto-click"); // one line; what it does is the tooltip
  expect(row.getAttribute("title")).toBe("While Ctrl+Alt+C is on, left-click, then wait 80 ms, and start again.");
  expect(callout.textContent).toBe("Auto-click");
  expect(screen.getAllByText("Ctrl+Alt+C")).toHaveLength(2); // list + callout combo
  expect(document.querySelector<HTMLElement>('[data-key="C"]')?.dataset.state).toBe("on");
  expect(screen.queryByRole("button", { name: "Auto-click is on" })).toBeNull(); // on because it's on a key
  expect(screen.getByRole("region", { name: "Your macros" }).textContent).toBe("Auto-clickCtrl+Alt+C"); // name, then its key; no headings or On/Off label
});

test("the list sorts running, on, off, and a click on a key shows only the macros on it", () => {
  useMacros.setState({ macros: [{ ...fish, enabled: false }, autoClick, { ...autoClick, id: "3", name: "Busy" }], running: ["3"] });
  render(<MacroList />);
  const names = () =>
    within(screen.getByRole("region", { name: "Your macros" }))
      .getAllByRole("button", { name: /^Edit / })
      .map((b) => b.getAttribute("aria-label"));
  expect(names()).toEqual(["Edit Busy", "Edit Auto-click", "Edit Auto-fish"]);
  const key = document.querySelector<HTMLElement>('[data-key="C"]');
  if (!key) throw new Error("no C key");
  fireEvent.click(key);
  expect(names()).toEqual(["Edit Busy", "Edit Auto-click"]);
  expect(screen.getByText("Macros on").textContent).toContain("C");
  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(names()).toHaveLength(3);
});

test("search filters the list by name or hotkey, the keyboard keeps every macro", () => {
  useMacros.setState({ macros: [autoClick, fish] });
  render(<MacroList />);
  const search = screen.getByRole("searchbox", { name: "Search macros" });
  fireEvent.change(search, { target: { value: "g4" } });
  const list = screen.getByRole("list");
  expect(list.textContent).toContain("Auto-fish");
  expect(list.textContent).not.toContain("Auto-click");
  expect(screen.getAllByRole("button", { name: "Edit Auto-click" })).toHaveLength(1); // its callout
  fireEvent.change(search, { target: { value: "zzz" } });
  expect(screen.getByText("No macro matches “zzz”.")).toBeTruthy();
});

test("× takes a macro off its key, which turns it off", async () => {
  useMacros.setState({ macros: [autoClick] });
  render(<MacroList />);
  fireEvent.click(screen.getByRole("button", { name: "Take Auto-click off its key" }));
  await waitFor(() =>
    expect(api.saveMacro).toHaveBeenCalledWith(
      expect.objectContaining({ id: "1", enabled: false, trigger: { kind: "hotkey", keys: "", mode: "toggle" } }),
    ),
  );
});

test("replacing frees the key first, then puts the new macro on it and turns it on", async () => {
  const idle = { ...fish, enabled: false, trigger: { kind: "hotkey" as const, keys: "", mode: "hold" as const } };
  useMacros.setState({ macros: [autoClick, idle] });
  await useMacros.getState().assignKey("2", "Ctrl+Alt+C", true);
  const saved = vi.mocked(api.saveMacro).mock.calls.map(([m]) => [m.id, m.enabled, m.trigger.kind === "hotkey" && m.trigger.keys]);
  expect(saved).toEqual([
    ["1", false, ""],
    ["2", true, "Ctrl+Alt+C"],
  ]);
  const placed = useMacros.getState().macros.find((m) => m.id === "2");
  expect(placed?.trigger).toEqual({ kind: "hotkey", keys: "Ctrl+Alt+C", mode: "hold" }); // keeps its mode
});

test("G-keys read as G4 · M1 and the board shows one bank at a time", () => {
  useMacros.setState({ macros: [fish] });
  render(<MacroList />);
  expect(screen.getByRole("list").textContent).toContain("G4 · M1");
  expect(screen.getAllByRole("button", { name: "Edit Auto-fish" })).toHaveLength(2); // row + callout
  fireEvent.click(screen.getByRole("button", { name: "Show G-key macros of bank M2" }));
  expect(screen.getAllByRole("button", { name: "Edit Auto-fish" })).toHaveLength(1);
});

test("the board shows the bank G HUB reports, and a running bank's M-key pulses", () => {
  const m3 = { ...fish, id: "m3", name: "Bank three", trigger: { kind: "hotkey" as const, keys: "Shift+F15", mode: "toggle" as const } };
  useMacros.setState({ macros: [fish, m3] });
  render(<MacroList />);
  const m3Key = screen.getByRole("button", { name: "Show G-key macros of bank M3" });
  expect(m3Key.getAttribute("aria-pressed")).toBe("false");
  act(() => useMacros.setState({ bank: 3 })); // as the "gkey-bank" event does
  expect(m3Key.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getAllByRole("button", { name: "Edit Bank three" })).toHaveLength(2); // row + callout
  act(() => useMacros.setState({ bank: 1, running: ["m3"] }));
  expect(m3Key.className).toContain("live-dot");
});

function dragAutoClickOntoC(interrupt: boolean) {
  useMacros.setState({ macros: [{ ...autoClick, trigger: { kind: "hotkey", keys: "", mode: "toggle" } }] });
  render(<MacroList />);
  const key = document.querySelector<HTMLElement>('[data-key="C"]');
  document.elementFromPoint = () => key;
  fireEvent.pointerDown(screen.getAllByRole("button", { name: "Edit Auto-click" })[0], { button: 0, clientX: 0, clientY: 0 });
  act(() => void window.dispatchEvent(new MouseEvent("pointermove", { clientX: 40, clientY: 40 })));
  if (interrupt) act(() => void window.dispatchEvent(new Event("blur"))); // Alt-Tab mid-drag
  act(() => void window.dispatchEvent(new MouseEvent("pointerup", { clientX: 40, clientY: 40 })));
}

test("dropping a macro on a key puts it there", async () => {
  dragAutoClickOntoC(false);
  await waitFor(() => expect(api.saveMacro).toHaveBeenCalled());
});

test("a drag interrupted by Alt-Tab drops nothing, even on the next release", async () => {
  dragAutoClickOntoC(true);
  await new Promise((r) => setTimeout(r, 0));
  expect(api.saveMacro).not.toHaveBeenCalled();
  expect(document.querySelector(".pointer-events-none.fixed")).toBeNull(); // no ghost left behind
});

test("a macro that stopped stays flagged until you point at its row", () => {
  useMacros.setState({ macros: [autoClick], changed: { "1": { running: false, at: Date.now() - 120_000, ran: 80_000 } } });
  render(<MacroList />);
  const note = screen.getByText(/^Stopped/);
  expect(note.textContent).toBe("Stopped 2 min ago, ran for 1 min 20 s");
  const row = note.closest("li");
  expect(row).toBeTruthy();
  if (row) fireEvent.mouseEnter(row);
  expect(screen.queryByText(/^Stopped/)).toBeNull();
  expect(useMacros.getState().changed).toEqual({});
});

test("a running G-key macro glows in its colour on its bank, and yellow while another bank is on", () => {
  useBoardPrefs.setState({ photo: false }); // the drawn board shows a key's light under its cap
  useMacros.setState({ macros: [{ ...fish, light: { color: "#ff0000" } }], running: ["2"], bank: 2 });
  render(<MacroList />);
  const g4 = () => document.querySelector<HTMLElement>('[data-key="G4"]')?.style.boxShadow ?? "";
  expect(g4()).toContain("var(--color-highlight)");
  act(() => useMacros.setState({ bank: 1 }));
  expect(g4()).toContain("#ff0000");
});
