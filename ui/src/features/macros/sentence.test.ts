import { expect, test } from "vitest";
import { sentence, triggerLabel } from "./sentence";
import { autoClick } from "./testMacro";
import { CLICKERS, isClicker } from "./clicker";
import type { Macro } from "./types";

const text = (m: Macro) => sentence(m).map((p) => p.t).join("");

test("auto-click reads like the mockup", () => {
  expect(text(autoClick)).toBe("While Ctrl+Alt+C is on, left-click, then wait 80 ms, and start again.");
  expect(sentence(autoClick)[1]).toEqual({ kind: "key", t: "Ctrl+Alt+C" });
  expect(triggerLabel(autoClick)).toBe("Ctrl+Alt+C starts and stops it");
});

test("once mode ignores the loop, and steps chain with then", () => {
  const m: Macro = {
    ...autoClick,
    trigger: { kind: "hotkey", keys: "F8", mode: "once" },
    steps: [
      { kind: "do", action: "press_key", key: "E", times: 1, gap_ms: 0 },
      { kind: "do", action: "type_text", text: "gg", times: 1, gap_ms: 0 },
    ],
  };
  expect(text(m)).toBe("When you press F8, press E, then type “gg”.");
});

test("vision steps use picture, place and text tokens", () => {
  const m: Macro = {
    ...autoClick,
    trigger: { kind: "hotkey", keys: "F6", mode: "toggle" },
    steps: [
      { kind: "watch_area", area: "middle" },
      { kind: "find_image", template: "bobber.png", similarity: 0.85, area: null, keep_looking: false, if_missing: "restart" },
      { kind: "click", at: "picture", x: 0.5, y: 0.5, button: "left", hold_ms: 0, times: 1, gap_ms: 0 },
      { kind: "read_text", area: "top_right", look_for: "Caught!", match: "contains", keep_looking: true, if_missing: "restart" },
    ],
  };
  const parts = sentence(m);
  expect(text(m)).toBe(
    "While F6 is on, look for bobber in the middle of the window, then click it, then wait until the top right reads Caught!, and start again.",
  );
  expect(parts.find((p) => p.kind === "image")?.t).toBe("bobber");
  expect(parts.find((p) => p.kind === "read")?.t).toBe("Caught!");
  expect(parts.filter((p) => p.kind === "place").map((p) => p.t)).toEqual(["the middle of the window", "the top right"]);
});

test("click steps say where, which button and how long", () => {
  const click = (p: Partial<Extract<Macro["steps"][number], { kind: "click" }>>): Macro => ({
    ...autoClick,
    trigger: { kind: "hotkey", keys: "F8", mode: "once" },
    steps: [{ kind: "click", at: "mouse", x: 0.5, y: 0.5, button: "left", hold_ms: 0, times: 1, gap_ms: 0, ...p }],
  });
  expect(text(click({ button: "right", times: 3 }))).toBe("When you press F8, right-click 3 times.");
  expect(text(click({ at: "picture", hold_ms: 1100 }))).toBe("When you press F8, hold the mouse 1100 ms on it.");
  expect(text(click({ at: "spot", button: "right" }))).toBe("When you press F8, right-click a set spot.");
});

test("hand-edited code and empty macros say so", () => {
  expect(text({ ...autoClick, code_manual: true, code: "x()" })).toBe("While Ctrl+Alt+C is on, run code edited by hand.");
  expect(text({ ...autoClick, steps: [] })).toBe("While Ctrl+Alt+C is on, do nothing yet.");
});

test("waits that vary read as a range", () => {
  expect(text({ ...autoClick, wait_random_ms: 40 })).toContain("then wait 80–120 ms");
});

test("autoclickers read as one sentence and open on their own page", () => {
  const [left, , keys, hold] = CLICKERS;
  const onKey = (m: typeof left) => ({ ...m, trigger: { kind: "hotkey" as const, keys: "F6", mode: "toggle" as const } });
  expect(text(onKey(left))).toBe("While F6 is on, left-click 100 times a second, and start again.");
  expect(text(onKey(hold))).toBe("While F6 is on, hold the left button down.");
  const counted = { ...onKey(keys), steps: [{ kind: "spam" as const, target: "E", cps: 20, jitter: 0, stop_after: 50, hold: false }] };
  expect(text(counted)).toBe("While F6 is on, press E 20 times a second, 50 times, then stop.");
  expect(CLICKERS.every(isClicker)).toBe(true);
  expect(isClicker({ ...left, code_manual: true })).toBe(false);
  expect(isClicker({ ...left, steps: [...left.steps, { kind: "wait", ms: 10 }] })).toBe(false);
});
