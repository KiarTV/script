// The keyboard on the Macros page (ADR 0006), after the assignments view of Logitech's
// keyboard software: bound keys light up, and a line runs from each to its macro's name.
import type { CSSProperties } from "react";
import { BOARD_H, BOARD_W, KEYS, keyCenter, parseHotkey, placeLabels } from "./keyboard";
import type { Macro } from "./types";

const PAD = 0.4; // ink around the keys
const LABEL_W = 3.4;
const ROW_H = 1.25;

interface Props {
  macros: Macro[];
  running: string[];
  /** The macro under the pointer here or in the list. */
  hot: string | null;
  setHot: (id: string | null) => void;
  onOpen: (id: string) => void;
}

const hotkeyOf = (m: Macro) => (m.trigger.kind === "hotkey" ? parseHotkey(m.trigger.keys) : null);

export function KeyboardMap({ macros, running, hot, setHot, onOpen }: Props) {
  // One callout per key; two macros on the same key share it.
  const byKey = new Map<string, Macro[]>();
  for (const m of macros) {
    const hk = hotkeyOf(m);
    if (hk) byKey.set(hk.main, [...(byKey.get(hk.main) ?? []), m]);
  }
  const groups = [...byKey].flatMap(([id, ms]) => {
    const c = keyCenter(id);
    return c ? [{ id, ms, c }] : [];
  });
  const placed = placeLabels(
    groups.map((g) => g.c.x),
    LABEL_W,
  );
  const rows = groups.length ? Math.max(...placed.map((p) => p.row)) + 1 : 0;

  const bandH = rows * ROW_H + (rows ? 0.5 : 0);
  const boardX = PAD;
  const boardY = bandH + PAD;
  const W = Math.max(BOARD_W + 2 * PAD, ...placed.map((p) => PAD + p.x + LABEL_W));
  const H = bandH + BOARD_H + 2 * PAD;
  const box = (x: number, y: number, w: number, h: number): CSSProperties => ({
    left: `${(x / W) * 100}%`,
    top: `${(y / H) * 100}%`,
    width: `${(w / W) * 100}%`,
    height: `${(h / H) * 100}%`,
  });
  // Text sized in key units, so it scales with the board but never gets unreadable.
  const em = (units: number, min: number) => `max(${min}px, ${((units * 100) / W).toFixed(3)}cqw)`;

  const hotKeys = (() => {
    const m = macros.find((x) => x.id === hot);
    const hk = m && hotkeyOf(m);
    return new Set(hk ? [hk.main, ...hk.mods] : []);
  })();

  return (
    <div className="@container relative w-full" style={{ aspectRatio: `${W} / ${H}` }}>
      <div className="absolute rounded-2xl bg-ink" style={box(0, bandH, BOARD_W + 2 * PAD, BOARD_H + 2 * PAD)} />

      {KEYS.map((key, i) => {
        const ms = (key.id && byKey.get(key.id)) || [];
        const on = ms.some((m) => m.enabled);
        const live = ms.some((m) => running.includes(m.id));
        const look = ms.length === 0 ? "border border-muted text-off" : on ? "bg-lens text-surface" : "border-2 border-off text-surface";
        return (
          <div
            key={i}
            aria-hidden="true"
            onMouseEnter={ms[0] ? () => setHot(ms[0].id) : undefined}
            onMouseLeave={ms[0] ? () => setHot(null) : undefined}
            onClick={ms[0] ? () => onOpen(ms[0].id) : undefined}
            className={`absolute box-border flex items-center justify-center rounded-[5px] font-mono leading-none ${look} ${
              live ? "live-dot" : ""
            } ${key.id && hotKeys.has(key.id) ? "outline-2 outline-offset-1 outline-surface" : ""} ${ms[0] ? "cursor-pointer" : ""}`}
            style={{ ...box(boardX + key.x + 0.05, boardY + key.y + 0.05, key.w - 0.1, key.h - 0.1), fontSize: em(0.28, 8) }}
          >
            {key.legend}
          </div>
        );
      })}

      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        viewBox={`0 0 ${W} ${H}`}
        aria-hidden="true"
      >
        {groups.map((g, i) => {
          const x = boardX + g.c.x;
          const keyTop = boardY + g.c.y - 0.35;
          const labelBottom = bandH - placed[i].row * ROW_H - 0.15;
          const on = g.ms.some((m) => m.enabled);
          const thick = g.ms.some((m) => m.id === hot) ? 0.09 : 0.05;
          return (
            <g key={g.id}>
              <line x1={x} y1={labelBottom} x2={x} y2={bandH} strokeWidth={thick} className={on ? "stroke-lens" : "stroke-muted"} />
              <line x1={x} y1={bandH} x2={x} y2={keyTop} strokeWidth={thick} className={on ? "stroke-lens" : "stroke-off"} />
              <circle cx={x} cy={keyTop} r={0.11} className={`fill-surface ${on ? "stroke-lens" : "stroke-off"}`} strokeWidth={0.04} />
            </g>
          );
        })}
      </svg>

      {groups.map((g, i) => {
        const top = bandH - (placed[i].row + 1) * ROW_H;
        const on = g.ms.some((m) => m.enabled);
        const combo = g.ms.length === 1 && g.ms[0].trigger.kind === "hotkey" && hotkeyOf(g.ms[0])?.mods.length ? g.ms[0].trigger.keys : null;
        return (
          <div
            key={g.id}
            className={`absolute box-border flex flex-col justify-end border-b-2 ${on ? "border-lens" : "border-muted"}`}
            style={box(PAD + g.c.x, top, LABEL_W, ROW_H - 0.15)}
          >
            {g.ms.slice(0, 2).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onOpen(m.id)}
                onMouseEnter={() => setHot(m.id)}
                onMouseLeave={() => setHot(null)}
                onFocus={() => setHot(m.id)}
                onBlur={() => setHot(null)}
                aria-label={`Edit ${m.name}`}
                className={`cursor-pointer truncate border-none bg-transparent p-0 text-left font-heading leading-tight font-bold ${
                  m.enabled ? "text-ink" : "text-muted"
                } ${hot === m.id ? "underline decoration-2 underline-offset-2" : ""}`}
                style={{ fontSize: em(0.36, 11) }}
              >
                {m.name}
              </button>
            ))}
            {combo && (
              <span className="truncate font-mono leading-tight text-muted" style={{ fontSize: em(0.27, 10) }}>
                {combo}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
