// Undo/redo for the editor's draft: each burst of edits (typing a word, one drag) is one step.
import { useEffect, useRef } from "react";
import type { Macro } from "../types";

const BURST_MS = 600;

/** What an undo puts back: not pictures (saved files already) nor what saving fills in. */
const core = (m: Macro) => JSON.stringify({ ...m, assets: null, asset_info: null, permissions: null, version: null });

export function useHistory(draft: Macro, setDraft: (m: Macro) => void) {
  const h = useRef({ past: [] as Macro[], future: [] as Macro[], last: draft, at: 0 });

  useEffect(() => {
    const s = h.current;
    if (draft === s.last) return;
    if (core(draft) !== core(s.last)) {
      const now = Date.now();
      if (now - s.at > BURST_MS) s.past.push(s.last);
      s.at = now;
      s.future = [];
    }
    s.last = draft;
  }, [draft]);

  /** Moves one step from `from` to `to`; the macro it put back, or null when there's none. */
  const step = (from: Macro[], to: Macro[]): Macro | null => {
    const s = h.current;
    const m = from.pop();
    if (!m) return null;
    to.push(s.last);
    const next = { ...m, assets: s.last.assets, asset_info: s.last.asset_info, version: s.last.version };
    s.last = next;
    s.at = 0;
    setDraft(next);
    return next;
  };
  return {
    undo: () => step(h.current.past, h.current.future),
    redo: () => step(h.current.future, h.current.past),
  };
}
