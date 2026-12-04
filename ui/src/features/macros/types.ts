// Mirrors crates/engine/src/model.rs (PLAN.md §4 + ADR 0004). Keep the two in sync.

export type HotkeyMode = "toggle" | "hold" | "once";

export type Trigger =
  | { kind: "hotkey"; keys: string; mode: HotkeyMode }
  | { kind: "screen_watch" }
  | { kind: "always" };

export type Preset = "middle" | "top_left" | "top_right" | "bottom_right" | "whole_screen";
/** Fractions 0..1 of the window's client area. */
export type Rect = { x: number; y: number; w: number; h: number };
export type Area = Preset | Rect;

export type IfMissing = "restart" | "stop" | "continue";

export type Action =
  | { action: "left_click" }
  | { action: "right_click" }
  | { action: "click_match" }
  | { action: "click_at"; x: number; y: number }
  | { action: "hold_click"; ms: number }
  | { action: "press_key"; key: string }
  /** as_text: Unicode text instead of real key presses (games like ARK need key presses). */
  | { action: "type_text"; text: string; as_text?: boolean }
  | { action: "run_macro"; name: string };

export type ActionName = Action["action"];

export type DoStep = { kind: "do"; times: number; gap_ms: number } & Action;

export type Step =
  | { kind: "watch_area"; area: Area }
  | {
      kind: "find_image";
      template: string;
      similarity: number;
      area: Area | null;
      wait_ms: number;
      if_missing: IfMissing;
    }
  | {
      kind: "read_text";
      area: Area | null;
      look_for: string;
      match: "contains" | "exactly";
      wait_ms: number;
      if_missing: IfMissing;
    }
  | { kind: "wait"; ms: number }
  | DoStep
  | { kind: "luau"; code: string }
  | { kind: "unsupported" };

export type StepKind = Step["kind"];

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
  asset_info: Record<string, { window_w: number; window_h: number }>;
  permissions: string[];
  /** Keyboard key lit while running, colour `#RRGGBB`. */
  light: { key: string; color: string } | null;
}
