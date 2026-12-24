// Autoclickers (ADR 0048): macros with one Autoclick step. They open on their own page, and
// four come with the app, on no key until you give them one.
import type { Macro, SpamStep } from "./types";

/** Opens on the autoclicker page instead of the editor. */
export const isClicker = (m: Macro) =>
  !m.code_manual && m.trigger.kind === "hotkey" && m.steps.length === 1 && m.steps[0].kind === "spam";

/** Set once the defaults were added, so deleting one keeps it gone. */
export const CLICKERS_ADDED = "macro-tool:clickers-added";

const clicker = (id: string, name: string, step: Omit<SpamStep, "kind">): Macro => ({
  // Fixed ids: the same default on two PCs syncs as one macro, not two.
  id: `default-${id}`,
  name,
  version: 1,
  enabled: false,
  trigger: { kind: "hotkey", keys: "", mode: "toggle" },
  window: null,
  steps: [{ kind: "spam", ...step }],
  code: null,
  code_manual: false,
  assets: [],
  asset_info: {},
  permissions: ["input"],
  light: null,
});

export const CLICKERS: Macro[] = [
  clicker("left-click", "Left-click spam", { target: "left", cps: 100, jitter: 0, stop_after: 0, hold: false }),
  clicker("right-click", "Right-click spam", { target: "right", cps: 100, jitter: 0, stop_after: 0, hold: false }),
  clicker("key-spam", "Key spam", { target: "E", cps: 20, jitter: 0, stop_after: 0, hold: false }),
  clicker("hold", "Hold a button", { target: "left", cps: 20, jitter: 0, stop_after: 0, hold: true }),
];
