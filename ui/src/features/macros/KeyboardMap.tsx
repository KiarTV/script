// The keyboard on the Macros page (ADR 0006), after the assignments view of Logitech's
// keyboard software: keys with a macro turn black, and a line runs from each to a label with
// its macro's name, left of the board for the left letter keys and above it for the rest.
// Macros are dropped on keys to bind them (ADR 0008); M1–M3 pick the G-key bank shown.
// Friends don't own a G910 (ADR 0014): the drawn board is a generic full-size keyboard, with
// the G-key column only when G HUB is there or a macro already sits on a G-key.
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent } from "react";
import {
  BANK_KEYS,
  BOARD_H,
  BOARD_W,
  KEYS,
  SHIFT_X,
  SHIFT_Y,
  WHEEL,
  droppable,
  gkeyOf,
  keyCenter,
  keyTop,
  parseHotkey,
  groupLabels,
  placeLeft,
  sideOf,
  keyLabel,
} from "./keyboard";
import { CROSS, PixelIcon } from "../shell/PixelIcon";
import type { Backlight } from "./api";
import type { Macro } from "./types";
import { PHOTO_FILE, lightSrc, useBoardPrefs } from "./boardPrefs";
import { drawnBoard } from "./layouts";

const PAD = 0.45; // case around the keys
const LABEL_W = 4.2;
const ROW_H = 1.7; // a callout: name over its key chip
// Legends a real keyboard prints as symbols, drawn on the bitmap grid like the rest of the app.
const LEFT = ["........", "..#.....", ".##.....", "########", "########", ".##.....", "..#.....", "........"];
const SHIFT = ["...##...", "..#..#..", ".#....#.", "###..###", "..#..#..", "..#..#..", "..####..", "........"];
const mirror = (rows: string[]) => rows.map((r) => [...r].reverse().join(""));
const turn = (rows: string[]) => rows.map((_, y) => rows.map((r) => r[y]).join("")); // ← becomes ↑
const PAGE_UP = ["########", "........", "...##...", "..####..", ".######.", "...##...", "...##...", "........"];
const KEY_ICONS: Record<string, string[]> = {
  Shift: SHIFT,
  Caps: [...SHIFT.slice(0, 5), "..####..", "........", "..####.."],
  Enter: ["........", "......#.", "......#.", "..#...#.", ".##...#.", "#######.", ".##.....", "..#....."],
  Back: ["........", "........", "..#.....", ".##.....", "########", ".##.....", "..#.....", "........"],
  Tab: ["#.#.....", "########", "#.#.....", "........", ".....#.#", "########", ".....#.#", "........"],
  Win: [".###.###", ".###.###", ".###.###", "........", ".###.###", ".###.###", ".###.###", "........"],
  Menu: [".######.", ".#....#.", ".#.##.#.", ".#....#.", ".#.##.#.", ".#....#.", ".######.", "........"],
  "←": LEFT,
  "→": mirror(LEFT),
  "↑": turn(LEFT),
  "↓": [...turn(LEFT)].reverse(),
  // Names too long for a 1u cap in an 8px pixel font.
  Home: ["...##...", "..####..", ".######.", "########", ".#....#.", ".#.##.#.", ".#.##.#.", "........"],
  PgUp: PAGE_UP,
  PgDn: [...PAGE_UP].reverse(),
  Pause: ["........", ".##..##.", ".##..##.", ".##..##.", ".##..##.", ".##..##.", ".##..##.", "........"],
  Num: [".#.#.#..", "........", ".#.#.#..", "........", ".#.#.#..", "........", ".###.#..", "........"],
};
/** Word keys, printed small on the G910 (Ctrl, the nav block, Num): 8px at any size. */
const WORD_KEYS = new Set([
  ...["Ctrl", "Alt", "AltGr", "Win", "Menu", "Prt", "Scr", "Pause", "Ins", "Home", "PgUp", "Del", "End", "PgDn", "Num"],
  ...["Strg", "Druck", "Rollen", "Einfg", "Pos1", "Entf", "Ende"], // German print (layouts.ts)
]);
/** Short forms on a small board, where the start of the word wouldn't do. */
const SHORT: Record<string, string> = { AltGr: "AGR" };
const GLOW ="color-mix(in srgb, var(--color-hot) 60%, transparent)";

