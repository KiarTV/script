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
  LIGHT_BAR,
  WHEEL,
  droppable,
  keyCenter,
  keyTop,
  parseHotkey,
  placeLabels,
  placeLeft,
  sideOf,
} from "./keyboard";
import type { Backlight } from "./api";
import type { Macro } from "./types";

const PAD = 0.45; // case around the keys
const LABEL_W = 3.4;
const ROW_H = 1.4;
const GLOW = "rgba(43, 89, 255, 0.6)"; // lens blue, as in the ping keyframe
const PALM = 1.5; // palm rest below the drawn case

/*
 * Kiar's photo of the G910, if it's on this PC (`local/` is gitignored: it's Logitech's
 * render, so it never goes in the repo or anything shared). Without it the board is drawn.
 * Pixel numbers are measured on that image: where key x/y 0 is, one key's width, and how
 * far the case reaches past the keys on each side, in keys.
 */
const photos = import.meta.glob<string>("./local/g910*.png", { eager: true, query: "?url", import: "default" });
const photoSrc = photos["./local/g910.png"];
/** The backlight alone (lit photo minus dark, as alpha): painted in any colour over the photo. */
const lightSrc = photos["./local/g910-light.png"];
const PHOTO = photoSrc
  ? { src: photoSrc, x0: 38.9, y0: 69.7, unit: 32.4, w: 846, h: 416, pad: { l: 1.2, t: 0.21, r: 1, b: 3.08 } }
  : null;
/** Shades between ink and muted, for the case and keycaps. */
const shade = (muted: number) => `color-mix(in srgb, var(--color-muted) ${muted}%, var(--color-ink))`;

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
  /** The keyboard's real colours from G HUB; null = unknown, then keys with a macro light up. */
  backlight?: Backlight | null;
}

const hotkeyOf = (m: Macro) => (m.trigger.kind === "hotkey" ? parseHotkey(m.trigger.keys) : null);

