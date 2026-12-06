import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, type GhubReport, type MacroEvent } from "./api";
import type { Macro } from "./types";
import { useBoardPrefs } from "./boardPrefs";
import { fromBase64, type MacroClip } from "./clip";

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
  /** What the last Test run saw, per macro ("found x.png (94% similar)"). */
  traces: Record<string, string[]>;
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
  open: (id: string | null) => void;
  create: () => Promise<void>;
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
  /** Takes a macro off its key, which turns it off. */
  unassign: (id: string) => Promise<void>;
  /** Adds a copied macro with its pictures (ADR 0032): a new id, off and on no key, so it
   * can't run until you put it on one. */
  paste: (clip: MacroClip) => Promise<void>;
  importGhub: () => Promise<GhubReport>;
  testRun: (id: string) => Promise<void>;
  stopAll: () => Promise<void>;
}

const swap = (list: Macro[], m: Macro) => list.map((x) => (x.id === m.id ? m : x));

/** Off its key: no hotkey (empty keys) and off. */
const offKey = (m: Macro): Macro => ({
  ...m,
  enabled: false,
  trigger: m.trigger.kind === "hotkey" ? { ...m.trigger, keys: "" } : m.trigger,
});

/** When each running macro started (it outlives the `changed` flag, cleared on hover). */
const startedAt = new Map<string, number>();

export const useMacros = create<MacrosState>()((set) => ({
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
    set({ macros, running });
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
          traces: { ...s.traces, [e.payload.id]: [...(s.traces[e.payload.id] ?? []), e.payload.message ?? ""] },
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
    const offColor = useBoardPrefs.subscribe((p, was) => p.runColor !== was.runColor && push(p.runColor));
    return () => {
      offs.forEach((off) => off());
      offColor();
    };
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

  assignKey: async (id, keys, replace) => {
    const { macros, save } = useMacros.getState();
    const same = (m: Macro) => m.trigger.kind === "hotkey" && m.trigger.keys.toLowerCase() === keys.toLowerCase();
    const changes = macros.flatMap((m): Macro[] => {
      if (m.id === id) {
        const mode = m.trigger.kind === "hotkey" ? m.trigger.mode : "toggle";
        return [{ ...m, enabled: true, trigger: { kind: "hotkey", keys, mode } }];
      }
      return replace && same(m) ? [offKey(m)] : [];
    });
    // Free the key first, so it never runs two macros in between.
    for (const m of changes.filter((m) => m.id !== id)) await save(m);
    for (const m of changes.filter((m) => m.id === id)) await save(m);
  },

  unassign: async (id) => {
    const { macros, save } = useMacros.getState();
    const m = macros.find((x) => x.id === id);
    if (m) await save(offKey(m));
  },

  paste: async ({ macro, pictures }) => {
    const m = offKey({ ...macro, id: crypto.randomUUID(), name: `${macro.name} (copy)` });
    const saved = await api.putMacro(
      m,
      pictures.map((p) => [p.name, fromBase64(p.png)]),
    );
    set((s) => ({ macros: [...s.macros, saved] }));
  },

  importGhub: async () => {
    const report = await api.importGhub();
    set((s) => ({ macros: [...s.macros, ...report.imported] }));
    return report;
  },

  testRun: async (id) => {
    set((s) => ({ lastError: null, traces: { ...s.traces, [id]: [] } }));
    await api.runMacro(id);
  },

  stopAll: async () => {
    await api.stopAll();
  },
}));
