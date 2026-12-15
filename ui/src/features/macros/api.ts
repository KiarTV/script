// Typed wrappers for the Tauri commands in src-tauri/src/commands.rs.
import { invoke } from "@tauri-apps/api/core";
import type { Macro, Step } from "./types";

export interface Frozen {
  data_url: string;
  width: number;
  height: number;
}

/** A box in fractions of the frame. */
export type Spot = { x: number; y: number; w: number; h: number };

/** What one test look saw (ADR 0023). */
export interface Tested {
  frame: Frozen;
  area: Spot;
  /** Pictures: the most similar spot and how similar (0–1), also below the bar. */
  best: Spot | null;
  score: number | null;
  /** Text: what it read. */
  text: string | null;
  found: boolean;
}

/** A box in frozen-frame pixels. */
export interface PxBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The G910's backlight as G HUB has it set (plugins/logitech/src/backlight.rs). */
export interface Backlight {
  /** Colour of most keys, "#rrggbb"; "#000000" is off. */
  base: string;
  /** Keys with another colour, by key name ("A", "F6", "G1", "Logo"). */
  keys: Record<string, string>;
}

export const api = {
  listMacros: () => invoke<Macro[]>("list_macros"),
  runningIds: () => invoke<string[]>("running_ids"),
  createMacro: (name: string) => invoke<Macro>("create_macro", { name }),
  saveMacro: (m: Macro) => invoke<Macro>("save_macro", { m }),
  /** Writes a macro and its pictures (name, PNG bytes) from the cloud. */
  putMacro: (m: Macro, assets: [string, number[]][]) => invoke<Macro>("put_macro", { m, assets }),
  deleteMacro: (id: string) => invoke<null>("delete_macro", { id }),
  setEnabled: (id: string, enabled: boolean) => invoke<Macro>("set_enabled", { id, enabled }),
  runMacro: (id: string) => invoke<null>("run_macro", { id }),
  stopMacro: (id: string) => invoke<null>("stop_macro", { id }),
  stopAll: () => invoke<null>("stop_all"),
  /** Presses start no macro for `ms` (0 ends it): the editor is recording a hotkey. */
  pauseHotkeys: (ms: number) => invoke<null>("pause_hotkeys", { ms }),
  previewCode: (m: Macro) => invoke<string>("preview_code", { m }),
  /** One card's code, for "Turn into code" (ADR 0029). */
  stepCode: (step: Step) => invoke<string>("step_code", { step }),
  /** Programs with a window open: exe ("RobloxPlayerBeta.exe") and window title, sorted. */
  windowPrograms: () => invoke<{ exe: string; title: string }[]>("window_programs"),
  captureWindow: (id: string, delayMs: number) => invoke<Frozen>("capture_window", { id, delayMs }),
  /** Settings: the pulse colour for macros without their own (ADR 0024). */
  setRunColor: (color: string) => invoke<null>("set_run_color", { color }),
  /** Presses a key or combo once (a rebound key's "Send it in 3 seconds"). */
  sendKeys: (keys: string) => invoke<null>("send_keys", { keys }),
  /** Settings → Plugins: how a plugin's keys light while on. */
  setPluginLight: (plugin: string, color: string, pulse: boolean) => invoke<null>("set_plugin_light", { plugin, color, pulse }),
  /** One look by step `index` of `m` (unsaved edits included), ADR 0023. */
  testLook: (m: Macro, index: number, delayMs: number) => invoke<Tested>("test_look", { m, index, delayMs }),
  saveTemplate: (id: string, name: string, rect: PxBox, round: boolean) =>
    invoke<Macro>("save_template", { id, name, rect, round }),
  /** `window`: the size of the window it was cut from, when known (a pasted card's picture). */
  uploadTemplate: (id: string, name: string, bytes: number[], window?: [number, number]) =>
    invoke<Macro>("upload_template", { id, name, bytes, window }),
  templateUrl: (id: string, name: string) => invoke<string>("template_url", { id, name }),
  /** Renames a picture everywhere in macro `id`; `draft` (the open editor's copy) comes back renamed too. */
  renamePicture: (id: string, from: string, to: string, draft?: Macro) =>
    invoke<[Macro, Macro | null]>("rename_picture", { id, from, to, draft: draft ?? null }),
  /** Deletes a picture nothing in the saved macro uses. */
  deletePicture: (id: string, name: string) => invoke<Macro>("delete_picture", { id, name }),
  /** A picture file's bytes as stored (sync hashes these). */
  templateBytes: (id: string, name: string) => invoke<ArrayBuffer>("template_bytes", { id, name }),
  ghubBacklight: () => invoke<Backlight | null>("ghub_backlight"),
  /** G HUB sends our hotkey on every G-key with a macro (ADR 0011): [keys set, backup folder]. */
  /** The G910's G-key bank (1–3) from G HUB; 0 = not known. */
  gkeyBank: () => invoke<number>("gkey_bank"),
};

export interface MacroEvent {
  id: string;
  message: string | null;
  line: number | null;
}
