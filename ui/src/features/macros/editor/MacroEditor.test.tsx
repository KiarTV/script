import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MacroEditor } from "./MacroEditor";
import { boxBetween, resizeBox, stripAt, toFractions } from "./CaptureModal";
import { toleranceCap } from "./Settings";
import { editCode, resetToSteps } from "./CodeEditor";
import { useMacros } from "../store";
import { autoClick } from "../testMacro";
import type { Macro } from "../types";

vi.mock("../api", () => ({
  api: {
    saveMacro: vi.fn(async (m: Macro) => m),
    pauseHotkeys: vi.fn(async () => null),
    previewCode: vi.fn(async () => "-- code"),
    stepCode: vi.fn(async () => "mouse.left_click()\n"),
    templateUrl: vi.fn(async () => "data:,"),
    testLook: vi.fn(async () => ({
      frame: { data_url: "data:,", width: 100, height: 50 },
      area: { x: 0, y: 0, w: 1, h: 1 },
      best: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      score: 0.724,
      text: null,
      found: false,
    })),
  },
}));
const { api } = await import("../api");

afterEach(() => {
  cleanup();
  useMacros.setState({ macros: [], running: [], openId: null });
});

const show = () => {
  useMacros.setState({ macros: [autoClick], openId: "1" });
  render(<MacroEditor saved={autoClick} />);
};

