import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, type MacroEvent } from "./api";
import { addLine, type LogLine } from "./log";
import { keyOnly, layerOf, type HotkeyMode, type Macro, type PluginKey, type SpamStep } from "./types";
import { useBoardPrefs, type PluginLight } from "./boardPrefs";
import { fromBase64, type MacroClip } from "./clip";
import { OLD_DEFAULTS, clickerName } from "./clicker";

export interface MacroError {
  id: string;
  message: string;
  line: number | null;
}

interface MacrosState {
  /** G-key bank shown on the board (1–3): follows the keyboard's M-keys via G HUB (ADR 0010). */
  bank: number;
  setBank: (bank: number) => void;
  macros: Macro[];
  running: string[];
  openId: string | null;
  lastError: MacroError | null;
  /** What the last Test run saw and did, per macro ("found x.png (94% similar)"). */
  traces: Record<string, LogLine[]>;
  /**
   * Macros that started or stopped since you last looked at their row, and when: the row
   * stays flagged until you point at it. `ran`: how long a stopped run lasted, when we saw
   * it start.
   */
  changed: Record<string, { running: boolean; at: number; ran?: number }>;
  seen: (id: string) => void;
  /** The card (from 1) each running macro is on, from its `step(n)` markers (ADR 0025). */
  at: Record<string, number>;
  /** Last `notify(text)` from a script. */
  notice: { id: string; text: string } | null;
  load: () => Promise<void>;
  listen: () => Promise<() => void>;
  /** The open macro has edits that aren't saved; set by the editor. */
  unsaved: boolean;
  /** Where the user wanted to go while `unsaved`: the editor asks first, then runs it. */
  leaving: (() => void) | null;
  /** Runs `then` now, or once the editor's unsaved edits are saved or dropped. */
  leave: (then: () => void) => void;
  open: (id: string | null) => void;
  /** The board layer shown and put on: a folder's id, or null for the main board (ADR 0047). */
  layer: string | null;
  setLayer: (layer: string | null) => void;
  /** Makes `keys` a folder named `name`; whatever key-only macro was there goes. */
  addFolder: (keys: string, name: string) => Promise<void>;
  /** Removes a folder: its slots go off their keys, nothing else is deleted. */
  removeFolder: (id: string) => Promise<void>;
  /** A new macro, opened in the editor; with `keys`, already on that key. */
  create: (keys?: string) => Promise<void>;
  save: (m: Macro) => Promise<Macro>;
  /** Replaces a macro the backend already changed (e.g. after saving a picture). */
  replace: (m: Macro) => void;
  remove: (id: string) => Promise<void>;
  setEnabled: (id: string, enabled: boolean) => Promise<void>;
  /**
   * Puts a macro on a key, which turns it on (ADR 0008). With `replace`, macros already on
   * that key lose it (and turn off); without, they share it.
   */
  assignKey: (id: string, keys: string, replace: boolean) => Promise<void>;
  /** Takes a macro off its key, which turns it off. A plugin key is deleted (it's only the key). */
  unassign: (id: string) => Promise<void>;
  /** Puts a plugin action on a key (ADR 0035): a macro the list doesn't show, named like the
   * action. It replaces a plugin action already on that key; other macros there keep it. */
  addPluginKey: (keys: string, mode: HotkeyMode, key: PluginKey, name: string, light: Macro["light"]) => Promise<void>;
  /** Rebinds `keys`: it presses `sends` instead, held while held. */
  addRebind: (keys: string, sends: string, name: string) => Promise<void>;
  /** Puts an autoclicker on `keys` (ADR 0050), or saves the one there. */
  addClicker: (keys: string, step: SpamStep, mode: HotkeyMode, window: Macro["window"]) => Promise<void>;
  /** Adds a copied macro with its pictures (ADR 0032): a new id, off and on no key, so it
   * can't run until you put it on one. */
  /** A copied macro as a new one; with `keys`, on that key (sharing it). */
  paste: (clip: MacroClip, keys?: string) => Promise<void>;
  testRun: (id: string) => Promise<void>;
  stopAll: () => Promise<void>;
}

const swap = (list: Macro[], m: Macro) => list.map((x) => (x.id === m.id ? m : x));

/** On `keys` of the board layer shown. */
export const onLayerKey = (m: Macro, keys: string) =>
  m.trigger.kind === "hotkey" &&
  m.trigger.keys.trim() !== "" &&
  m.trigger.keys.toLowerCase() === keys.toLowerCase() &&
  layerOf(m) === useMacros.getState().layer;