const isGkey = (id: string | null) => !!id && /^G[1-9]$/.test(id);

/**
 * The drawn board's materials live in styles.css (`--kb-*`, one set per theme). A sculpted
 * keycap is a skirt whose sides catch the light and an inset, dished top face that carries
 * the legend; shading is background, so the running glow (a box-shadow) never erases it.
 * Caps: `empty` = no macro, `bound` = holds a macro, `off` = holds one that's switched off.
 */
const CAP = { light: "empty", dark: "bound", off: "off" } as const;
const kb = (name: string) => `var(--kb-${name})`;
const shade = (pct: number) => `color-mix(in srgb, var(--kb-shadow) ${pct}%, transparent)`;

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
  /** A click on a key: the list shows only the macros on it (every bank). */
  onPickKey: (id: string) => void;
  /** The key the list is filtered to. */
  picked: string | null;
  /** Right-click on a key or its callout: plugin actions for it (ADR 0035). */
  onKeyMenu?: (id: string, x: number, y: number, keyboard: boolean) => void;
}

/** A right-click, or the menu key / Shift+F10 (no pointer: open under the element). */
const menuAt = (e: ReactMouseEvent, open: (x: number, y: number, keyboard: boolean) => void) => {
  e.preventDefault();
  const r = e.currentTarget.getBoundingClientRect();
  if (e.clientX === 0 && e.clientY === 0) open(r.left + 8, r.bottom, true);
  else open(e.clientX, e.clientY, false);
};

const hotkeyOf = (m: Macro) => (m.trigger.kind === "hotkey" ? parseHotkey(m.trigger.keys) : null);

