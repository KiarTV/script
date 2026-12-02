import { expect, test } from "vitest";
import { KEYS, parseHotkey, placeLabels } from "./keyboard";

test("hotkeys find their key, modifiers apart, any case", () => {
  expect(parseHotkey("F6")).toEqual({ main: "F6", mods: [] });
  expect(parseHotkey("ctrl+alt+c")).toEqual({ main: "C", mods: ["Ctrl", "Alt"] });
  expect(parseHotkey("Shift+Num5")).toEqual({ main: "Num5", mods: ["Shift"] });
  expect(parseHotkey("F13")).toBeNull(); // bindable, but not on the board
});

test("QWERTZ: Z sits where US boards have Y", () => {
  const z = KEYS.find((k) => k.id === "Z");
  const t = KEYS.find((k) => k.id === "T");
  expect(z && t && z.x - t.x).toBe(1);
});

test("labels never overlap and no line crosses another label", () => {
  const w = 3.4;
  const xs = [7, 8, 1.5, 20, 22, 7.5, 2.5, 2.5];
  const placed = placeLabels(xs, w);
  placed.forEach((p, i) => expect(p.x).toBe(xs[i]));
  for (const a of placed) {
    for (const b of placed) {
      if (a === b) continue;
      if (a.row === b.row) expect(a.x + w <= b.x || b.x + w <= a.x).toBe(true);
      // a's line runs down through every row below a.row
      if (b.row < a.row) expect(a.x <= b.x || a.x >= b.x + w).toBe(true);
    }
  }
});

test("a crowded board still finishes", () => {
  const xs = KEYS.filter((k) => k.id).map((k) => k.x + k.w / 2);
  expect(placeLabels(xs, 3.4)).toHaveLength(xs.length);
});
