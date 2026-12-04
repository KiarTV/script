// Macros page (ADR 0006, 0014): a live board of macros on the left (running first; a row
// that just started or stopped stays flagged until you point at it), the keyboard with each
// hotkey's macro on the right, like the assignments view of Logitech's keyboard software.
//
// Drag a macro onto a key to put it there; a macro on a key is on (ADR 0008). Drag it off
// the board or use × to take it off.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useMacros } from "./store";
import { sentence } from "./sentence";
import { Dialog, ErrorNote, Switch, field, outlineBtn, headerRow, pageHeader, pageTitle, primaryBtn } from "./parts";
import { WindowControls } from "../shell/WindowControls";
import { KeyboardMap } from "./KeyboardMap";
import { hotkeyFor, keyLabel, parseHotkey } from "./keyboard";
import { api, type Backlight } from "./api";
import type { Macro } from "./types";
import { ago, span } from "./time";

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

export function MacroList() {
  const macros = useMacros((s) => s.macros);
  const running = useMacros((s) => s.running);
  const lastError = useMacros((s) => s.lastError);
  const { create, open, assignKey, unassign } = useMacros.getState();
  const [hot, setHot] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  /** A key clicked on the board: the list shows only the macros on it, in every bank. */
  const [picked, setPicked] = useState<string | null>(null);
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
  const bank = useMacros((s) => s.bank);
  const setBank = useMacros((s) => s.setBank);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  /** True for the click that ends a drag, so dropping doesn't also open the editor. */
  const dragged = useRef(false);

  const q = query.trim().toLowerCase();
  const onKey = (m: Macro) => (m.trigger.kind === "hotkey" ? parseHotkey(m.trigger.keys)?.main : undefined);
  const shown = macros.filter(
    (m) =>
      (!picked || onKey(m) === picked) &&
      (m.name.toLowerCase().includes(q) ||
        (m.trigger.kind === "hotkey" && keyLabel(m.trigger.keys).toLowerCase().includes(q)) ||
        (m.trigger.kind === "hotkey" && m.trigger.keys.toLowerCase().includes(q))),
  );

  // The board groups what matters now: running, then on, then off (list order inside each).
  const rank = (m: Macro) => (running.includes(m.id) ? 0 : m.enabled ? 1 : 2);
  const groups = ["Running", "On", "Off"]
    .map((title, r) => ({ title, ms: shown.filter((m) => rank(m) === r) }))
    .filter((g) => g.ms.length > 0);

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
    // Alt-Tab, a system prompt or a lost pointer ends the drag without dropping: else the
    // next click anywhere would land the macro on whatever key is under it.
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      setDrag(null);
      setOver(null);
    };
    const up = (ev: PointerEvent) => {
      end();
      if (!active) return;
      dragged.current = true;
      setTimeout(() => (dragged.current = false), 0);
      const target = keyAt(ev.clientX, ev.clientY);
      if (target) drop(id, hotkeyFor(target, bank, mods(ev)));
      else if (from === "key") takeOff(id);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
  };

  const openUnlessDragged = (id: string) => {
    if (!dragged.current) open(id);
  };

  const draggedMacro = drag && macros.find((m) => m.id === drag.id);
  const smallBtn =
    "min-h-11 cursor-pointer rounded-[6px] border-[1.5px] border-border bg-surface px-3 font-ui text-[13px] font-semibold text-ink hover:border-ink";

  return (
    <main
      className={`flex min-w-0 flex-1 flex-col overflow-hidden ${drag ? "cursor-grabbing select-none" : ""}`}
    >
      <header
        data-tauri-drag-region
        className={`${pageHeader} bg-surface`}
      >
        <div data-tauri-drag-region className={headerRow}>
        <h1 className={pageTitle}>Macros</h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {macros.length > 0 && (
            <label className={`${field} flex w-[240px] items-center gap-2.5 text-muted focus-within:border-ink`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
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
          )}
          <button type="button" onClick={() => void create()} className={primaryBtn}>
            New macro
          </button>
        </div>
        </div>
        <WindowControls />
      </header>

      {lastError && (
        <div className="flex-none px-8 pt-4">
          <ErrorNote>
            {macros.find((m) => m.id === lastError.id)?.name ?? "A macro"}: {lastError.message}
          </ErrorNote>
        </div>
      )}

      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
        <section
          aria-label="Your macros"
          className="box-border flex w-[380px] flex-none flex-col border-r border-border bg-surface max-lg:w-full max-lg:border-r-0 max-lg:border-b lg:overflow-y-auto"
        >
          {macros.length === 0 ? (
            <div className="flex flex-col items-start gap-3 px-6 py-8">
              <p className="m-0 font-heading text-[17px] font-semibold">No macros yet</p>
              <p className="m-0 text-[15px] leading-snug text-muted">
                A macro watches the screen and acts for you: find a picture, read some text, then click or press a
                key. Start with New macro.
              </p>
            </div>
          ) : (
            <>
              {picked && (
                <p className="m-0 flex min-h-14 flex-none items-center gap-2 border-b border-ink bg-ground px-5 text-[13px] font-semibold">
                  Macros on
                  <kbd className="rounded-[3px] bg-ink px-1.5 py-1 font-pixel text-[16px] leading-none font-normal text-surface">
                    {picked}
                  </kbd>
                  <button type="button" onClick={() => setPicked(null)} className={`ml-auto ${smallBtn}`}>
                    Show all
                  </button>
                </p>
              )}
              {groups.length === 0 ? (
                <p className="m-0 px-6 py-8 text-[15px] text-muted">
                  {q ? `No macro matches “${query.trim()}”.` : `Nothing is on ${picked} yet. Drag a macro onto it.`}
                </p>
              ) : (
                groups.map((g) => (
                  <section key={g.title} aria-label={g.title}>
                    <h2 className="sticky top-0 z-10 m-0 flex items-baseline gap-2 border-b border-border bg-surface px-5 pt-4 pb-1.5 font-ui text-[13px] font-semibold text-muted">
                      {g.title}
                      <span className="font-normal">{g.ms.length}</span>
                    </h2>
                    <ul className="m-0 flex list-none flex-col p-0">
                      {g.ms.map((m) => (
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
                  </section>
                ))
              )}
            </>
          )}
        </section>

        <section aria-label="Keyboard" className="flex min-w-0 flex-1 max-lg:order-first flex-col justify-center gap-6 px-6 py-8">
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
            picked={picked}
            onPickKey={(id) => {
              if (!dragged.current) setPicked((p) => (p === id ? null : id));
            }}
          />
          <p className="m-0 max-w-[62ch] text-sm leading-snug text-muted">
            Drag a macro onto a key to turn it on, and off the board to turn it off. Hold Ctrl, Alt or Shift while you
            drop it for a combo.
          </p>
        </section>
      </div>

      {drag && draggedMacro && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 flex flex-col gap-1 rounded-[6px] bg-ink px-3 py-2 font-ui text-sm text-surface shadow-[0_10px_24px_-6px_color-mix(in_srgb,var(--color-shade)_45%,transparent)]"
          style={{ left: drag.x + 14, top: drag.y + 14 }}
        >
          <span className="font-semibold">{draggedMacro.name}</span>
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
            <b className="font-pixel font-normal">{keyLabel(pending.keys)}</b> already runs{" "}
            {pending.others.map((m) => `“${m.name}”`).join(" and ")}. Replace it, or keep both on the key so they start
            together?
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
              className={primaryBtn}
            >
              Replace
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}

/** "Stopped 2 min ago, ran for 1 min 20 s", kept current while the row is flagged. */
function ChangeNote({ change }: { change: { running: boolean; at: number; ran?: number } }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const when = `${change.running ? "Started" : "Stopped"} ${ago(now - change.at)}`;
  return <>{change.ran === undefined ? when : `${when}, ran for ${span(change.ran)}`}</>;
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
  const { setEnabled, seen } = useMacros.getState();
  const change = useMacros((s) => s.changed[m.id]);
  const keys = m.trigger.kind === "hotkey" ? m.trigger.keys : null;
  const summary = sentence(m)
    .map((p) => p.t)
    .join("");
  // Running is the one reversed plate; a fresh change holds a pink flag until you look.
  const tone = isRunning
    ? `bg-ink text-surface ${isHot ? "bg-[color-mix(in_srgb,var(--color-ink)_88%,var(--color-muted))]" : ""}`
    : change
      ? "bg-hot-soft"
      : isHot
        ? "bg-ground"
        : "";
  return (
    <li
      onMouseEnter={() => {
        setHot(m.id);
        seen(m.id);
      }}
      onMouseLeave={() => setHot(null)}
      onPointerDown={(e) => onGrab(e, m.id)}
      className={`grid min-h-12 cursor-grab touch-none grid-cols-[116px_1fr_auto] items-center gap-x-4 border-b border-border px-5 select-none ${tone}`}
    >
      {keys === null ? (
        <span className={`text-[13px] ${isRunning ? "text-off" : "text-muted"}`}>
          {m.trigger.kind === "always" ? "Always" : "Watches screen"}
        </span>
      ) : (
        <span
          className={`font-pixel text-[16px] leading-none ${
            isRunning ? "text-hot-ink" : keys.trim() && m.enabled ? "text-ink" : "text-muted"
          }`}
        >
          {keyLabel(keys)}
        </span>
      )}
      <button
        type="button"
        onClick={() => onOpen(m.id)}
        onFocus={() => {
          setHot(m.id);
          seen(m.id);
        }}
        onBlur={() => setHot(null)}
        aria-label={`Edit ${m.name}`}
        title={summary}
        className="flex min-h-11 min-w-0 cursor-pointer flex-col justify-center gap-0.5 border-none bg-transparent p-0 text-left text-inherit"
      >
        <span className={`truncate font-ui text-[15px] font-semibold ${!m.enabled && !isRunning ? "text-muted" : ""}`}>
          {m.name}
        </span>
        {/* One line per macro so a long list stays scannable; what it does is in the tooltip.
            A fresh start/stop adds a second line until you look. */}
        {change && (
          <span className={`text-[13px] leading-snug ${isRunning ? "text-surface" : "font-semibold text-ink"}`}>
            <span aria-hidden="true" className="mr-1.5 inline-block size-2 bg-hot align-[1px]" />
            <ChangeNote change={change} />
          </span>
        )}
      </button>
      {keys === null ? (
        // Not a hotkey macro: it has no key to sit on, so it keeps its switch.
        <Switch small quiet on={m.enabled} label={m.name} onToggle={() => void setEnabled(m.id, !m.enabled)} />
      ) : (
        <span className="flex items-center gap-2 text-[13px] font-semibold">
          <span
            aria-hidden="true"
            className={`size-2 flex-none ${isRunning ? "live-dot bg-hot" : m.enabled && keys.trim() ? "bg-ink" : "border border-muted"}`}
          />
          {isRunning ? "Running" : m.enabled && keys.trim() ? "On" : "Off"}
        </span>
      )}
    </li>
  );
}
