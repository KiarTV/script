import { expect, test } from "vitest";
import { sentence, triggerLabel } from "./sentence";
import { autoClick } from "./testMacro";
import type { Macro } from "./types";

const text = (m: Macro) => sentence(m).map((p) => p.t).join("");

test("auto-click reads like the mockup", () => {
  expect(text(autoClick)).toBe("While Ctrl+Alt+C is on, left-click every 80 ms wherever the mouse is.");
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
    loop: { every_ms: 100 },
    steps: [
      { kind: "watch_area", area: "middle" },
      { kind: "find_image", template: "bobber.png", similarity: 0.85, area: null, wait_ms: 0, if_missing: "restart" },
      { kind: "do", action: "click_match", times: 1, gap_ms: 0 },
      { kind: "read_text", area: "top_right", look_for: "Caught!", match: "contains", wait_ms: 3000, if_missing: "restart" },
    ],
  };
  const parts = sentence(m);
  expect(text(m)).toBe(
    "While F6 is on, look for bobber in the middle of the window, then click it, then wait until the top right reads Caught!, and repeat every 100 ms.",
  );
  expect(parts.find((p) => p.kind === "image")?.t).toBe("bobber");
  expect(parts.find((p) => p.kind === "read")?.t).toBe("Caught!");
  expect(parts.filter((p) => p.kind === "place").map((p) => p.t)).toEqual(["the middle of the window", "the top right"]);
});

test("hand-edited code and empty macros say so", () => {
  expect(text({ ...autoClick, code_manual: true, code: "x()" })).toBe("While Ctrl+Alt+C is on, run code edited by hand.");
  expect(text({ ...autoClick, steps: [] })).toBe("While Ctrl+Alt+C is on, do nothing yet.");
});
