// Mirrors crates/engine/src/model.rs (PLAN.md §4). Keep the two in sync.

export type HotkeyMode = "toggle" | "hold" | "once";

export type Trigger =
  | { kind: "hotkey"; keys: string; mode: HotkeyMode }
  | { kind: "screen_watch" }
  | { kind: "always" };

export type Action =
  | { action: "left_click" }
  | { action: "right_click" }
  | { action: "press_key"; key: string }
  | { action: "type_text"; text: string }
  | { action: "run_macro"; name: string };

export type ActionName = Action["action"];

export type Step = ({ kind: "do" } & Action) | { kind: "unsupported" };

export interface Macro {
  id: string;
  name: string;
  version: number;
  enabled: boolean;
  trigger: Trigger;
  window: { match: "process"; value: string } | null;
  loop: { every_ms: number } | null;
  steps: Step[];
  code: string | null;
  code_manual: boolean;
  assets: string[];
  permissions: string[];
}
