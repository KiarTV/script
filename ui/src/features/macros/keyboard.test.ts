import { expect, test } from "vitest";
import { KEYS, droppable, freeKey, gkeyOf, hotkeyFor, hotkeyOf, groupLabels, keyLabel, parseHotkey, placeLeft, sideOf } from "./keyboard";

test("hotkeys find their key, modifiers apart, any case", () => {
  expect(parseHotkey("F6")).toEqual({ main: "F6", mods: [] });
  expect(parseHotkey("ctrl+alt+c")).toEqual({ main: "C", mods: ["Ctrl", "Alt"] });
  expect(parseHotkey("Shift+Num5")).toEqual({ main: "Num5", mods: ["Shift"] });
  expect(parseHotkey("F22")).toBeNull(); // bindable, but not on the board
});

test("QWERTZ: Z sits where US boards have Y", () => {
  const z = KEYS.find((k) => k.id === "Z");
  const t = KEYS.find((k) => k.id === "T");
  expect(z && t && z.x - t.x).toBe(1);
});

test("neighbouring keys share one label, labels never overlap, every key's line hits its label", () => {
  const w = 4.2;
  // Kiar's board: G6–G9, then F6–F8 (key centres), plus a lone key far right.
  const xs = [4, 5, 6, 7, 10.5, 9.5, 11.5, 22];
  const groups = groupLabels(xs, w);
  expect(groups.map((g) => g.at)).toEqual([[0, 1, 2, 3], [5, 4, 6], [7]]);
  expect(groups.flatMap((g) => g.at).sort()).toEqual(xs.map((_, i) => i));
  groups.slice(1).forEach((g, k) => expect(groups[k].x + groups[k].w).toBeLessThan(g.x));
  for (const g of groups) for (const i of g.at) expect(xs[i] >= g.x && xs[i] <= g.x + g.w).toBe(true);
});

test("a shared label holds at most 4 keys, the next starts its own without overlap", () => {
  // G6–G9 over F1–F4, then F5–F7; and a run of 6 keys side by side.
  for (const [xs, at] of [
    [[0, 1, 2, 3, 4.5, 5.5, 6.5], [[0, 1, 2, 3], [4, 5, 6]]],
    [[0, 1, 2, 3, 4, 5], [[0, 1, 2, 3], [4, 5]]],
  ]) {
    const groups = groupLabels(xs as number[], 4.2);
    expect(groups.map((g) => g.at)).toEqual(at);
    expect(groups[0].x + groups[0].w).toBeLessThan(groups[1].x);
    for (const g of groups) for (const i of g.at) expect((xs as number[])[i] <= g.x + g.w).toBe(true);
  }
  // Cut short on the right, a full label grows left instead, but not past `from`.
  expect(groupLabels([0, 1, 2, 3, 4.5], 4.2)[0].w).toBeCloseTo(4.2 * 1.6);
  expect(groupLabels([0, 1, 2, 3, 4.5], 4.2, -1)[0].x).toBe(-1);
});

test("a whole board still makes one row", () => {
  const xs = KEYS.filter((k) => k.id).map((k) => k.x + k.w / 2);
  expect(groupLabels(xs, 4.2).flatMap((g) => g.at)).toHaveLength(xs.length);
});

test("letter-row keys on the left get left callouts, the rest go on top", () => {
  expect(["Tab", "Q", "A", "C", "Ctrl", "Shift", "G1", "G5"].map(sideOf)).toEqual(Array(8).fill("left"));
  expect(["F6", "1", "P", "M", "Num5", "Up", "G6"].map(sideOf)).toEqual(Array(7).fill("top"));
});

test("G-keys go through G HUB's keystrokes, one bank at a time", () => {
  expect(parseHotkey("F16")).toEqual({ main: "G4", mods: [], bank: 1 });
  expect(parseHotkey("ctrl+f13")).toEqual({ main: "G1", mods: [], bank: 2 });
  expect(gkeyOf("Shift+F21")).toEqual({ g: 9, bank: 3 });
  expect(keyLabel("Ctrl+F16")).toBe("G4 · M2");
  expect(keyLabel("")).toBe("No key");
  expect(keyLabel("Ctrl+Alt+C")).toBe("Ctrl+Alt+C");
});

test("a drop makes the right hotkey and skips keys that can't be one", () => {
  const none = { ctrl: false, alt: false, shift: false };
  expect(hotkeyFor("G4", 2, { ...none, ctrl: true })).toBe("Ctrl+F16"); // bank wins over held keys
  expect(hotkeyFor("C", 1, { ctrl: true, alt: true, shift: false })).toBe("Ctrl+Alt+C");
  expect(hotkeyFor("F6", 1, none)).toBe("F6");
  expect(["Ctrl", "Shift", "Pause", null].map(droppable)).toEqual([false, false, false, false]);
  expect(droppable("G1") && droppable("Space")).toBe(true);
});

test("left labels sit level with their key when there's room, never closer than a row", () => {
  expect(placeLeft([4, 6], 1.25)).toEqual([4, 6]);
  const ys = placeLeft([5, 4, 4, 4.5], 1.25);
  const sorted = [...ys].sort((a, b) => a - b);
  sorted.slice(1).forEach((y, i) => expect(y - sorted[i]).toBeGreaterThanOrEqual(1.25));
  ys.forEach((y, i) => expect(y).toBeGreaterThanOrEqual([5, 4, 4, 4.5][i]));
  expect(ys[1]).toBe(4); // first of the ties keeps its place
});

test("a key press reads as the engine's hotkey name", () => {
  const press = (keyCode: number, mods: Partial<Record<"ctrlKey" | "altKey" | "shiftKey" | "metaKey", boolean>> = {}) =>
    hotkeyOf({ keyCode, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });
  expect(press(0x43, { ctrlKey: true, altKey: true })).toBe("Ctrl+Alt+C");
  expect(press(0x75)).toBe("F6");
  expect(press(0x7c, { shiftKey: true })).toBe("Shift+F13");
  expect(press(0x65)).toBe("Num5");
  expect(press(0x20, { metaKey: true })).toBe("Win+Space");
  expect(press(0x11, { ctrlKey: true })).toBeNull(); // only Ctrl so far
});

test("a free key skips taken ones and the G-keys' F13–F21", () => {
  expect(freeKey([])).toBe("F22");
  expect(freeKey(["f22", "F23", null])).toBe("F24");
  expect(freeKey(["F22", "F23", "F24"])).toBe("Alt+F13");
});
