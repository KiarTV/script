// Macros page (ADR 0006): the list on the left, the keyboard with each hotkey's macro on
// the right, like the assignments view of Logitech's keyboard software. Tokens from the
// mockup (docs/design/macros-studio-mockup.html).
//
// Drag a macro onto a key to put it there; a macro on a key is on (ADR 0008). Drag it off
// the board or use × to take it off. G HUB macros come in with "Import from G HUB".
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useMacros } from "./store";
import { sentence } from "./sentence";
import { Switch } from "./parts";
import { KeyboardMap } from "./KeyboardMap";
import { gkeyOf, hotkeyFor, keyLabel } from "./keyboard";
import { api, type Backlight, type GhubReport } from "./api";
import type { Macro } from "./types";

interface Drag {
  id: string;
  from: "list" | "key";
  x: number;
  y: number;
  mods: { ctrl: boolean; alt: boolean; shift: boolean };
}

/** A drop that would share a key: asks Replace / Keep both first. */
interface Pending {
  id: string;
  keys: string;
  others: Macro[];
}

const keyAt = (x: number, y: number) =>
  (document.elementFromPoint(x, y)?.closest("[data-key]") as HTMLElement | null)?.dataset.key ?? null;

const sameKeys = (m: Macro, keys: string) =>
  m.trigger.kind === "hotkey" && m.trigger.keys.trim() !== "" && m.trigger.keys.toLowerCase() === keys.toLowerCase();

const outlineBtn =
  "min-h-11 flex-none cursor-pointer rounded-[10px] border-2 border-border bg-surface px-[18px] font-ui text-[15px] font-bold text-ink hover:border-ink";

