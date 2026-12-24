// Autoclickers (ADR 0048, 0050): put on a key from its right-click menu, like a rebind. One
// Autoclick step; not in the macros list, no editor.
import type { SpamStep } from "./types";

export const NEW_CLICKER: SpamStep = { kind: "spam", target: "left", cps: 20, jitter: 0, stop_after: 0, hold: false };

/** "Autoclick left", "Hold E": its name on the board. */
export function clickerName(s: SpamStep): string {
  const what = s.target === "left" || s.target === "right" ? s.target : s.target || "key";
  return `${s.hold ? "Hold" : "Autoclick"} ${what}`;
}

/** The four macros 0.1.9 added to the list; they're removed (ADR 0050). */
export const OLD_DEFAULTS = ["default-left-click", "default-right-click", "default-key-spam", "default-hold"];
