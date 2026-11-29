import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, type MacroEvent } from "./api";
import type { Macro } from "./types";

export interface MacroError {
  id: string;
  message: string;
  line: number | null;
}

interface MacrosState {
  macros: Macro[];
  running: string[];
  openId: string | null;
  lastError: MacroError | null;
  /** What the last Test run saw, per macro ("found x.png (94% similar)"). */
  traces: Record<string, string[]>;
  /** Last `notify(text)` from a script. */
  notice: { id: string; text: string } | null;
  load: () => Promise<void>;
  listen: () => Promise<() => void>;
  open: (id: string | null) => void;
  create: () => Promise<void>;
  save: (m: Macro) => Promise<Macro>;
  /** Replaces a macro the backend already changed (e.g. after saving a picture). */
  replace: (m: Macro) => void;
  remove: (id: string) => Promise<void>;
  setEnabled: (id: string, enabled: boolean) => Promise<void>;
  testRun: (id: string) => Promise<void>;
  stopAll: () => Promise<void>;
}

const swap = (list: Macro[], m: Macro) => list.map((x) => (x.id === m.id ? m : x));

export const useMacros = create<MacrosState>()((set) => ({
  macros: [],
  running: [],
  openId: null,
  lastError: null,
  traces: {},
  notice: null,

  load: async () => {
    const [macros, running] = await Promise.all([api.listMacros(), api.runningIds()]);
    set({ macros, running });
  },

  listen: async () => {
    const offs = await Promise.all([
      listen<MacroEvent>("macro-started", (e) =>
        set((s) => ({ running: s.running.includes(e.payload.id) ? s.running : [...s.running, e.payload.id] })),
      ),
      listen<MacroEvent>("macro-stopped", (e) => set((s) => ({ running: s.running.filter((id) => id !== e.payload.id) }))),
      listen<MacroEvent>("macro-error", (e) =>
        set({
          lastError: { id: e.payload.id, message: e.payload.message ?? "Something went wrong.", line: e.payload.line },
        }),
      ),
      listen<MacroEvent>("macro-trace", (e) =>
        set((s) => ({
          traces: { ...s.traces, [e.payload.id]: [...(s.traces[e.payload.id] ?? []), e.payload.message ?? ""] },
        })),
      ),
      listen<MacroEvent>("macro-notify", (e) => set({ notice: { id: e.payload.id, text: e.payload.message ?? "" } })),
    ]);
    return () => offs.forEach((off) => off());
  },

  open: (id) => set({ openId: id, lastError: null }),

  create: async () => {
    const m = await api.createMacro("New macro");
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

  testRun: async (id) => {
    set((s) => ({ lastError: null, traces: { ...s.traces, [id]: [] } }));
    await api.runMacro(id);
  },

  stopAll: async () => {
    await api.stopAll();
  },
}));
