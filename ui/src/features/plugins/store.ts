// Installed plugins (ADR 0034): typed wrappers for the plugin commands and their store.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";

export type PluginAction = { id: string; label: string; switch: boolean };
export type PluginSetting = { id: string; label: string };
export type Manifest = {
  id: string;
  name: string;
  version: string;
  description: string;
  sha256: string;
  lighting: boolean;
  bank: boolean;
  actions: PluginAction[];
  settings: PluginSetting[];
};
export type Status =
  | { kind: "running" }
  | { kind: "off" }
  | { kind: "stopped"; why: string }
  | { kind: "refused"; why: string };
export type PluginInfo = { id: string; manifest: Manifest | null; status: Status };

export const pluginApi = {
  list: () => invoke<PluginInfo[]>("plugins_list"),
  installFolder: (path: string) => invoke<Manifest>("plugin_install_folder", { path }),
  setOn: (id: string, on: boolean) => invoke<null>("plugin_set_on", { id, on }),
  remove: (id: string) => invoke<null>("plugin_remove", { id }),
  /** [message, macros added] */
  setting: (id: string, setting: string) => invoke<[string, number]>("plugin_setting", { id, setting }),
};

/** What a plugin adds, in plain words. */
export function adds(m: Manifest): string[] {
  return [
    ...(m.lighting ? ["Lights up keys while macros run"] : []),
    ...(m.bank ? ["Knows the G-key bank (M1–M3)"] : []),
    ...m.actions.map((a) => a.label),
  ];
}

type State = {
  plugins: PluginInfo[];
  error: string | null;
  load: () => Promise<void>;
};

export const usePlugins = create<State>((set) => ({
  plugins: [],
  error: null,
  load: async () => {
    try {
      set({ plugins: await pluginApi.list(), error: null });
    } catch (e) {
      set({ error: String(e) });
    }
  },
}));

/** Keeps the list current while a page shows it: a plugin that stops on its own shows at once. */
export function watchPlugins(): () => void {
  void usePlugins.getState().load();
  const off = listen("plugin-event", () => void usePlugins.getState().load());
  return () => void off.then((f) => f()).catch(() => {});
}
