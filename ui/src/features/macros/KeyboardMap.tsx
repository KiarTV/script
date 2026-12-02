// The keyboard on the Macros page (ADR 0006), after the assignments view of Logitech's
// keyboard software: bound keys light up, and a line runs from each to a label with its
// macro's name, left of the board for the left letter keys and above it for the rest.
// Macros are dropped on keys to bind them (ADR 0008); M1–M3 pick the G-key bank shown.
import type { CSSProperties, PointerEvent } from "react";
import {
  BANK_KEYS,
  BOARD_H,
  BOARD_W,
  KEYS,
  WHEEL,
  droppable,
  keyCenter,
  keyTop,
  parseHotkey,
  placeLabels,
  placeLeft,
  sideOf,
} from "./keyboard";
import type { Macro } from "./types";

const PAD = 0.45; // case around the keys
const LABEL_W = 3.4;
const ROW_H = 1.4;
const GLOW = "rgba(43, 89, 255, 0.6)"; // lens blue, as in the ping keyframe

interface Props {
  macros: Macro[];
  running: string[];
  /** The macro under the pointer here or in the list. */
  hot: string | null;
  setHot: (id: string | null) => void;
  onOpen: (id: string) => void;
  /** G-key bank shown (1–3). */
  bank: number;
  setBank: (bank: number) => void;
  /** Key id a dragged macro is over. */
  dropTarget: string | null;
  /** Pointer went down on a bound key or label: may become a drag off the key. */
  onGrab: (e: PointerEvent, id: string) => void;
  onRemove: (id: string) => void;
}

const hotkeyOf = (m: Macro) => (m.trigger.kind === "hotkey" ? parseHotkey(m.trigger.keys) : null);