test("editing the hotkey and saving sends the new trigger", async () => {
  show();
  const hotkey = screen.getByRole("button", { name: "Hotkey" });
  fireEvent.click(hotkey);
  fireEvent.keyDown(hotkey, { key: "F8", keyCode: 0x77 });
  fireEvent.click(screen.getByRole("button", { name: "Hold" }));
  expect(screen.getByText(/While you hold/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("Changes saved.")).toBeTruthy();
  expect(api.saveMacro).toHaveBeenCalledWith(expect.objectContaining({ trigger: { kind: "hotkey", keys: "F8", mode: "hold" } }));
});

test("adding a step from the menu selects it and shows its settings", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Read text" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Look for" }), { target: { value: "Caught!" } });
  // What happens next is on the card's exits (ADR 0030), not in the panel.
  fireEvent.click(screen.getByRole("button", { name: "Exit of step 3, if it's not there: start over" }));
  const strip = () => within(screen.getByRole("group", { name: "Step 3, if it's not there" }));
  fireEvent.click(strip().getByRole("button", { name: "Stop" }));
  expect(document.body.textContent).toContain("then check that the window reads Caught!");
  expect(strip().getByRole("button", { name: "Stop" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Exit of step 3, if it's not there: stop" })).toBeTruthy();
  fireEvent.keyDown(strip().getByRole("button", { name: "Stop" }), { key: "Escape" });
  expect(screen.queryByRole("group", { name: "Step 3, if it's not there" })).toBeNull();
});

test("hand-editing code sets the manual flag and reset clears it", () => {
  const edited = editCode(autoClick, "mouse.right_click()");
  expect(edited).toMatchObject({ code: "mouse.right_click()", code_manual: true });
  expect(resetToSteps(edited)).toMatchObject({ code: null, code_manual: false, steps: autoClick.steps });
});

test("a drag makes a box in frame pixels; its edges and the box move, inside the frame", () => {
  const frame = { w: 1920, h: 1080 };
  const box = boxBetween({ x: 1000.4, y: 600 }, { x: 200, y: 0 }); // any direction
  expect(box).toEqual({ x: 200, y: 0, w: 800, h: 600 });
  expect(toFractions(box, frame)).toEqual({ x: 0.104, y: 0, w: 0.417, h: 0.556 });
  expect(resizeBox(box, "se", 50, -100, frame)).toEqual({ x: 200, y: 0, w: 850, h: 500 });
  expect(resizeBox(box, "w", 900, 0, frame)).toEqual({ x: 999, y: 0, w: 1, h: 600 }); // never past the other edge
  expect(resizeBox(box, "move", 5000, -50, frame)).toEqual({ x: 1120, y: 0, w: 800, h: 600 }); // stays inside
});

test("a timing click's strip runs the bar's width, 3 px high through the clicked row", () => {
  const frame = { w: 1920, h: 1080 };
  const bar = { x: 683, y: 880, w: 553, h: 60 };
  expect(stripAt(bar, 892.6, frame)).toEqual({ x: 0.356, y: 0.825, w: 0.288, h: 0.003 });
  expect(stripAt(bar, 1080, frame).y).toBe(0.997); // stays inside the frame
});

test("a timing click's tolerance stays under half the gap between its colours", () => {
  expect(toleranceCap("#fff5db", "#fff7c7")).toBe(9); // a needle line on a light zone: 20 apart
  expect(toleranceCap("#d5af53", "#fff7c7")).toBe(57);
  expect(toleranceCap("", "#fff7c7")).toBeNull();
});

test("the add-step list closes with Escape", () => {
  useMacros.setState({ macros: [autoClick], openId: "1" });
  render(<MacroEditor saved={autoClick} />);
  const add = screen.getByRole("button", { name: "Add step" });
  fireEvent.click(add);
  expect(screen.getByRole("group", { name: "Step types" })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("button", { name: "Read text" }), { key: "Escape" });
  expect(screen.queryByRole("group", { name: "Step types" })).toBeNull();
  expect(add.getAttribute("aria-expanded")).toBe("false");
});

test("the macro rail says On or Off in words, not only by colour", () => {
  const off = { ...autoClick, enabled: false };
  useMacros.setState({ macros: [off, { ...autoClick, id: "2", name: "Fisher", enabled: true }], openId: "1" });
  render(<MacroEditor saved={off} />);
  expect(screen.getByRole("button", { name: /Auto-click/, pressed: true }).textContent).toContain("Off · ");
  expect(screen.getByRole("button", { name: /Fisher/, pressed: false }).textContent).toContain("On · ");
});

test("Alt+Right moves a step and the selection follows it", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Read text" })); // step 3, selected
  const cards = () => screen.getAllByRole("button", { name: /^Step \d/ }).map((b) => b.getAttribute("aria-label"));
  const first = cards()[1];
  fireEvent.keyDown(screen.getByRole("button", { name: first ?? "" }), { key: "ArrowRight", altKey: true });
  expect(cards().slice(1)).toEqual(["Step 2: Read text", first?.replace("Step 2", "Step 3")]);
  expect(screen.getByRole("button", { name: "Step 2: Read text" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.keyDown(screen.getByRole("button", { name: "Step 2: Read text" }), { key: "ArrowLeft", altKey: true }); // first: stays
  expect(cards()[1]).toBe("Step 2: Read text");
});

test("a wait is a number on the line between cards, not a card", () => {
  show();
  const cards = () => screen.getAllByRole("button", { name: /^Step \d/ }).length;
  const before = cards();
  const gap = screen.getByRole("textbox", { name: "Wait before step 2, in ms" });
  fireEvent.change(gap, { target: { value: "250" } });
  expect(cards()).toBe(before);
  expect(document.body.textContent).toContain("wait 250 ms");
  fireEvent.change(gap, { target: { value: "" } });
  expect(document.body.textContent).not.toContain("wait 250 ms");
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  expect(screen.queryByRole("button", { name: "Wait" })).toBeNull();
});

test("type text sends key presses unless you pick Text", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Press, type or run" }));
  fireEvent.click(screen.getByRole("button", { name: "Type text" }));
  expect(screen.getByRole("button", { name: "Key presses" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Text" }));
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await screen.findByText("Changes saved.");
  expect(api.saveMacro).toHaveBeenLastCalledWith(
    expect.objectContaining({ steps: expect.arrayContaining([expect.objectContaining({ action: "type_text", as_text: true })]) }),
  );
});

test("a click step can hold the right button on the found picture", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: /^Step 2/ }));
  fireEvent.click(screen.getByRole("button", { name: "The found picture" }));
  fireEvent.click(screen.getByRole("button", { name: "Right" }));
  fireEvent.click(screen.getByRole("button", { name: "Hold it down" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Hold for" }), { target: { value: "1500" } });
  expect(screen.getByRole("button", { name: /^Step 2/ }).textContent).toBe("Hold right clickthe found picture · 1500 ms");
  expect(document.body.textContent).toContain("hold the right button 1500 ms on it");
});

test("a wait can give up after a while and go to another card", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Read text" }));
  fireEvent.click(screen.getByRole("button", { name: "Wait until it shows" }));
  expect(screen.queryByRole("button", { name: /if it's not there/ })).toBeNull(); // waits forever: never missing
  fireEvent.change(screen.getByRole("textbox", { name: "Give up after" }), { target: { value: "3000" } });
  fireEvent.click(screen.getByRole("button", { name: /^Exit of step 3, if it's not there/ }));
  const target = within(screen.getByRole("group", { name: "Go to" }));
  expect(target.queryByRole("button", { name: /^3 ·/ })).toBeNull(); // not itself
  fireEvent.click(target.getByRole("button", { name: "2 · Click" }));
  expect(screen.getByRole("button", { name: "Exit of step 3, if it's not there: → step 2" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await screen.findByText("Changes saved.");
  expect(api.saveMacro).toHaveBeenLastCalledWith(
    expect.objectContaining({
      steps: expect.arrayContaining([expect.objectContaining({ kind: "read_text", give_up_ms: 3000, if_missing: "go_to", go_to: 0 })]),
    }),
  );
});

test("an exit goes to the picked card when the text is there", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Read text" })); // card 3
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Read text" })); // card 4
  fireEvent.click(screen.getByRole("button", { name: "Exit of step 4, if it's there: carry on" }));
  fireEvent.click(within(screen.getByRole("group", { name: "Go to" })).getByRole("button", { name: "3 · Read text" }));
  expect(screen.getByRole("button", { name: "Exit of step 4, if it's there: → step 3" }).getAttribute("aria-expanded")).toBe("true");
});

test("New step on an exit makes a card that exit goes to, like n8n's +", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Read text" })); // card 3
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Click" })); // card 4
  fireEvent.click(screen.getByRole("button", { name: /^Exit of step 3, if it's not there/ }));
  fireEvent.click(screen.getByRole("button", { name: "New step" }));
  expect(screen.getByRole("group", { name: "Step types" }).textContent).toContain("Step 3, if it's not there, goes to it");
  fireEvent.click(within(screen.getByRole("group", { name: "Step types" })).getByRole("button", { name: "Click" })); // card 5
  expect(screen.getByRole("button", { name: "Exit of step 3, if it's not there: → step 5" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /^Step 5/ }).getAttribute("aria-pressed")).toBe("true");
});

test("a Repeat card goes back over earlier cards a number of times", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Repeat" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Times in all" }), { target: { value: "5" } });
  expect(screen.getByRole("button", { name: "2 · Click" }).getAttribute("aria-pressed")).toBe("true");
  expect(document.body.textContent).toContain("Runs step 2, 5 times in all, then carries on.");
  expect(screen.getByRole("button", { name: /^Step 3/ }).textContent).toBe("Repeat5× in all");
  expect(screen.getByRole("button", { name: "Exit of step 3, goes back: → step 2" })).toBeTruthy();
  expect(document.body.textContent).toContain("repeat from step 2, 5 times in all");
});

test("one card turns into code; the others stay steps", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: /^Step 2/ }));
  fireEvent.click(screen.getByRole("button", { name: "Turn into code" }));
  expect(await screen.findByRole("button", { name: "Step 2: Code" })).toBeTruthy();
  expect(screen.queryByText(/You edited this code by hand/)).toBeNull();
  // A card that goes to another card can't: its code needs the loop around it.
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Read text" }));
  fireEvent.click(screen.getByRole("button", { name: "Exit of step 3, if it's there: carry on" }));
  fireEvent.click(within(screen.getByRole("group", { name: "Go to" })).getByRole("button", { name: "2 · Code" }));
  expect(screen.queryByRole("button", { name: "Turn into code" })).toBeNull();
});

test("Test now keeps looking until Stop, shows the best % even below the bar, and can set the bar to it", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Find a picture" }));
  fireEvent.click(screen.getByRole("button", { name: "Test now" }));
  const status = await screen.findByRole("status");
  await waitFor(() => expect(vi.mocked(api.testLook).mock.calls.length).toBeGreaterThan(1));
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  await screen.findByRole("button", { name: "Test now" });
  expect(document.body.textContent).toMatch(/Found in 0 of \d+ looks\./);
  expect(status.textContent).toContain("Not found");
  expect(status.textContent).toContain("best spot 72% similar · needs 85%");
  expect(api.testLook).toHaveBeenCalledWith(expect.objectContaining({ id: "1" }), 1, 3000); // step 1 of [click, find, wait]
  fireEvent.click(screen.getByRole("button", { name: "Set to 70%" }));
  expect(screen.getByRole("status").textContent).toContain("Found72% similar · needs 70%");
});

test("the area is a 3×3 grid; Shift-click picks the block between two cells", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  fireEvent.click(screen.getByRole("button", { name: "Read text" }));
  const grid = within(screen.getByRole("group", { name: "Part of the window (Shift-click for more)" }));
  fireEvent.click(grid.getByRole("button", { name: "Top right" }));
  expect(document.body.textContent).toContain("check that the top right reads");
  fireEvent.click(grid.getByRole("button", { name: "Middle middle" }), { shiftKey: true });
  expect(document.body.textContent).toContain("check that 4 squares of the window reads");
  expect(grid.getAllByRole("button", { pressed: true })).toHaveLength(4);
});

test("leaving with unsaved edits asks first; Don't save leaves, Cancel stays", async () => {
  show();
  // Nothing changed: leaving doesn't ask.
  expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox", { name: "Macro name" }), { target: { value: "Renamed" } });

  useMacros.getState().open(null);
  const ask = await screen.findByRole("dialog", { name: "Save changes to Renamed?" });
  fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
  expect(useMacros.getState().openId).toBe("1");

  useMacros.getState().open(null);
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Don't save" }));
  expect(useMacros.getState().openId).toBeNull();
  expect(api.saveMacro).not.toHaveBeenCalledWith(expect.objectContaining({ name: "Renamed" }));
});

test("Ctrl+S saves", async () => {
  show();
  fireEvent.change(screen.getByRole("textbox", { name: "Macro name" }), { target: { value: "Renamed" } });
  fireEvent.keyDown(window, { key: "s", ctrlKey: true });
  expect(await screen.findByText("Changes saved.")).toBeTruthy();
  expect(api.saveMacro).toHaveBeenCalledWith(expect.objectContaining({ name: "Renamed" }));
});

test("Ctrl+Z brings a removed step back, Ctrl+Y removes it again", async () => {
  show();
  const cards = () => screen.queryAllByRole("button", { name: /^Step \d/ }).length;
  const before = cards();
  fireEvent.click(screen.getAllByRole("button", { name: /^Step 2/ })[0]);
  fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
  expect(cards()).toBe(before - 1);
  expect(screen.getByText(/Ctrl\+Z brings it back/)).toBeTruthy();

  fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
  expect(cards()).toBe(before);
  fireEvent.keyDown(document.body, { key: "y", ctrlKey: true });
  expect(cards()).toBe(before - 1);
});

test("recording a hotkey pauses hotkeys, takes the combo, and won't take Pause", () => {
  show();
  const hotkey = screen.getByRole("button", { name: "Hotkey" });
  fireEvent.click(hotkey);
  expect(api.pauseHotkeys).toHaveBeenLastCalledWith(15_000);
  fireEvent.keyDown(hotkey, { key: "Pause", keyCode: 0x13 });
  expect(screen.getByRole("alert").textContent).toContain("panic key");
  fireEvent.keyDown(hotkey, { key: "Control", keyCode: 0x11, ctrlKey: true });
  fireEvent.keyDown(hotkey, { key: "z", keyCode: 0x5a, ctrlKey: true });
  expect(hotkey.textContent).toBe("Ctrl+Z");
  expect(api.pauseHotkeys).toHaveBeenLastCalledWith(0);
  expect(document.body.textContent).toContain("Ctrl+Z is on");
});

test("a log merges looking until something happens, and the same line in a row", async () => {
  const { addLine, lineText } = await import("../log");
  const lines = [
    "Step 3", "bobber.png not found (best 43% similar)", "Step 2", "Step 3",
    "bobber.png not found (best 61% similar)", "found bobber.png (88% similar)",
    "left click at 812, 440", "left click at 812, 440", "Step 3", "bobber.png not found (best 50% similar)",
  ];
  const log = lines.reduce((l, text, t) => addLine(l, text, t), [] as ReturnType<typeof addLine>);
  const title = (n: number) => (n === 3 ? "Wait for a picture" : undefined);
  expect(log.map((l) => [lineText(l, title), l.n, l.t])).toEqual([
    ["Step 3 · Wait for a picture", 2, 0],
    ["bobber.png not found · best 61%", 2, 1],
    ["Step 2", 1, 2],
    ["found bobber.png (88% similar)", 1, 5],
    ["left click at 812, 440", 2, 6],
    ["Step 3 · Wait for a picture", 1, 8],
    ["bobber.png not found · best 50%", 1, 9],
  ]);
});
