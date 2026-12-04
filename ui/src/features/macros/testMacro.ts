// Shared test data: the Phase 1 Auto-click macro.
import type { Macro } from "./types";

export const autoClick: Macro = {
  id: "1",
  name: "Auto-click",
  version: 1,
  enabled: true,
  trigger: { kind: "hotkey", keys: "Ctrl+Alt+C", mode: "toggle" },
  window: null,
  loop: { every_ms: 80 },
  steps: [{ kind: "click", at: "mouse", x: 0.5, y: 0.5, button: "left", hold_ms: 0, times: 1, gap_ms: 0 }],
  code: null,
  code_manual: false,
  assets: [],
  asset_info: {},
  permissions: ["input"],
  light: null,
};
