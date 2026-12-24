// Mirrors crates/engine/src/model.rs (PLAN.md §4 + ADR 0004). Keep the two in sync.

export type HotkeyMode = "toggle" | "hold" | "once";

/** Old files' "always" / "screen_watch" load as a hotkey with no key (model.rs). */
export type Trigger = { kind: "hotkey"; keys: string; mode: HotkeyMode };

export type Preset = "middle" | "top_left" | "top_right" | "bottom_right" | "whole_screen";
/** Fractions 0..1 of the window's client area. */
export type Rect = { x: number; y: number; w: number; h: number };
export type Area = Preset | Rect;

/** Also what a find/read step does when it *is* there (`if_found`). "go_to": card `go_to`, from 0 (ADR 0026). */
export type IfMissing = "restart" | "stop" | "continue" | "go_to";

/** A find/read step's jumps (ADR 0026). Old "go back N" files load as go_to. */
type Jumps = {
  /** When looking once, or after giving up. */
  if_missing: IfMissing;
  go_to?: number;
  /** When it is there; missing = "continue". */
  if_found?: IfMissing;
  found_go_to?: number;
};

export type Action =
  | { action: "press_key"; key: string }
  /** as_text: Unicode text instead of real key presses (games like ARK need key presses). */
  | { action: "type_text"; text: string; as_text?: boolean }
  | { action: "run_macro"; name: string }
  /** An installed plugin's action (ADR 0035); `to` null flips a switch like Discord's mute,
   * `value` is for actions that take a number (mic volume 80) or a pick from a list (a channel id). */
  | { action: "plugin"; plugin: string; plugin_action: string; to?: boolean | null; value?: number | string | null };

export type ActionName = Action["action"];

export type DoStep = { kind: "do"; times: number; gap_ms: number } & Action;

/** Where a click lands (ADR 0019): the mouse, the last found picture, or the step's x/y spot. */
export type ClickAt = "mouse" | "picture" | "spot";

export type ClickStep = {
  kind: "click";
  at: ClickAt;
  /** The spot when at = "spot", in window fractions. */
  x: number;
  y: number;
  button: "left" | "right";
  /** 0 = a quick click. */
  hold_ms: number;
  times: number;
  gap_ms: number;
};

export type Step =
  | { kind: "watch_area"; area: Area }
  | ({
      kind: "find_image";
      template: string;
      similarity: number;
      area: Area | null;
      /** Stay on this step until it shows (ADR 0021); false = look once. */
      keep_looking: boolean;
      /** With keep_looking: give up after this long; 0 or missing = never (ADR 0022). */
      give_up_ms?: number;
    } & Jumps)
  | ({
      kind: "read_text";
      area: Area | null;
      look_for: string;
      match: "contains" | "exactly";
      keep_looking: boolean;
      give_up_ms?: number;
    } & Jumps)
  | { kind: "wait"; ms: number }
  | ClickStep
  | DoStep
  | { kind: "luau"; code: string }
  /** Back to card `go_to` (from 0) until the cards from there to here ran `times` times in all (ADR 0027). */
  | { kind: "repeat"; go_to: number; times: number }
  | TimingStep
  | PixelsStep
  | SpamStep
  | { kind: "unsupported" };

/** An autoclicker (ADR 0048): `cps` clicks a second until the macro stops, or held down with
 * `hold`. A macro with only this step opens on its own page instead of the editor. */
export type SpamStep = {
  kind: "spam";
  /** "left", "right" (mouse buttons), or a key ("E", "Space"; "Left" is the arrow key). */
  target: string;
  cps: number;
  /** Each gap up to this many percent shorter or longer, at random. */
  jitter: number;
  /** The macro ends after this many clicks; 0 = never. */
  stop_after: number;
  hold: boolean;
};

/** Waits frame by frame until a few pixels turn their colours, or change (ADR 0046). */
export type PixelsStep = {
  kind: "watch_pixels";
  /** Window fractions and `#rrggbb`. */
  spots: { x: number; y: number; color: string }[];
  /** Wait until they look different from when the card started, not for their colours. */
  change: boolean;
  /** One spot is enough; else all of them. */
  any: boolean;
  tolerance: number;
  /** 0 or missing = never give up. */
  give_up_ms?: number;
} & Jumps;

/** Clicks when a moving marker will stop on the zone's centre: skill checks (ADR 0040).
 * Colours are `#RRGGBB`; the areas are thin strips through the marker and the zone. */
export type TimingStep = {
  kind: "timing_click";
  marker: string;
  marker_area: Area;
  zone: string;
  zone_area: Area;
  tolerance: number;
  button: "left" | "right";
};

export type StepKind = Step["kind"];

export interface Macro {
  id: string;
  name: string;
  version: number;
  enabled: boolean;
  trigger: Trigger;
  window: { match: "process"; value: string } | null;
  steps: Step[];
  code: string | null;
  code_manual: boolean;
  assets: string[];
  asset_info: Record<string, { window_w: number; window_h: number }>;
  permissions: string[];
  /** The colour its own key pulses in while it runs, `#RRGGBB`; null = lens blue (ADR 0024). */
  /** Plugin keys only: `pulse` true/false while on; missing = the plugin's default (Settings → Plugins). */
  light: { color: string; pulse?: boolean } | null;
  /** A key that only calls a plugin's action, made from the board's right-click menu (ADR 0035). */
  plugin_key?: PluginKey | null;
  /** A rebound key: its key presses this key or combo instead ("F22"), held while held. */
  sends?: string | null;
  /** Every wait lasts up to this many ms longer, at random (ADR 0037). Missing = 0. */
  wait_random_ms?: number;
  /** A folder key (ADR 0047): pressing it opens a layer where its slots' keys work. */
  folder?: { name: string } | null;
  /** A slot: the folder macro (by id) whose layer this macro's key sits in. */
  in_folder?: string | null;
  /** An autoclicker on its key (ADR 0050): one Autoclick step, not in the list, no editor. */
  clicker?: boolean;
}

export type PluginKey = { plugin: string; action: string; value?: number | string | null };

/** Only a key: a plugin key, a rebound key, a folder or an autoclicker. On the board, not in the list or the editor. */
export const keyOnly = (m: Macro) => Boolean(m.plugin_key || m.sends || m.folder || m.clicker);

/** The board layer a macro's key is on: a folder's id, or null for the main board. */
export const layerOf = (m: Macro) => m.in_folder ?? null;

/** Slot keys that need no warning: the number row (ADR 0047). */
export const plainSlot = (keys: string) => /^[0-9]$/.test(keys.trim());