export function KeyboardMap(props: Props) {
  const { macros, running, hot, setHot, onOpen, bank, setBank, dropTarget, onGrab, onRemove } = props;
  // One callout per key; macros on the same key share it. G-keys show the chosen bank.
  const byKey = new Map<string, Macro[]>();
  for (const m of macros) {
    const hk = hotkeyOf(m);
    if (hk && (hk.bank ?? bank) === bank) byKey.set(hk.main, [...(byKey.get(hk.main) ?? []), m]);
  }
  const groups = [...byKey].flatMap(([id, ms]) => {
    const c = keyCenter(id);
    const t = keyTop(id);
    return c && t ? [{ id, ms, c, t, side: sideOf(id) }] : [];
  });
  const top = groups.filter((g) => g.side === "top");
  const left = groups.filter((g) => g.side === "left");

  const topPlaced = placeLabels(
    top.map((g) => g.c.x),
    LABEL_W,
  );
  const rows = top.length ? Math.max(...topPlaced.map((p) => p.row)) + 1 : 0;
  const bandH = rows ? rows * ROW_H + 0.6 : 0.2;
  const leftW = left.length ? LABEL_W + 1.2 : 0;
  const keysX = leftW + PAD;
  const keysY = bandH + PAD;
  const leftYs = placeLeft(
    left.map((g) => keysY + g.t.y),
    ROW_H,
  );

  const slabW = BOARD_W + 2 * PAD;
  const slabH = BOARD_H + 2 * PAD;
  const W = Math.max(leftW + slabW, ...topPlaced.map((p) => keysX + p.x + LABEL_W));
  const H = Math.max(bandH + slabH, ...leftYs.map((y) => y + 0.3));
  const box = (x: number, y: number, w: number, h: number): CSSProperties => ({
    left: `${(x / W) * 100}%`,
    top: `${(y / H) * 100}%`,
    width: `${(w / W) * 100}%`,
    height: `${(h / H) * 100}%`,
  });
  // Sizes in key units, so everything scales with the board; text never gets unreadable.
  const u = (units: number, min = 0) => `max(${min}px, ${((units * 100) / W).toFixed(3)}cqw)`;

  const hotKeys = (() => {
    const m = macros.find((x) => x.id === hot);
    const hk = m && hotkeyOf(m);
    return new Set(hk ? [hk.main, ...hk.mods] : []);
  })();
  const isOn = (ms: Macro[]) => ms.some((m) => m.enabled);
  const isLive = (ms: Macro[]) => ms.some((m) => running.includes(m.id));

  /** A label whose underline runs from `x` at height `y`; it grows upward with its text. */
  const label = (g: (typeof groups)[number], x: number, y: number) => {
    const on = isOn(g.ms);
    const only = g.ms.length === 1 ? g.ms[0] : null;
    const combo = only?.trigger.kind === "hotkey" && hotkeyOf(only)?.mods.length ? only.trigger.keys : null;
    return (
      <div
        key={g.id}
        className={`absolute box-border flex flex-col justify-end border-b-2 pb-[0.15em] ${on ? "border-lens" : "border-muted"}`}
        style={{ left: `${(x / W) * 100}%`, width: `${(LABEL_W / W) * 100}%`, bottom: `${((H - y) / H) * 100}%` }}
      >
        {g.ms.slice(0, 2).map((m) => (
          <div key={m.id} className="group flex min-w-0 items-center gap-[0.3em]">
            <button
              type="button"
              onClick={() => onOpen(m.id)}
              onPointerDown={(e) => onGrab(e, m.id)}
              onMouseEnter={() => setHot(m.id)}
              onMouseLeave={() => setHot(null)}
              onFocus={() => setHot(m.id)}
              onBlur={() => setHot(null)}
              aria-label={`Edit ${m.name}`}
              className={`flex min-w-0 cursor-pointer items-center gap-[0.4em] border-none bg-transparent p-0 text-left font-heading leading-tight font-bold ${
                m.enabled ? "text-ink" : "text-muted"
              }`}
              style={{ fontSize: u(0.36, 11) }}
            >
              <span
                aria-hidden="true"
                className={`size-[0.7em] flex-none rounded-[2px] ${m.enabled ? "bg-lens" : "bg-off"} ${
                  running.includes(m.id) ? "live-dot" : ""
                }`}
              />
              <span className={`truncate ${hot === m.id ? "underline decoration-2 underline-offset-2" : ""}`}>{m.name}</span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(m.id)}
              aria-label={`Take ${m.name} off its key`}
              title="Take it off this key"
              className="flex-none cursor-pointer rounded border-none bg-transparent px-[0.2em] font-ui leading-none text-muted opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
              style={{ fontSize: u(0.36, 12) }}
            >
              ×
            </button>
          </div>
        ))}
        {combo && (
          <span className="truncate pl-[1.45em] font-mono leading-tight text-muted" style={{ fontSize: u(0.27, 10) }}>
            {combo}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="@container relative w-full" style={{ aspectRatio: `${W} / ${H}` }}>
      {/* Case and plate */}
      <div
        className="absolute rounded-2xl bg-ink shadow-[0_14px_32px_rgba(15,21,32,0.28)]"
        style={box(leftW, bandH, slabW, slabH)}
      />
      <div className="absolute rounded-xl border border-muted/60" style={box(leftW + 0.15, bandH + 0.15, slabW - 0.3, slabH - 0.3)} />

      {KEYS.map((key, i) => {
        if (key.legend === WHEEL)
          return (
            <div
              key={i}
              aria-hidden="true"
              className="absolute rounded-full border border-solid border-ink/80"
              style={{
                ...box(keysX + key.x + 0.05, keysY + key.y + 0.05, key.w - 0.1, key.h - 0.1),
                background:
                  "repeating-linear-gradient(90deg, color-mix(in srgb, var(--color-muted) 55%, transparent) 0 2px, var(--color-ink) 2px 5px)",
              }}
            />
          );
        const ms = (key.id && byKey.get(key.id)) || [];
        const on = isOn(ms);
        const look =
          ms.length === 0
            ? "bg-muted/35 border-ink/80 text-off"
            : on
              ? "bg-lens border-lens-ink text-surface"
              : "bg-muted/35 border-off text-surface ring-[1.5px] ring-off ring-inset";
        return (
          <div
            key={i}
            aria-hidden="true"
            data-key={droppable(key.id) ? key.id : undefined}
            onMouseEnter={ms[0] ? () => setHot(ms[0].id) : undefined}
            onMouseLeave={ms[0] ? () => setHot(null) : undefined}
            onClick={ms[0] ? () => onOpen(ms[0].id) : undefined}
            onPointerDown={ms[0] ? (e) => onGrab(e, ms[0].id) : undefined}
            className={`absolute box-border flex items-start justify-start rounded-[5px] border-solid font-mono leading-none ${look} ${
              isLive(ms) ? "live-dot" : ""
            } ${
              key.id && key.id === dropTarget
                ? "outline-3 outline-offset-1 outline-highlight"
                : key.id && hotKeys.has(key.id)
                  ? "outline-2 outline-offset-1 outline-surface"
                  : ""
            } ${ms[0] ? "cursor-grab" : ""}`}
            style={{
              ...box(keysX + key.x + 0.05, keysY + key.y + 0.05, key.w - 0.1, key.h - 0.1),
              borderWidth: `0 0 ${u(0.09, 2)} 0`,
              padding: `${u(0.24)} ${u(0.14)} 0`, // clear of lines running along the row gaps
              fontSize: u(0.26, 8),
              boxShadow: on && !isLive(ms) ? `0 0 ${u(0.35)} ${GLOW}` : undefined,
            }}
          >
            {key.legend}
          </div>
        );
      })}

      {BANK_KEYS.map((b) => (
        <button
          key={b.bank}
          type="button"
          onClick={() => setBank(b.bank)}
          aria-pressed={bank === b.bank}
          aria-label={`Show G-key macros of bank M${b.bank}`}
          title={`G-keys: bank M${b.bank}`}
          className={`absolute box-border flex cursor-pointer items-start justify-start rounded-[5px] border-0 border-solid font-mono leading-none ${
            bank === b.bank ? "border-lens-ink bg-lens text-surface" : "border-ink/80 bg-muted/35 text-off hover:text-surface"
          }`}
          style={{
            ...box(keysX + b.x + 0.05, keysY + b.y + 0.05, b.w - 0.1, b.h - 0.1),
            borderBottomWidth: u(0.09, 2),
            padding: `${u(0.24)} ${u(0.1)} 0`,
            fontSize: u(0.24, 8),
          }}
        >
          M{b.bank}
        </button>
      ))}

      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <defs>
          <clipPath id="keyboard-case">
            <rect x={leftW} y={bandH} width={slabW} height={slabH} />
          </clipPath>
        </defs>
        {[
          ...top.map((g, i) => {
            const x = keysX + g.c.x;
            const from = bandH - topPlaced[i].row * ROW_H - 0.3;
            return { g, pts: `${x},${from} ${x},${keysY + g.t.y + 0.15}` };
          }),
          ...left.map((g, i) => {
            // Angle outside the case, then along the gap above the key's row, so the line
            // never runs across a keycap.
            const gap = keysY + g.t.y;
            const dotX = keysX + g.t.x + Math.min(0.35, g.c.x - g.t.x);
            return { g, pts: `${LABEL_W + 0.1},${leftYs[i]} ${leftW - 0.15},${gap} ${dotX},${gap}` };
          }),
        ].map(({ g, pts }) => {
          const on = isOn(g.ms);
          const thick = g.ms.some((m) => m.id === hot) ? 0.09 : 0.05;
          const [x, y] = pts.split(" ").at(-1)?.split(",").map(Number) ?? [0, 0];
          return (
            <g key={g.id}>
              {/* Ink halo so a line stays readable where it crosses keycaps */}
              <polyline points={pts} fill="none" className="stroke-ink" strokeWidth={thick + 0.1} clipPath="url(#keyboard-case)" />
              <polyline points={pts} fill="none" strokeWidth={thick} className={on ? "stroke-lens" : "stroke-off"} />
              <circle cx={x} cy={y} r={0.12} className={`fill-surface ${on ? "stroke-lens" : "stroke-off"}`} strokeWidth={0.04} />
            </g>
          );
        })}
      </svg>

      {top.map((g, i) => label(g, keysX + g.c.x, bandH - topPlaced[i].row * ROW_H - 0.3))}
      {left.map((g, i) => label(g, 0.1, leftYs[i]))}
    </div>
  );
}