export function KeyboardMap(props: Props) {
  const { macros, running, hot, setHot, onOpen, bank, setBank, dropTarget, onGrab, onRemove, backlight } = props;
  // Keys lit in another colour than the base, as on the real board: G HUB's per-key colours,
  // then the light of each running macro (engine `Macro.light`).
  const keyLight = new Map(Object.entries(backlight?.keys ?? {}));
  for (const m of macros) {
    const id = m.light && KEYS.find((k) => k.id?.toLowerCase() === m.light?.key.trim().toLowerCase())?.id;
    if (id && m.light && running.includes(m.id)) keyLight.set(id, m.light.color);
  }
  const baseLight = backlight && backlight.base !== "#000000" ? backlight.base : null;
  // Banks with a running G-key macro: their M-key pulses, even while another bank is shown.
  const liveBanks = new Set(
    macros.flatMap((m) => {
      const b = running.includes(m.id) ? hotkeyOf(m)?.bank : undefined;
      return b ? [b] : [];
    }),
  );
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
  const pad = PHOTO?.pad ?? { l: PAD, t: PAD, r: PAD, b: PAD };
  const keysX = leftW + pad.l;
  const keysY = bandH + pad.t;
  const leftYs = placeLeft(
    left.map((g) => keysY + g.t.y),
    ROW_H,
  );

  const slabW = BOARD_W + pad.l + pad.r;
  const slabH = BOARD_H + pad.t + pad.b;
  const W = Math.max(leftW + slabW, ...topPlaced.map((p) => keysX + p.x + LABEL_W));
  const H = Math.max(bandH + slabH + (PHOTO ? 0 : PALM), ...leftYs.map((y) => y + 0.3));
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
  /**
   * A sculpted keycap: light catching the top edge, a darker front lip, backlit legend.
   * Shading sits in the background so the running pulse (a box-shadow) doesn't erase it.
   */
  const cap = (face: string, legend: string, glow?: string): CSSProperties => ({
    background: `linear-gradient(to bottom, rgba(255,255,255,0.16) 0 1px, transparent 1px), linear-gradient(to top, rgba(0,0,0,0.42) 0 ${u(0.1, 2)}, transparent ${u(0.1, 2)}), ${face}`,
    color: legend,
    textShadow: `0 0 ${u(0.1)} ${legend}`,
    boxShadow: glow ?? `0 ${u(0.05, 1)} ${u(0.08, 1)} rgba(0,0,0,0.65)`,
  });
  /**
   * On the photo a lit key is light shining through it: a colour-dodge blend brightens the
   * legend and the cap's edges far more than the dark cap, like a real backlit key. A plain
   * blue overlay would wash the cap out and hide its legend.
   */
  const photoLight = (glow?: string): CSSProperties => ({
    background: "color-mix(in srgb, var(--color-lens) 70%, var(--color-ink))",
    mixBlendMode: "color-dodge",
    boxShadow: glow,
  });
  /** The photo's backlight in `color`, over the whole photo or (inside a key) cut to it. */
  const lightLayer = (color: string, key?: { x: number; y: number; w: number; h: number }) => {
    if (!PHOTO || !lightSrc) return null;
    const img = { x: keysX - PHOTO.x0 / PHOTO.unit, y: keysY - PHOTO.y0 / PHOTO.unit, w: PHOTO.w / PHOTO.unit, h: PHOTO.h / PHOTO.unit };
    const place: CSSProperties = key
      ? {
          left: `${((img.x - key.x) / key.w) * 100}%`,
          top: `${((img.y - key.y) / key.h) * 100}%`,
          width: `${(img.w / key.w) * 100}%`,
          height: `${(img.h / key.h) * 100}%`,
        }
      : box(img.x, img.y, img.w, img.h);
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute"
        style={{ ...place, background: color, maskImage: `url(${lightSrc})`, maskSize: "100% 100%" }}
      />
    );
  };
  const darkCap = `linear-gradient(to bottom, ${shade(50)}, ${shade(22)})`;
  const litCap = "linear-gradient(to bottom, var(--color-lens), var(--color-lens-ink))";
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
      {PHOTO ? (
        <img
          src={PHOTO.src}
          alt=""
          draggable={false}
          className="pointer-events-none absolute max-w-none drop-shadow-[0_14px_22px_rgba(15,21,32,0.35)] select-none"
          style={box(keysX - PHOTO.x0 / PHOTO.unit, keysY - PHOTO.y0 / PHOTO.unit, PHOTO.w / PHOTO.unit, PHOTO.h / PHOTO.unit)}
        />
      ) : (
        <Case x={leftW} y={bandH} w={slabW} h={slabH} keysX={keysX} keysY={keysY} W={W} H={H} />
      )}
      {baseLight && lightLayer(baseLight)}

      {KEYS.map((key, i) => {
        if (PHOTO && !key.id) return null; // the photo already shows it
        if (key.legend === WHEEL)
          return (
            <div
              key={i}
              aria-hidden="true"
              className="absolute rounded-full"
              style={{
                ...box(keysX + key.x, keysY + key.y, key.w, key.h),
                background: `linear-gradient(to bottom, rgba(255,255,255,0.18), transparent 45%, rgba(0,0,0,0.5)), repeating-linear-gradient(90deg, ${shade(60)} 0 2px, var(--color-ink) 2px 5px)`,
                boxShadow: "inset 0 0 0 1px var(--color-ink), 0 1px 2px rgba(0,0,0,0.65)",
              }}
            />
          );
        const ms = (key.id && byKey.get(key.id)) || [];
        const on = isOn(ms);
        const glow = isLive(ms) ? undefined : `0 0 ${u(PHOTO ? 0.15 : 0.35)} ${GLOW}`;
        // Its own light: G HUB's colour or a running macro's; without G HUB, lens when it has a macro.
        const own = (key.id && keyLight.get(key.id)) || (!backlight && on ? "var(--color-lens)" : null);
        const capBox = { x: keysX + key.x + 0.06, y: keysY + key.y + 0.06, w: key.w - 0.12, h: key.h - 0.12 };
        const look = PHOTO
          ? own
            ? lightSrc
              ? { overflow: "hidden", boxShadow: backlight ? undefined : glow }
              : photoLight(glow)
            : {}
          : ms.length === 0
            ? cap(darkCap, own ?? baseLight ?? "var(--color-off)")
            : on
              ? cap(litCap, "var(--color-surface)", glow)
              : cap(darkCap, "var(--color-surface)");
        return (
          <div
            key={i}
            aria-hidden="true"
            data-key={droppable(key.id) ? key.id : undefined}
            data-state={ms.length ? (on ? "on" : "off") : undefined}
            onMouseEnter={ms[0] ? () => setHot(ms[0].id) : undefined}
            onMouseLeave={ms[0] ? () => setHot(null) : undefined}
            onClick={ms[0] ? () => onOpen(ms[0].id) : undefined}
            onPointerDown={ms[0] ? (e) => onGrab(e, ms[0].id) : undefined}
            className={`absolute box-border flex items-start justify-start rounded-[5px] font-mono leading-none ${
              ms.length && !on ? "ring-[1.5px] ring-off ring-inset" : ""
            } ${isLive(ms) ? "live-dot" : ""
            } ${
              key.id && key.id === dropTarget
                ? "outline-3 outline-offset-1 outline-highlight"
                : key.id && hotKeys.has(key.id)
                  ? "outline-2 outline-offset-1 outline-surface"
                  : ""
            } ${ms[0] ? "cursor-grab" : ""}`}
            style={{
              ...box(capBox.x, capBox.y, capBox.w, capBox.h),
              ...look,
              padding: `${u(0.24)} ${u(0.14)} 0`, // clear of lines running along the row gaps
              fontSize: u(0.26, 8),
            }}
          >
            {!PHOTO && key.legend}
            {PHOTO && own && lightLayer(own, capBox)}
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
          // The real keys are tiny: the hit area reaches a little past the cap.
          className={`absolute box-border flex cursor-pointer items-start justify-start rounded-[4px] border-none font-mono leading-none before:absolute before:-inset-[4px] before:content-[''] ${
            liveBanks.has(b.bank) ? "live-dot" : ""
          } ${PHOTO && bank !== b.bank ? "bg-transparent hover:ring-2 hover:ring-surface/70" : ""}`}
          style={{
            ...box(keysX + b.x + 0.03, keysY + b.y + 0.03, b.w - 0.06, b.h - 0.06),
            ...(bank === b.bank
              ? PHOTO
                ? {
                    // The shown bank's M-key is lit, like the real one: in the backlight colour.
                    background: baseLight ?? "var(--color-lens)",
                    color: "var(--color-ink)",
                    boxShadow: `0 0 ${u(0.3)} ${baseLight ?? GLOW}`,
                  }
                : cap(litCap, "var(--color-surface)", `0 0 ${u(0.25)} ${GLOW}`)
              : PHOTO
                ? {}
                : cap(darkCap, "var(--color-off)")),
            padding: `${u(0.1)} ${u(0.06)} 0`,
            fontSize: u(0.2, 7),
          }}
        >
          {(!PHOTO || bank === b.bank) && `M${b.bank}`}
        </button>
      ))}

      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <defs>
          <clipPath id="keyboard-case">
            {/* The photo's case curves in at the sides */}
            <rect x={leftW + (PHOTO ? 0.4 : 0)} y={bandH} width={slabW - (PHOTO ? 0.8 : 0)} height={slabH} />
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

interface CaseProps {
  x: number;
  y: number;
  w: number;
  h: number;
  keysX: number;
  keysY: number;
  W: number;
  H: number;
}

/**
 * The G910's body, drawn by us: palm rest, case with a raised back deck holding the light
 * bar and lock LEDs, and the plate the keys float over. Same units as the keys.
 */
function Case({ x, y, w, h, keysX, keysY, W, H }: CaseProps) {
  const deckH = keysY - y + 1.15; // down to just above the F-row
  const palmTop = y + h - 0.3;
  const palm = `M ${x + 0.5} ${palmTop} H ${x + w - 0.5} L ${x + w - 1.3} ${palmTop + PALM - 0.35} Q ${x + w - 1.4} ${palmTop + PALM} ${x + w - 1.9} ${palmTop + PALM} H ${x + 1.9} Q ${x + 1.4} ${palmTop + PALM} ${x + 1.3} ${palmTop + PALM - 0.35} Z`;
  const stop = (offset: string, color: string) => <stop offset={offset} style={{ stopColor: color }} />;
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-[0_14px_22px_rgba(15,21,32,0.35)]"
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="case-body" x1="0" y1="0" x2="0" y2="1">
          {stop("0", shade(34))}
          {stop("0.08", shade(16))}
          {stop("1", "var(--color-ink)")}
        </linearGradient>
        <linearGradient id="case-deck" x1="0" y1="0" x2="0" y2="1">
          {stop("0", shade(40))}
          {stop("1", shade(14))}
        </linearGradient>
        <linearGradient id="case-palm" x1="0" y1="0" x2="0" y2="1">
          {stop("0", shade(8))}
          {stop("0.25", shade(26))}
          {stop("1", "var(--color-ink)")}
        </linearGradient>
        <filter id="light-glow" x="-20%" y="-300%" width="140%" height="700%">
          <feGaussianBlur stdDeviation="0.12" />
        </filter>
      </defs>
      <path d={palm} fill="url(#case-palm)" />
      <rect x={x + w * 0.2} y={palmTop + 0.35} width={2.2} height={0.35} rx={0.08} style={{ fill: shade(6) }} />
      <rect x={x} y={y} width={w} height={h} rx={0.55} fill="url(#case-body)" strokeWidth={0.04} style={{ stroke: "rgba(255,255,255,0.1)" }} />
      <rect x={x + 0.04} y={y + 0.04} width={w - 0.08} height={deckH} rx={0.5} fill="url(#case-deck)" />
      <line x1={x + 0.4} x2={x + w - 0.4} y1={y + 0.06} y2={y + 0.06} strokeWidth={0.03} style={{ stroke: "rgba(255,255,255,0.22)" }} />
      <rect x={x + 0.18} y={y + deckH + 0.1} width={w - 0.36} height={h - deckH - 0.28} rx={0.3} style={{ fill: shade(10) }} />
      <rect x={keysX + LIGHT_BAR.x} y={y + 0.12} width={LIGHT_BAR.w} height={0.2} rx={0.08} className="fill-lens" filter="url(#light-glow)" />
      <rect x={keysX + LIGHT_BAR.x + 0.1} y={y + 0.16} width={LIGHT_BAR.w - 0.2} height={0.1} rx={0.05} style={{ fill: "color-mix(in srgb, var(--color-lens) 45%, var(--color-surface))" }} />
      {[0, 1, 2].map((i) => (
        <circle key={i} cx={keysX + LIGHT_BAR.ledsX} cy={keysY + 0.25 + i * 0.25} r={0.05} className="fill-lens" />
      ))}
    </svg>
  );
}