export function KeyboardMap(props: Props) {
  const { macros, running, hot, setHot, onOpen, bank, setBank, dropTarget, onGrab, onRemove, backlight, onPickKey, picked, onKeyMenu } =
    props;
  // Kiar's photo when it's on this PC and Settings says to show it; else the drawn board.
  const showPhoto = useBoardPrefs((st) => st.photo);
  const PHOTO = showPhoto ? PHOTO_FILE : null;
  const lang = useBoardPrefs((st) => (st.lang === "auto" ? st.detected : st.lang));
  const size = useBoardPrefs((st) => st.size);
  // The photo keeps the G910's measured layout; everyone else gets the chosen board.
  const board = PHOTO ? { keys: KEYS, w: BOARD_W, h: BOARD_H } : drawnBoard(lang, size);
  // The board's width in px: callout text has a minimum size, so their spacing can't be in key units alone.
  const ref = useRef<HTMLDivElement>(null);
  const [px, setPx] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setPx(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Keys lit in another colour than the base, as on the real board: G HUB's per-key colours,
  // then each running macro's key in its colour; a G-key running on another bank in yellow,
  // and the current bank wins a shared G-key (engine `refresh_lights`, ADR 0024).
  const keyLight = new Map(Object.entries(backlight?.keys ?? {}));
  const runColor = useBoardPrefs((st) => st.runColor);
  const current = new Set<string>();
  for (const m of macros) {
    const hk = hotkeyOf(m);
    if (!hk || !running.includes(m.id)) continue;
    const here = hk.bank === undefined || hk.bank === bank;
    if (!here && current.has(hk.main)) continue;
    keyLight.set(hk.main, here ? (m.light?.color ?? runColor) : "var(--color-highlight)");
    if (here) current.add(hk.main);
  }
  const baseLight = backlight && backlight.base !== "#000000" ? backlight.base : null;
  // G-keys only where they exist: Kiar's G910 photo, G HUB found, or a macro already on one.
  const gkeys =
    !!PHOTO || !!backlight || macros.some((m) => m.trigger.kind === "hotkey" && gkeyOf(m.trigger.keys));
  const keys = board.keys.filter((key) => gkeys || !isGkey(key.id));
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
    if (hk && (hk.bank ?? bank) === bank && (gkeys || !isGkey(hk.main)))
      byKey.set(hk.main, [...(byKey.get(hk.main) ?? []), m]);
  }
  const onBoard = new Set(keys.map((key) => key.id));
  const offBoard = macros.filter((m) => {
    const hk = hotkeyOf(m);
    return hk && !isGkey(hk.main) && !onBoard.has(hk.main);
  });
  const groups = [...byKey].flatMap(([id, ms]) => {
    const c = keyCenter(id, keys);
    const t = keyTop(id, keys);
    // The drawn board keeps callouts above it, like G HUB, except G1–G5: their column gets
    // side labels as on the photo, cleaner than long lines up from the board's edge.
    return c && t ? [{ id, ms, c, t, side: PHOTO || isGkey(id) ? sideOf(id) : ("top" as const) }] : [];
  });
  const top = groups.filter((g) => g.side === "top");
  const left = groups.filter((g) => g.side === "left");

  const leftW = left.length ? LABEL_W + 1.2 : 0;
  const pad = PHOTO?.pad ?? { l: PAD, t: PAD, r: PAD, b: PAD };
  // Without G-keys the board starts where the standard keys do.
  const cut = { x: gkeys ? 0 : SHIFT_X, y: gkeys ? 0 : SHIFT_Y };
  const keysX = leftW + pad.l - cut.x;
  const slabW = board.w - cut.x + pad.l + pad.r;
  const slabH = board.h - cut.y + pad.t + pad.b;
  // One row of labels above the board; neighbouring keys share one (ADR 0044).
  const shared = groupLabels(
    top.map((g) => g.c.x),
    LABEL_W,
    0.1 - keysX, // a shared label may grow left to the view's edge
  ).map((s) => ({ ...s, gs: s.at.map((i) => top[i]) }));
  const W = Math.max(leftW + slabW, ...shared.map((s) => keysX + s.x + s.w));

  // A callout's real height (names over a key chip, with the text's minimum sizes), in key units.
  const perKey = px / W;
  const chip = px >= 880 ? 16 : 8;
  const line = Math.max(11, 0.36 * perKey) * 1.25;
  const names = Math.min(2, Math.max(1, ...groups.map((g) => g.ms.length)));
  const rowH = perKey ? Math.max(ROW_H, (names * line + chip * 1.6 + 15) / perKey) : ROW_H;
  // A shared label lists every macro, each with its own key chip.
  const listed = Math.max(1, ...shared.map((s) => (s.gs.length > 1 ? s.gs.reduce((n, g) => n + g.ms.length, 0) : 0)));
  const listH = perKey ? (listed * Math.max(line, chip + 8) + 15) / perKey : ROW_H;
  const bandH = shared.length ? Math.max(rowH, listH) + 0.6 : 0.2;
  const keysY = bandH + pad.t - cut.y;
  const leftYs = placeLeft(
    left.map((g) => keysY + g.t.y),
    rowH,
  );
  const H = Math.max(bandH + slabH + (PHOTO ? 0 : 0.5), ...leftYs.map((y) => y + 0.3));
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
  const drop = `0 ${u(0.02, 1)} 0 ${shade(22)}, 0 ${u(0.06, 2)} ${u(0.1, 3)} -1px ${shade(24)}`;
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
  const isOn = (ms: Macro[]) => ms.some((m) => m.enabled);
  const isLive = (ms: Macro[]) => ms.some((m) => running.includes(m.id));

  /** A key chip, in the machine's voice: pink while it runs. */
  const keyChip = (ms: Macro[], keys: string, extra = "") => {
    const on = isOn(ms);
    return (
      <span
        className={`hidden truncate rounded-[3px] px-[5px] py-[3px] font-pixel text-[16px] leading-none @min-[880px]:block ${extra} ${
          isLive(ms) ? "stay-light live-dot bg-hot text-ink" : on ? "bg-ink text-surface" : "border border-off text-muted"
        }`}
      >
        {keyLabel(keys)}
      </span>
    );
  };
  const keysOf = (m: Macro) => (m.trigger.kind === "hotkey" ? m.trigger.keys : "");
  /**
   * A label whose underline runs from `x` at height `y`; it grows upward with its text. A
   * shared label (`each`) lists every macro with its own key chip.
   */
  const label = (g: { id: string; ms: Macro[] }, x: number, y: number, o: { w?: number; each?: boolean } = {}) => {
    const on = isOn(g.ms);
    const w = o.w ?? LABEL_W;
    return (
      <div
        key={g.id}
        onContextMenu={onKeyMenu && !o.each ? (e) => menuAt(e, (x, y, k) => onKeyMenu(g.id, x, y, k)) : undefined}
        className={`absolute box-border flex flex-col justify-end border-b-[1.5px] pb-[0.2em] ${
          isLive(g.ms) ? "border-hot" : on ? "border-ink" : "border-off"
        }`}
        style={{
          left: `${(x / W) * 100}%`,
          width: `${(w / W) * 100}%`,
          bottom: `${((H - y) / H) * 100}%`,
          paddingLeft: u(0.2),
          paddingRight: o.each ? u(0.1) : undefined,
          gap: o.each ? "0.25em" : undefined,
        }}
      >
        {(o.each ? g.ms : g.ms.slice(0, 2)).map((m) => (
          <div
            key={m.id}
            // On a shared label each row is its own key's.
            onContextMenu={o.each && onKeyMenu ? (e) => menuAt(e, (x, y, k) => onKeyMenu(hotkeyOf(m)?.main ?? g.id, x, y, k)) : undefined}
            className="group flex min-w-0 items-center gap-[0.3em]"
          >
            <button
              type="button"
              onClick={() => onOpen(m.id)}
              onPointerDown={(e) => onGrab(e, m.id)}
              onMouseEnter={() => setHot(m.id)}
              onMouseLeave={() => setHot(null)}
              onFocus={() => setHot(m.id)}
              onBlur={() => setHot(null)}
              aria-label={`Edit ${m.name}`}
              className={`flex min-w-0 cursor-pointer items-center gap-[0.4em] border-none bg-transparent p-0 text-left font-heading leading-tight font-semibold ${
                m.enabled ? "text-ink" : "text-muted"
              }`}
              style={{ fontSize: u(0.36, 11) }}
            >
              <span className={`truncate ${hot === m.id ? "underline decoration-2 underline-offset-2" : ""}`}>{m.name}</span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(m.id)}
              aria-label={`Take ${m.name} off its key`}
              title="Take it off this key"
              className="flex size-6 flex-none cursor-pointer items-center justify-center rounded border-none bg-transparent p-0 font-ui leading-none text-muted opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
            >
              <PixelIcon rows={CROSS} />
            </button>
            {o.each && keyChip([m], keysOf(m), "ml-auto flex-none")}
          </div>
        ))}
        {/* The key it sits on, in the machine's voice: pink while it runs. A small board has
            no room for it at a readable 16px; the line, the cap and the list say the key. */}
        {!o.each && keyChip(g.ms, keysOf(g.ms[0]) || g.id, "mt-[0.3em] self-start")}
      </div>
    );
  };

  // Straight lines over the board, like G HUB: thin and see-through (no halo), so the caps
  // they cross stay readable. The bound cap (z-[2]) tucks the end mark under its edge.
  const lines = (
    <svg className={`pointer-events-none absolute inset-0 h-full w-full ${PHOTO ? "stay-light" : ""}`} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          {[
            ...shared.flatMap((s) => s.gs).map((g) => {
              const x = keysX + g.c.x;
              // Stop at the cap's top edge, so the end mark never sits on its legend.
              return { g, pts: `${x},${bandH - 0.3} ${x},${keysY + g.t.y}` };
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
            const stroke = isLive(g.ms) ? "stroke-hot" : on ? (PHOTO ? "stroke-surface" : "stroke-ink") : "stroke-off";
            const hotLine = g.ms.some((m) => m.id === hot);
            const thick = hotLine ? 0.05 : 0.025;
            const [x, y] = pts.split(" ").at(-1)?.split(",").map(Number) ?? [0, 0];
            return (
              <g key={g.id}>
                <polyline points={pts} fill="none" strokeWidth={thick} strokeOpacity={hotLine ? 0.9 : 0.4} className={stroke} />
                <rect x={x - 0.06} y={y - 0.06} width={0.12} height={0.12} className={`fill-surface ${stroke}`} strokeWidth={0.025} />
              </g>
            );
          })}
        </svg>
  );

  return (
    <>
    <div ref={ref} className="@container relative w-full" style={{ aspectRatio: `${W} / ${H}` }}>
      {PHOTO ? (
        <img
          src={PHOTO.src}
          alt=""
          draggable={false}
          className="stay-light pointer-events-none absolute max-w-none drop-shadow-[0_14px_22px_color-mix(in_srgb,var(--color-shade)_35%,transparent)] select-none"
          style={box(keysX - PHOTO.x0 / PHOTO.unit, keysY - PHOTO.y0 / PHOTO.unit, PHOTO.w / PHOTO.unit, PHOTO.h / PHOTO.unit)}
        />
      ) : (
        <>
          {/* Matte case with a recessed plate: a keyboard, not any one product. */}
          <div
            aria-hidden="true"
            className="absolute"
            style={{
              ...box(leftW, bandH, slabW, slabH),
              borderRadius: u(0.42),
              background: kb("case"),
              boxShadow: `${kb("case-edge")}, 0 1px 1px ${shade(8)}, 0 ${u(0.5)} ${u(0.8)} -${u(0.25)} ${shade(30)}, 0 ${u(1.2)} ${u(1.6)} -${u(0.8)} ${shade(25)}`,
            }}
          />
          <div
            aria-hidden="true"
            className="absolute"
            style={{
              ...box(leftW + pad.l - 0.12, bandH + pad.t - 0.12, slabW - pad.l - pad.r + 0.24, slabH - pad.t - pad.b + 0.24),
              borderRadius: u(0.2),
              background: kb("plate"),
              boxShadow: kb("plate-edge"),
            }}
          />
        </>
      )}
      {baseLight && lightLayer(baseLight)}

      {/* The photo has its own fixed colours: what sits on it keeps the light-theme ink. */}
      <div className={`${PHOTO ? "stay-light" : ""} contents`}>
      {keys.map((key, i) => {
        if (PHOTO && !key.id) return null; // the photo already shows it
        if (key.legend === WHEEL)
          return (
            <div
              key={i}
              aria-hidden="true"
              className="absolute rounded-full"
              style={{
                ...box(keysX + key.x, keysY + key.y, key.w, key.h),
                background: "linear-gradient(to bottom, rgba(255,255,255,0.18), transparent 45%, rgba(0,0,0,0.5)), repeating-linear-gradient(90deg, #3a3a44 0 2px, #0b0b0f 2px 5px)",
                boxShadow: "inset 0 0 0 1px var(--color-ink), 0 1px 2px rgba(0,0,0,0.65)",
              }}
            />
          );
        const ms = (key.id && byKey.get(key.id)) || [];
        const on = isOn(ms);
        const live = isLive(ms);
        const glow = live ? undefined : `0 0 ${u(PHOTO ? 0.15 : 0.35)} ${GLOW}`;
        // Its own light: G HUB's colour or a running macro's; without G HUB, hot when it has a macro.
        const own = (key.id && keyLight.get(key.id)) || (!backlight && on ? "var(--color-hot)" : null);
        const kind = ms.length === 0 ? "light" : on ? "dark" : "off";
        // On the drawn board, the keyboard's own lighting shows as light under the cap's edge.
        const under = key.id ? keyLight.get(key.id) : undefined;
        const capBox = { x: keysX + key.x + 0.06, y: keysY + key.y + 0.06, w: key.w - 0.12, h: key.h - 0.12 };
        const look = PHOTO
          ? own
            ? lightSrc
              ? { overflow: "hidden", boxShadow: backlight ? undefined : glow }
              : photoLight(glow)
            : {}
          : {
              background: kb(`skirt-${CAP[kind]}`),
              color: kb(live ? "legend-live" : `legend-${CAP[kind]}`),
              boxShadow: [
                drop,
                live && `0 0 0 2px var(--color-hot), 0 0 ${u(0.45)} ${u(0.04)} ${GLOW}`,
                under && `0 ${u(0.06)} ${u(0.18)} ${under}`,
              ]
                .filter(Boolean)
                .join(", "),
            };
        return (
          <div
            key={i}
            aria-hidden="true"
            data-key={droppable(key.id) ? key.id : undefined}
            data-state={ms.length ? (on ? "on" : "off") : undefined}
            onMouseEnter={ms[0] ? () => setHot(ms[0].id) : undefined}
            onMouseLeave={ms[0] ? () => setHot(null) : undefined}
            onClick={droppable(key.id) ? () => onPickKey(key.id as string) : undefined}
            onContextMenu={
              droppable(key.id) && onKeyMenu ? (e) => menuAt(e, (x, y, k) => onKeyMenu(key.id as string, x, y, k)) : undefined
            }
            onPointerDown={ms[0] ? (e) => onGrab(e, ms[0].id) : undefined}
            className={`absolute box-border leading-none ${PHOTO && live ? "live-dot" : ""} ${
              key.id && key.id === dropTarget
                ? "outline-3 outline-offset-2 outline-hot"
                : key.id && key.id === picked
                  ? `outline-3 outline-offset-2 ${PHOTO ? "outline-surface" : "outline-ink"}`
                  : key.id && hotKeys.has(key.id)
                  ? `outline-2 outline-offset-2 ${PHOTO ? "outline-surface" : "outline-ink"}`
                  : droppable(key.id)
                    ? `hover:outline-2 hover:outline-offset-2 ${PHOTO ? "hover:outline-surface" : "hover:outline-ink"}`
                    : ""
            } ${ms[0] ? "cursor-grab" : droppable(key.id) ? "cursor-pointer" : ""} ${ms.length ? "z-[2]" : ""}`}
            style={{
              ...box(capBox.x, capBox.y, capBox.w, capBox.h),
              ...look,
              borderRadius: PHOTO ? 5 : u(0.12, 4),
            }}
          >
            {!PHOTO && (
              <span
                className={`absolute flex items-center justify-center overflow-hidden font-pixel ${
                  // Every key speaks pixel, at whole-pixel sizes only, sized like the G910's print:
                  // word keys small; characters and icons 16px once a cap is ~28px wide; G-keys
                  // once "G1" fits (board ~800px, measured); the F-row and Esc together once "F10" does.
                  WORD_KEYS.has(key.legend)
                    ? "text-[8px]"
                    : key.legend.length === 1 || KEY_ICONS[key.legend]
                      ? "text-[8px] @min-[720px]:text-[16px]"
                      : isGkey(key.id)
                        ? "text-[8px] @min-[800px]:text-[16px]"
                        : "text-[8px] @min-[1000px]:text-[16px]"
                }`}
                style={{
                  // The dished top face sits inside the skirt, lower lip thicker than the sides.
                  inset: `${u(0.05)} ${u(0.07)} ${u(0.17)} ${u(0.07)}`,
                  borderRadius: u(0.09, 3),
                  background: kb(`face-${CAP[kind]}`),
                  boxShadow: `inset 0 1px 0 ${kb(`rim-${CAP[kind]}`)}, 0 0 0 0.5px ${shade(8)}`,
                  // Clear of lines running along the row gaps; narrow at the sides so three 8px pixel letters fit a 1u cap.
                  padding: `${u(0.07)} ${u(0.01)}`,
                }}
              >
                {KEY_ICONS[key.legend] ? (
                  <PixelIcon rows={KEY_ICONS[key.legend]} size="1em" />
                ) : key.legend.length > (key.w < 1.25 ? 3 : 4) ? (
                  // A long word (Einfg, AltGr) fits its cap at 8px only on a wide board; else a short form.
                  <>
                    <span className="@min-[1000px]:hidden">{SHORT[key.legend] ?? key.legend.slice(0, 3)}</span>
                    <span className="hidden @min-[1000px]:inline">{key.legend}</span>
                  </>
                ) : (
                  key.legend
                )}
              </span>
            )}
            {PHOTO && own && lightLayer(own, capBox)}
          </div>
        );
      })}

      {gkeys && BANK_KEYS.map((b) => (
        <button
          key={b.bank}
          type="button"
          onClick={() => setBank(b.bank)}
          aria-pressed={bank === b.bank}
          aria-label={`Show G-key macros of bank M${b.bank}`}
          title={`G-keys: bank M${b.bank}`}
          // The real keys are tiny: the hit area reaches a little past the cap. The shown
          // bank gets a thin outline; the M-keys aren't lit (the keyboard's own LEDs are).
          className={`absolute box-border flex cursor-pointer items-center justify-center rounded-[4px] border-none font-pixel text-[8px] leading-none before:absolute before:-inset-[4px] before:content-[''] ${
            liveBanks.has(b.bank) ? "live-dot" : ""
          } ${bank === b.bank ? (PHOTO ? "ring-2 ring-surface/80" : "ring-2 ring-ink") : PHOTO ? "hover:ring-2 hover:ring-surface/40" : "hover:ring-2 hover:ring-off"} ${PHOTO ? "bg-transparent" : ""}`}
          style={{
            ...box(keysX + b.x + 0.03, keysY + b.y + 0.03, b.w - 0.06, b.h - 0.06),
            ...(PHOTO
              ? {}
              : {
                  background: kb(bank === b.bank ? "skirt-bound" : "skirt-empty"),
                  color: kb(bank === b.bank ? "legend-bound" : "legend-empty"),
                  boxShadow: drop,
                }),
            padding: 0,
          }}
        >
          {!PHOTO && `M${b.bank}`}
        </button>
      ))}
      </div>

      {lines}

      {shared.map((s) =>
        s.gs.length > 1
          ? label({ id: s.gs[0].id, ms: s.gs.flatMap((g) => g.ms) }, keysX + s.x, bandH - 0.3, { w: s.w, each: true })
          : label(s.gs[0], keysX + s.x, bandH - 0.3),
      )}
      {left.map((g, i) => label(g, 0.1, leftYs[i]))}
    </div>
    {/* A smaller board hides keys, not macros: say which ones have no key to sit on here. */}
    {offBoard.length > 0 && (
      <p className="m-0 text-sm leading-snug text-muted">
        Not on this keyboard:{" "}
        {offBoard.map((m, i) => (
          <span key={m.id}>
            {i > 0 && ", "}
            <span className="font-semibold text-ink">{m.name}</span> (
            <span className="font-pixel text-[16px] leading-none">{keyLabel(m.trigger.kind === "hotkey" ? m.trigger.keys : "")}</span>)
          </span>
        ))}
        . Pick a bigger size in Settings to see them.
      </p>
    )}
    </>
  );
}