/** Off its key: no hotkey (empty keys) and off, out of any folder. */
const offKey = (m: Macro): Macro => ({
  ...m,
  enabled: false,
  in_folder: null,
  trigger: m.trigger.kind === "hotkey" ? { ...m.trigger, keys: "" } : m.trigger,
});

/** On a key of the board layer shown, which turns it on (ADR 0008); a hotkey macro keeps its mode. */
const onKey = (m: Macro, keys: string): Macro => ({
  ...m,
  enabled: true,
  in_folder: useMacros.getState().layer,
  trigger: { kind: "hotkey", keys, mode: m.trigger.kind === "hotkey" ? m.trigger.mode : "toggle" },
});

/** When each running macro started (it outlives the `changed` flag, cleared on hover). */
const startedAt = new Map<string, number>();

/** A new macro for a key-only use of `keys`: whatever key-only macro was there goes. */
async function freshKey(keys: string, name: string): Promise<Macro> {
  const { macros, remove } = useMacros.getState();
  const there = (m: Macro) => onLayerKey(m, keys);
  for (const m of macros.filter((m) => keyOnly(m) && there(m))) await remove(m.id);
  const m = await api.createMacro(name);
  useMacros.setState((s) => ({ macros: [...s.macros, m] }));
  return m;
}

export const useMacros = create<MacrosState>()((set, get) => ({
  macros: [],
  running: [],
  bank: 1,
  setBank: (bank) => set({ bank }),
  openId: null,
  lastError: null,
  traces: {},
  changed: {},
  seen: (id) =>
    set((s) => {
      if (!(id in s.changed)) return s;
      return { changed: Object.fromEntries(Object.entries(s.changed).filter(([k]) => k !== id)) };
    }),
  notice: null,
  at: {},

  load: async () => {
    const [macros, running] = await Promise.all([api.listMacros(), api.runningIds()]);
    const old = macros.filter((m) => OLD_DEFAULTS.includes(m.id));
    set({ macros: macros.filter((m) => !old.includes(m)), running });
    // Autoclickers are on keys now (ADR 0050); sync deletes them on other PCs too.
    await Promise.all(old.map((m) => api.deleteMacro(m.id)));
  },

  listen: async () => {
    const offs = await Promise.all([
      listen<MacroEvent>("macro-started", (e) => {
        startedAt.set(e.payload.id, Date.now());
        set((s) => ({
          running: s.running.includes(e.payload.id) ? s.running : [...s.running, e.payload.id],
          changed: { ...s.changed, [e.payload.id]: { running: true, at: Date.now() } },
        }));
      }),
      listen<MacroEvent>("macro-stopped", (e) => {
        const now = Date.now();
        const from = startedAt.get(e.payload.id);
        startedAt.delete(e.payload.id);
        const ran = from === undefined ? undefined : now - from;
        set((s) => ({
          running: s.running.filter((id) => id !== e.payload.id),
          changed: { ...s.changed, [e.payload.id]: { running: false, at: now, ran } },
          at: Object.fromEntries(Object.entries(s.at).filter(([k]) => k !== e.payload.id)),
        }));
      }),
      listen<MacroEvent>("macro-error", (e) =>
        set({
          lastError: { id: e.payload.id, message: e.payload.message ?? "Something went wrong.", line: e.payload.line },
        }),
      ),
      listen<MacroEvent>("macro-trace", (e) =>
        set((s) => ({
          traces: { ...s.traces, [e.payload.id]: addLine(s.traces[e.payload.id] ?? [], e.payload.message ?? "", Date.now()) },
        })),
      ),
      listen<MacroEvent>("macro-notify", (e) => set({ notice: { id: e.payload.id, text: e.payload.message ?? "" } })),
      listen<[string, number]>("macro-step", (e) => set((s) => ({ at: { ...s.at, [e.payload[0]]: e.payload[1] } }))),
      listen<number>("gkey-bank", (e) => set({ bank: e.payload })),
    ]);
    const bank = await api.gkeyBank().catch(() => 0);
    if (bank) set({ bank });
    // The engine starts with blue: give it this PC's colour now and on every change.
    const push = (color: string) => void api.setRunColor(color).catch(() => undefined);
    push(useBoardPrefs.getState().runColor);
    const pushPlugins = (l: Record<string, PluginLight>) =>
      Object.entries(l).forEach(([id, { color, pulse }]) => void api.setPluginLight(id, color, pulse).catch(() => undefined));
    pushPlugins(useBoardPrefs.getState().pluginLight);
    const offColor = useBoardPrefs.subscribe((p, was) => {
      if (p.runColor !== was.runColor) push(p.runColor);
      if (p.pluginLight !== was.pluginLight) pushPlugins(p.pluginLight);
    });
    return () => {
      offs.forEach((off) => off());
      offColor();
    };
  },

  unsaved: false,
  leaving: null,
  leave: (then) => (get().unsaved ? set({ leaving: then }) : then()),
  open: (id) => get().leave(() => set({ openId: id, lastError: null, leaving: null })),
  layer: null,
  setLayer: (layer) => set({ layer }),

  addFolder: async (keys, name) => {
    const m = await freshKey(keys, name);
    await get().save({ ...m, enabled: true, trigger: { kind: "hotkey", keys, mode: "toggle" }, folder: { name }, in_folder: null });
  },

  removeFolder: async (id) => {
    for (const m of get().macros.filter((m) => m.in_folder === id)) await get().unassign(m.id);
    await get().remove(id);
    if (get().layer === id) set({ layer: null });
  },

  create: async (keys) => {
    const fresh = await api.createMacro("New macro");
    // Saved on its key before the editor opens, so the editor starts from that.
    const m = keys ? await api.saveMacro(onKey(fresh, keys)) : fresh;
    set((s) => ({ macros: [...s.macros, m], openId: m.id }));
  },

  save: async (m) => {
    const saved = await api.saveMacro(m);
    set((s) => ({ macros: swap(s.macros, saved), lastError: null }));
    return saved;
  },

  replace: (m) => set((s) => ({ macros: swap(s.macros, m) })),

  remove: async (id) => {
    await api.deleteMacro(id);
    set((s) => ({ macros: s.macros.filter((m) => m.id !== id), openId: s.openId === id ? null : s.openId }));
  },

  setEnabled: async (id, enabled) => {
    const m = await api.setEnabled(id, enabled);
    set((s) => ({ macros: swap(s.macros, m) }));
  },

  assignKey: async (id, keys, replace) => {
    const { macros, save } = useMacros.getState();
    const same = (m: Macro) => onLayerKey(m, keys);
    const changes = macros.flatMap((m): Macro[] => {
      if (m.id === id) return [onKey(m, keys)];
      return replace && same(m) ? [offKey(m)] : [];
    });
    // Free the key first, so it never runs two macros in between.
    for (const m of changes.filter((m) => m.id !== id)) await (keyOnly(m) ? useMacros.getState().remove(m.id) : save(m));
    for (const m of changes.filter((m) => m.id === id)) await save(m);
  },

  unassign: async (id) => {
    const { macros, save } = useMacros.getState();
    const m = macros.find((x) => x.id === id);
    if (m?.folder) await useMacros.getState().removeFolder(id);
    else if (m && keyOnly(m)) await useMacros.getState().remove(id);
    else if (m) await save(offKey(m));
  },

  addPluginKey: async (keys, mode, key, name, light) => {
    const m = await freshKey(keys, name);
    await useMacros.getState().save({ ...m, enabled: true, trigger: { kind: "hotkey", keys, mode }, plugin_key: key, light, in_folder: get().layer });
  },

  addRebind: async (keys, sends, name) => {
    const m = await freshKey(keys, name);
    await useMacros.getState().save({ ...m, enabled: true, trigger: { kind: "hotkey", keys, mode: "hold" }, sends, in_folder: get().layer });
  },

  addClicker: async (keys, step, mode, window) => {
    const there = get().macros.find((m) => m.clicker && onLayerKey(m, keys));
    const m = there ?? (await freshKey(keys, clickerName(step)));
    await get().save({
      ...m,
      name: clickerName(step),
      enabled: true,
      clicker: true,
      trigger: { kind: "hotkey", keys, mode },
      window,
      steps: [step],
      in_folder: get().layer,
    });
  },

  paste: async ({ macro, pictures }, keys) => {
    // A pasted macro is on no key, so it has to show in the list: no key-only flag.
    const m = offKey({ ...macro, id: crypto.randomUUID(), name: `${macro.name} (copy)`, clicker: false });
    const put = await api.putMacro(
      m,
      pictures.map((p) => [p.name, fromBase64(p.png)]),
    );
    const saved = keys ? await api.saveMacro(onKey(put, keys)) : put;
    set((s) => ({ macros: [...s.macros, saved] }));
  },

  testRun: async (id) => {
    set((s) => ({ lastError: null, traces: { ...s.traces, [id]: [] } }));
    await api.runMacro(id);
  },

  stopAll: async () => {
    await api.stopAll();
  },
}));
