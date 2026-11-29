// Typed wrappers for the Tauri commands in src-tauri/src/commands.rs.
import { invoke } from "@tauri-apps/api/core";
import type { Macro } from "./types";

export const api = {
  listMacros: () => invoke<Macro[]>("list_macros"),
  runningIds: () => invoke<string[]>("running_ids"),
  createMacro: (name: string) => invoke<Macro>("create_macro", { name }),
  saveMacro: (m: Macro) => invoke<Macro>("save_macro", { m }),
  deleteMacro: (id: string) => invoke<null>("delete_macro", { id }),
  setEnabled: (id: string, enabled: boolean) => invoke<Macro>("set_enabled", { id, enabled }),
  runMacro: (id: string) => invoke<null>("run_macro", { id }),
  stopAll: () => invoke<null>("stop_all"),
  previewCode: (m: Macro) => invoke<string>("preview_code", { m }),
};

export interface MacroEvent {
  id: string;
  message: string | null;
}
