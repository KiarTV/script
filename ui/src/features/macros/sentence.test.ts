import { expect, test } from "vitest";
import { sentence, triggerLabel } from "./sentence";
import type { Macro } from "./types";

const base: Macro = {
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

const text = (m: Macro) => sentence(m).map((p) => p.t).join("");

test("auto-click reads like the mockup", () => {
  expect(text(base)).toBe("While Ctrl+Alt+C is on, left-click every 80 ms wherever the mouse is.");
  expect(sentence(base)[1]).toEqual({ kind: "key", t: "Ctrl+Alt+C" });
  expect(triggerLabel(base)).toBe("Ctrl+Alt+C starts and stops it");
});

test("once mode ignores the loop, and steps chain with then", () => {
  const m: Macro = {
    ...base,
    trigger: { kind: "hotkey", keys: "F8", mode: "once" },
    steps: [
      { kind: "do", action: "press_key", key: "E" },
      { kind: "do", action: "type_text", text: "gg" },
    ],
  };
  expect(text(m)).toBe("When you press F8, press E, then type “gg”.");
});

test("a macro without steps says so", () => {
  expect(text({ ...base, steps: [] })).toBe("While Ctrl+Alt+C is on, do nothing yet.");
});