export function MacroList() {
  const macros = useMacros((s) => s.macros);
  const running = useMacros((s) => s.running);
  const lastError = useMacros((s) => s.lastError);
  const { create, stopAll, open, assignKey, unassign, importGhub } = useMacros.getState();
  const [hot, setHot] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [backlight, setBacklight] = useState<Backlight | null>(null);
  // The board shows the keyboard's real colours; read again on focus, after a change in G HUB.
  useEffect(() => {
    const load = () => {
      api.ghubBacklight().then(setBacklight, () => setBacklight(null));
    };
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  const [bank, setBank] = useState(1);
  // Follow the keyboard: G HUB doesn't say which bank is active, but a G-key macro that
  // starts does (its keystroke carries the bank), so show that bank.
  const [seenRunning, setSeenRunning] = useState(running);
  if (seenRunning !== running) {
    setSeenRunning(running);
    const started = macros.find((m) => running.includes(m.id) && !seenRunning.includes(m.id) && m.trigger.kind === "hotkey" && gkeyOf(m.trigger.keys));
    const g = started?.trigger.kind === "hotkey" ? gkeyOf(started.trigger.keys) : null;
    if (g) setBank(g.bank);
  }
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [report, setReport] = useState<GhubReport | string | null>(null);
  const [importing, setImporting] = useState(false);
  /** True for the click that ends a drag, so dropping doesn't also open the editor. */
  const dragged = useRef(false);

  const q = query.trim().toLowerCase();
  const shown = macros.filter(
    (m) =>
      m.name.toLowerCase().includes(q) ||
      (m.trigger.kind === "hotkey" && keyLabel(m.trigger.keys).toLowerCase().includes(q)) ||
      (m.trigger.kind === "hotkey" && m.trigger.keys.toLowerCase().includes(q)),
  );

  const names = macros.filter((m) => running.includes(m.id)).map((m) => m.name);
  const runningLabel =
    names.length === 0
      ? "Nothing is running."
      : names.length <= 2
        ? `${names.join(" and ")} ${names.length === 1 ? "is" : "are"} running.`
        : `${names.length} macros are running.`;

  const fail = (id: string, e: unknown) =>
    useMacros.setState({ lastError: { id, message: String(e), line: null } });

  const place = (id: string, keys: string, replace: boolean) => {
    setPending(null);
    assignKey(id, keys, replace).catch((e) => fail(id, e));
  };

  const drop = (id: string, keys: string) => {
    const m = macros.find((x) => x.id === id);
    if (!m || sameKeys(m, keys)) return;
    const others = macros.filter((x) => x.id !== id && sameKeys(x, keys));
    if (others.length) setPending({ id, keys, others });
    else place(id, keys, false);
  };

  const takeOff = (id: string) => void unassign(id).catch((e) => fail(id, e));

  /** Pointer down on a row, bound key or label: past 5 px it becomes a drag. */
  const grab = (from: Drag["from"]) => (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let active = false;
    const mods = (ev: PointerEvent) => ({ ctrl: ev.ctrlKey, alt: ev.altKey, shift: ev.shiftKey });
    const move = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      active = true;
      setDrag({ id, from, x: ev.clientX, y: ev.clientY, mods: mods(ev) });
      setOver(keyAt(ev.clientX, ev.clientY));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      setOver(null);
      if (!active) return;
      dragged.current = true;
      setTimeout(() => (dragged.current = false), 0);
      const target = keyAt(ev.clientX, ev.clientY);
      if (target) drop(id, hotkeyFor(target, bank, mods(ev)));
      else if (from === "key") takeOff(id);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const openUnlessDragged = (id: string) => {
    if (!dragged.current) open(id);
  };

  const runImport = async () => {
    setImporting(true);
    try {
      setReport(await importGhub());
    } catch (e) {
      setReport(String(e));
    } finally {
      setImporting(false);
    }
  };

  const draggedMacro = drag && macros.find((m) => m.id === drag.id);

  return (
    <main
      className={`mx-auto box-border flex w-full max-w-[1600px] flex-1 flex-wrap items-start gap-8 px-8 pt-6 pb-8 ${drag ? "cursor-grabbing select-none" : ""}`}
    >
      <section
        aria-label="Your macros"
        className="box-border flex min-w-0 flex-[1_1_340px] flex-col gap-4 rounded-2xl border border-border bg-surface p-5 sm:max-w-[400px] lg:sticky lg:top-6 lg:h-[calc(100vh-60px-56px)]"
      >
        <h1 className="m-0 font-heading text-[28px] leading-none font-extrabold tracking-[-0.02em]">Macros</h1>
        <div className="grid flex-none gap-2">
          <button
            type="button"
            onClick={() => void create()}
            className="min-h-11 cursor-pointer rounded-[10px] border-none bg-lens px-[18px] font-ui text-[15px] font-bold whitespace-nowrap text-surface"
          >
            Write a new macro
          </button>
          <button type="button" onClick={() => void runImport()} disabled={importing} className={outlineBtn}>
            {importing ? "Importing…" : "Import from G HUB"}
          </button>
        </div>
        {macros.length === 0 ? (
          <p className="m-0 py-6 text-center text-[15px] text-muted">
            No macros yet. Write one, or bring yours over from G HUB.
          </p>
        ) : (
          <>
            <label className="flex min-h-11 flex-none items-center gap-2.5 border-b-2 border-border text-muted focus-within:border-lens">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-4-4" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search macros"
                placeholder="Search macros"
                className="min-w-0 flex-1 border-none bg-transparent font-ui text-[15px] text-ink outline-none placeholder:text-muted"
              />
            </label>
            <p className="m-0 flex-none text-[13px] text-muted">
              Drag a macro onto a key to turn it on. Hold Ctrl, Alt or Shift while you drop it for a combo.
            </p>
            {shown.length === 0 ? (
              <p className="m-0 py-4 text-[15px] text-muted">No macro matches “{query.trim()}”.</p>
            ) : (
              <ul className="m-0 -mx-2 flex min-h-0 list-none flex-col divide-y divide-border overflow-y-auto p-0">
                {shown.map((m) => (
                  <MacroRow
                    key={m.id}
                    m={m}
                    isRunning={running.includes(m.id)}
                    isHot={hot === m.id || drag?.id === m.id}
                    setHot={setHot}
                    onOpen={openUnlessDragged}
                    onGrab={grab("list")}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section aria-label="Keyboard" className="flex min-w-0 flex-[999_1_560px] flex-col gap-5 lg:min-h-[calc(100vh-60px-56px)]">
        <div className="flex flex-wrap items-center justify-end gap-4">
          <p className="m-0 mr-auto text-sm text-muted" role="status">
            {runningLabel}
          </p>
          <button
            type="button"
            onClick={() => void stopAll()}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] border-2 border-ink bg-ink px-4 font-heading text-[15px] font-bold text-surface"
          >
            Stop all macros
            <kbd className="rounded-[5px] bg-surface px-[7px] py-0.5 font-mono text-xs text-ink">Pause</kbd>
          </button>
        </div>
        {lastError && (
          <p role="alert" className="m-0 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold text-lens-ink">
            {macros.find((m) => m.id === lastError.id)?.name ?? "A macro"}: {lastError.message}
          </p>
        )}
        <div className="flex flex-1 items-center py-4">
          <KeyboardMap
            macros={macros}
            running={running}
            hot={drag ? drag.id : hot}
            setHot={setHot}
            onOpen={openUnlessDragged}
            bank={bank}
            setBank={setBank}
            dropTarget={over}
            onGrab={grab("key")}
            onRemove={takeOff}
            backlight={backlight}
          />
        </div>
        <p className="m-0 text-[13px] text-muted">
          G-keys show bank M{bank}; switch with M1–M3 on the board. Macros in online games can break the game's rules
          and get accounts banned.
        </p>
      </section>

      {drag && draggedMacro && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 flex flex-col gap-0.5 rounded-lg bg-ink px-3 py-2 font-ui text-sm text-surface shadow-[0_6px_18px_rgba(15,21,32,0.3)]"
          style={{ left: drag.x + 14, top: drag.y + 14 }}
        >
          <span className="font-bold">{draggedMacro.name}</span>
          <span className="text-xs text-off">
            {over
              ? `Put it on ${keyLabel(hotkeyFor(over, bank, drag.mods))}`
              : drag.from === "key"
                ? "Let go here to take it off its key"
                : "Drop it on a key"}
          </span>
        </div>
      )}

      {pending && (
        <Dialog label="Key already in use" onClose={() => setPending(null)}>
          <p className="m-0 text-[15px] text-ink">
            <b>{keyLabel(pending.keys)}</b> already runs {pending.others.map((m) => `“${m.name}”`).join(" and ")}.
            Replace it, or keep both on the key so they start together?
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setPending(null)} className={outlineBtn}>
              Cancel
            </button>
            <button type="button" onClick={() => place(pending.id, pending.keys, false)} className={outlineBtn}>
              Keep both
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => place(pending.id, pending.keys, true)}
              className="min-h-11 cursor-pointer rounded-[10px] border-none bg-lens px-[18px] font-ui text-[15px] font-bold text-surface"
            >
              Replace
            </button>
          </div>
        </Dialog>
      )}

      {report !== null && (
        <Dialog label="Import from G HUB" onClose={() => setReport(null)}>
          <ImportResult report={report} />
          <div className="flex justify-end">
            <button
              type="button"
              autoFocus
              onClick={() => setReport(null)}
              className="min-h-11 cursor-pointer rounded-[10px] border-none bg-lens px-[18px] font-ui text-[15px] font-bold text-surface"
            >
              Done
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}

function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-6"
    >
      <div className="flex max-h-full w-full max-w-[560px] flex-col gap-4 overflow-y-auto rounded-2xl bg-surface p-6">
        <h2 className="m-0 font-heading text-[22px] font-extrabold">{label}</h2>
        {children}
      </div>
    </div>
  );
}

function ImportResult({ report }: { report: GhubReport | string }) {
  if (typeof report === "string") {
    return <p className="m-0 text-[15px] font-bold text-lens-ink">The import didn't work: {report}</p>;
  }
  const n = report.imported.length;
  const onKeys = report.imported.filter((m) => m.enabled).length;
  return (
    <>
      <p className="m-0 text-[15px] text-ink">
        {n === 0
          ? "Nothing new to import."
          : `${n} ${n === 1 ? "macro" : "macros"} imported${onKeys ? `, ${onKeys} of them already on their G-key` : ""}.`}
      </p>
      {report.g_hub_keys.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="m-0 font-heading text-[16px] font-bold">One step left in G HUB</h3>
          <p className="m-0 text-sm text-muted">
            In G HUB, give each of these G-keys the keystroke next to it (instead of the old macro). Then pressing the
            G-key reaches Macro tool.
          </p>
          <ul className="m-0 grid list-none grid-cols-2 gap-x-6 gap-y-1 p-0 font-mono text-sm sm:grid-cols-3">
            {report.g_hub_keys.map(([key, stroke]) => (
              <li key={key}>
                {key} → <b>{stroke}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
      {report.skipped.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="m-0 font-heading text-[16px] font-bold">Left out</h3>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-muted">
            {report.skipped.map(([name, why]) => (
              <li key={name}>
                <b className="text-ink">{name}</b>: {why}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function MacroRow({
  m,
  isRunning,
  isHot,
  setHot,
  onOpen,
  onGrab,
}: {
  m: Macro;
  isRunning: boolean;
  isHot: boolean;
  setHot: (id: string | null) => void;
  onOpen: (id: string) => void;
  onGrab: (e: ReactPointerEvent, id: string) => void;
}) {
  const { setEnabled } = useMacros.getState();
  const keys = m.trigger.kind === "hotkey" ? m.trigger.keys : null;
  return (
    <li
      onMouseEnter={() => setHot(m.id)}
      onMouseLeave={() => setHot(null)}
      onPointerDown={(e) => onGrab(e, m.id)}
      className={`flex min-h-11 cursor-grab touch-none items-center gap-3 px-2 select-none ${isHot ? "bg-ground" : ""}`}
    >
      <span
        aria-hidden="true"
        className={`size-3 flex-none rounded-[3px] ${m.enabled ? "bg-lens" : "bg-off"} ${isRunning ? "live-dot" : ""}`}
      />
      <button
        type="button"
        onClick={() => onOpen(m.id)}
        onFocus={() => setHot(m.id)}
        onBlur={() => setHot(null)}
        aria-label={`Edit ${m.name}`}
        title={sentence(m)
          .map((p) => p.t)
          .join("")}
        className={`min-w-0 flex-1 cursor-pointer truncate border-none bg-transparent p-0 text-left font-ui text-[15px] font-bold ${
          m.enabled ? "text-ink" : "text-muted"
        }`}
      >
        {m.name}
      </button>
      {keys === null ? (
        // Not a hotkey macro: it has no key to sit on, so it keeps its switch.
        <Switch small quiet on={m.enabled} label={m.name} onToggle={() => void setEnabled(m.id, !m.enabled)} />
      ) : (
        <span className={`flex-none font-mono text-[13px] ${keys.trim() ? "text-ink" : "text-muted"}`}>
          {keyLabel(keys)}
        </span>
      )}
    </li>
  );
}
