// Installed plugins (ADR 0034): typed wrappers for the plugin commands and their store.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { supabase } from "../cloud/client";
import type { Database } from "../cloud/database.types";
import { useAccount } from "../account/store";

export type PluginAction = {
  id: string;
  label: string;
  switch: boolean;
  /** It takes a number, e.g. 0–100 %. */
  value?: { min: number; max: number; unit: string } | null;
  /** It takes one of a list the plugin gives (`pluginApi.choices`): the list's heading. */
  choose?: string | null;
  /** The heading it's listed under on the key page ("Your voice"). */
  group?: string;
  hint?: string;
};
export type PluginSetting = { id: string; label: string };
/** One entry of an action's list: `value` goes to the action, under the heading `group`. */
export type Choice = { value: string; label: string; group: string };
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
/** `dev`: a build from this repo (`pnpm plugin dev`), unsigned, only in the debug app (ADR 0036). */
export type PluginInfo = { id: string; manifest: Manifest | null; status: Status; dev?: boolean };
/** A plugin in Kiar's store: its latest version, signed manifest and signature (base64). */
export type StorePlugin = Database["public"]["Tables"]["plugins"]["Row"];

const b64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
/** The package headers `plugin_install` / `plugin_check` read (src-tauri commands.rs `package`). */
const headers = (manifest: Uint8Array, signatureB64: string) => ({
  "x-manifest": b64(manifest),
  "x-signature": signatureB64,
});

export const pluginApi = {
  list: () => invoke<PluginInfo[]>("plugins_list"),
  installFolder: (path: string) => invoke<Manifest>("plugin_install_folder", { path }),
  setOn: (id: string, on: boolean) => invoke<null>("plugin_set_on", { id, on }),
  remove: (id: string) => invoke<null>("plugin_remove", { id }),
  /** Runs an action now: the new state of a switch. */
  action: (id: string, action: string, to: boolean | null, value: number | string | null) =>
    invoke<boolean | null>("plugin_action", { id, action, to, value }),
  /** The list an action with `choose` offers (Discord: your voice channels). */
  choices: (id: string, action: string) => invoke<Choice[]>("plugin_choices", { id, action }),
  /** [message, macros added] */
  setting: (id: string, setting: string) => invoke<[string, number]>("plugin_setting", { id, setting }),
  /** Installs a store plugin: checked against Kiar's key in the app before it runs. */
  install: (row: StorePlugin, exe: Uint8Array) =>
    invoke<Manifest>("plugin_install", exe, { headers: headers(new TextEncoder().encode(row.manifest), row.signature) }),
  /** Only checks a package (Admin's publish): the same test the app runs before installing. */
  check: (manifest: Uint8Array, signature: Uint8Array, exe: Uint8Array) =>
    invoke<Manifest>("plugin_check", exe, { headers: headers(manifest, b64(signature)) }),
};

const bucket = () => supabase.storage.from("plugins");
export const exePath = (id: string, version: string) => `${id}/${version}/plugin.exe`;

/** Downloads a store plugin's program and installs it. */
async function installFromStore(row: StorePlugin): Promise<Manifest> {
  const { data, error } = await bucket().download(exePath(row.id, row.version));
  if (error) throw new Error(`The download didn't work: ${error.message}`);
  return pluginApi.install(row, new Uint8Array(await data.arrayBuffer()));
}

/** Kiar publishes a checked package: the program first, then the row that points at it. */
export async function publish(manifest: Uint8Array, signature: Uint8Array, exe: Uint8Array): Promise<Manifest> {
  const m = await pluginApi.check(manifest, signature, exe);
  const up = await bucket().upload(exePath(m.id, m.version), exe, {
    upsert: true,
    contentType: "application/octet-stream",
  });
  if (up.error) throw new Error(`The upload didn't work: ${up.error.message}`);
  const row = {
    id: m.id,
    name: m.name,
    description: m.description,
    version: m.version,
    manifest: new TextDecoder().decode(manifest),
    signature: b64(signature),
    published_at: new Date().toISOString(),
  };
  const { error } = await supabase.from("plugins").upsert(row);
  if (error) throw new Error(`The store didn't take it: ${error.message}`);
  return m;
}

/** Is version `a` (1.2.10) newer than `b`? Installed copies only ever move up. */
export function newerVersion(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  const d = x.map((n, i) => n - (y[i] ?? 0)).find((d) => d !== 0);
  return (d ?? 0) > 0;
}

/** A running plugin's action, offered on keys and as a step ("Discord: mute"). */
export type Offer = { plugin: string; action: PluginAction };
export const runningActions = (plugins: PluginInfo[]): Offer[] =>
  plugins.flatMap((p) =>
    p.status.kind === "running" && p.manifest ? p.manifest.actions.map((action) => ({ plugin: p.id, action })) : [],
  );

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
  /** Kiar's store; empty when signed out or not approved yet. */
  store: StorePlugin[];
  error: string | null;
  load: () => Promise<void>;
  loadStore: () => Promise<void>;
  install: (row: StorePlugin) => Promise<void>;
};

export const usePlugins = create<State>((set, get) => ({
  plugins: [],
  store: [],
  error: null,
  load: async () => {
    try {
      set({ plugins: await pluginApi.list(), error: null });
    } catch (e) {
      set({ error: String(e) });
    }
  },
  loadStore: async () => {
    const { data, error } = await supabase.from("plugins").select("*").order("name");
    if (error) return set({ error: `The store couldn't be loaded: ${error.message}` });
    set({ store: data });
  },
  install: async (row) => {
    await installFromStore(row);
    await get().load();
  },
}));

/** Silent updates (ADR 0034): every installed plugin the store has in another version is
 * replaced by the store's. The app checks Kiar's signature first, as for any install. */
export async function updatePlugins(): Promise<void> {
  const { load, loadStore } = usePlugins.getState();
  await Promise.all([load(), loadStore()]);
  const { plugins, store } = usePlugins.getState();
  for (const p of plugins) {
    const row = store.find((r) => r.id === p.id);
    if (!row || p.manifest?.version === row.version) continue;
    try {
      await installFromStore(row);
    } catch (e) {
      console.warn(`plugin ${p.id} not updated: ${String(e)}`);
    }
  }
  await load();
}

const approved = (role: string | null) => role === "user" || role === "admin";

/** Updates plugins once the account is approved (at start, or after signing in). */
export function startPluginUpdates(): () => void {
  if (approved(useAccount.getState().role)) void updatePlugins();
  return useAccount.subscribe((s, p) => {
    if (approved(s.role) && !approved(p.role)) void updatePlugins();
  });
}

/** Keeps the list current while a page shows it: a plugin that stops on its own shows at once. */
export function watchPlugins(): () => void {
  void usePlugins.getState().load();
  const off = listen("plugin-event", () => void usePlugins.getState().load());
  return () => void off.then((f) => f()).catch(() => {});
}
