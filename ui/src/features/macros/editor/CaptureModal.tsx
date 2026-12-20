// "Capture from screen": freeze one frame of the macro's window, then drag a box on it.
// Mode "picture" saves the box as a template; mode "area" returns it as window fractions;
// mode "timing" takes a box along a skill-check bar, then a click on the marker and one on
// the zone, and returns their colours and a strip through each (ADR 0040); mode "pixels"
// takes clicks on single pixels and returns each spot and its colour (ADR 0046).
// Zoom (Ctrl+wheel, + / −), pan (middle drag), and a box you move and resize by its
// handles or with the arrow keys (ADR 0031). The box is kept in frame pixels.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { api, type Frozen, type PxBox } from "../api";
import type { Macro, PixelsStep, Rect, TimingStep } from "../types";
import { ErrorNote, outlineBtn, primaryBtn } from "../parts";

type Pt = { x: number; y: number };
type Size = { w: number; h: number };
/** Which part of the box a drag holds: an edge or corner (n, se…), or the whole box. */
export type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** The box between two frame points (any order), in whole pixels. Exported for tests. */
export function boxBetween(a: Pt, b: Pt): PxBox {
  const x = Math.round(Math.min(a.x, b.x));
  const y = Math.round(Math.min(a.y, b.y));
  return { x, y, w: Math.round(Math.max(a.x, b.x)) - x, h: Math.round(Math.max(a.y, b.y)) - y };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Moves the box, or the held edges, by (dx, dy) frame pixels; stays inside the frame, at least 1 px. */
export function resizeBox(b: PxBox, h: Handle, dx: number, dy: number, f: Size): PxBox {
  dx = Math.round(dx);
  dy = Math.round(dy);
  if (h === "move") return { ...b, x: clamp(b.x + dx, 0, f.w - b.w), y: clamp(b.y + dy, 0, f.h - b.h) };
  let x0 = b.x;
  let y0 = b.y;
  let x1 = b.x + b.w;
  let y1 = b.y + b.h;
  if (h.includes("w")) x0 = clamp(x0 + dx, 0, x1 - 1);
  if (h.includes("e")) x1 = clamp(x1 + dx, x0 + 1, f.w);
  if (h.includes("n")) y0 = clamp(y0 + dy, 0, y1 - 1);
  if (h.includes("s")) y1 = clamp(y1 + dy, y0 + 1, f.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Frame pixels → fractions of the window, rounded to 0.001. */
export function toFractions(box: PxBox, frame: Size): Rect {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { x: r(box.x / frame.w), y: r(box.y / frame.h), w: r(box.w / frame.w), h: r(box.h / frame.h) };
}

type Props =
  | { mode: "picture"; macroId: string; hasWindow: boolean; onSaved: (name: string, m: Macro) => void; onClose: () => void }
  | { mode: "area"; macroId: string; hasWindow: boolean; onArea: (r: Rect) => void; onClose: () => void }
  | { mode: "timing"; macroId: string; hasWindow: boolean; onTiming: (t: Timing) => void; onClose: () => void }
  | { mode: "pixels"; macroId: string; hasWindow: boolean; onPixels: (spots: PixelsStep["spots"]) => void; onClose: () => void };

export type Timing = Pick<TimingStep, "marker" | "zone"> & { marker_area: Rect; zone_area: Rect };

/** `#rrggbb` of one frame pixel, read through a canvas; null if it can't be read. */
function colourAt(img: HTMLImageElement, p: Pt): string | null {
  const c = document.createElement("canvas");
  c.width = 1;
  c.height = 1;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, Math.floor(p.x), Math.floor(p.y), 1, 1, 0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** A strip 3 px high through frame row `y`, as wide as the box. */
export function stripAt(box: PxBox, y: number, frame: Size): Rect {
  const top = clamp(Math.floor(y) - 1, 0, frame.h - 3);
  return toFractions({ x: box.x, y: top, w: box.w, h: 3 }, frame);
}

const DELAY_S = 3;
const ZOOM_MAX = 16;

const HANDLES: { h: Handle; at: string; cursor: string }[] = [
  { h: "nw", at: "left-0 top-0", cursor: "cursor-nwse-resize" },
  { h: "n", at: "left-1/2 top-0", cursor: "cursor-ns-resize" },
  { h: "ne", at: "left-full top-0", cursor: "cursor-nesw-resize" },
  { h: "e", at: "left-full top-1/2", cursor: "cursor-ew-resize" },
  { h: "se", at: "left-full top-full", cursor: "cursor-nwse-resize" },
  { h: "s", at: "left-1/2 top-full", cursor: "cursor-ns-resize" },
  { h: "sw", at: "left-0 top-full", cursor: "cursor-nesw-resize" },
  { h: "w", at: "left-0 top-1/2", cursor: "cursor-ew-resize" },
];

export function CaptureModal(props: Props) {
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const [countdown, setCountdown] = useState(props.hasWindow ? 0 : DELAY_S);
  const [error, setError] = useState<string | null>(null);
  const [box, setBox] = useState<PxBox | null>(null);
  /** 1 = the whole frame fits; 2 = twice that… */
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState<Size | null>(null);
  const [name, setName] = useState("picture.png");
  const [round, setRound] = useState(false);
  /** Timing mode: the box is set, now the marker and then the zone get a click each. */
  const [picks, setPicks] = useState<{ x: number; y: number; hex: string }[] | null>(props.mode === "pixels" ? [] : null);
  const scroller = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const zoomNow = useRef(1);
  const { onClose } = props;

  useEffect(() => {
    let live = true;
    const timer = window.setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    api
      .captureWindow(props.macroId, props.hasWindow ? 0 : DELAY_S * 1000)
      .then((f) => live && setFrozen(f))
      .catch((e: unknown) => live && setError(String(e)))
      .finally(() => window.clearInterval(timer));
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [props.macroId, props.hasWindow]);

  const frame: Size | null = frozen ? { w: frozen.width, h: frozen.height } : null;

  /** Zoom to `z`, keeping the point under (cx, cy) on screen where it is. */
  const zoomTo = (z: number, cx?: number, cy?: number) => {
    const el = scroller.current;
    const next = clamp(z, 1, ZOOM_MAX);
    const old = zoomNow.current;
    zoomNow.current = next;
    setZoom(next);
    if (!el || next === old) return;
    const r = el.getBoundingClientRect();
    const ox = (cx ?? r.left + r.width / 2) - r.left;
    const oy = (cy ?? r.top + r.height / 2) - r.top;
    const px = el.scrollLeft + ox;
    const py = el.scrollTop + oy;
    requestAnimationFrame(() => {
      el.scrollLeft = (px * next) / old - ox;
      el.scrollTop = (py * next) / old - oy;
    });
  };

  // The frame fits the space at zoom 1; Ctrl+wheel zooms (a native listener: React's is passive,
  // and without preventDefault WebView2 would zoom the whole app).
  useEffect(() => {
    const el = scroller.current;
    if (!el || !frozen) return;
    const measure = () => {
      const s = Math.min(el.clientWidth / frozen.width, el.clientHeight / frozen.height);
      setFit({ w: Math.floor(frozen.width * s), h: Math.floor(frozen.height * s) });
    };
    const first = requestAnimationFrame(measure);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el);
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomTo(zoomNow.current * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      cancelAnimationFrame(first);
      ro?.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, [frozen]);

  // Keys: Escape closes; arrows move the box (Shift: 10 px); Alt+arrows resize it; + − 0 zoom.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "+" || e.key === "=") return zoomTo(zoomNow.current * 1.5);
      if (e.key === "-") return zoomTo(zoomNow.current / 1.5);
      if (e.key === "0") return zoomTo(1);
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d || !frame) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      setBox((b) => b && resizeBox(b, e.altKey ? "se" : "move", d[0] * step, d[1] * step, frame));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose, frame?.w, frame?.h]);

  /** A pointer position as a frame pixel, clamped to the frame. */
  const framePt = (cx: number, cy: number): Pt => {
    const r = img.current?.getBoundingClientRect();
    if (!r || !frame || r.width === 0) return { x: 0, y: 0 };
    return { x: clamp(((cx - r.left) / r.width) * frame.w, 0, frame.w), y: clamp(((cy - r.top) / r.height) * frame.h, 0, frame.h) };
  };

  const press = (e: ReactPointerEvent) => {
    const el = scroller.current;
    if (!frame || !el) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    const p0 = framePt(e.clientX, e.clientY);
    const held = (e.target as HTMLElement).closest<HTMLElement>("[data-handle]")?.dataset.handle as Handle | undefined;
    const box0 = box;
    const pan = e.button === 1;
    if (!pan && e.button !== 0) return;
    if (picks && !pan) return pick(p0);
    const move = (ev: PointerEvent) => {
      if (pan) {
        el.scrollLeft = start.left - (ev.clientX - start.x);
        el.scrollTop = start.top - (ev.clientY - start.y);
        return;
      }
      const p = framePt(ev.clientX, ev.clientY);
      setBox(held && box0 ? resizeBox(box0, held, p.x - p0.x, p.y - p0.y, frame) : boxBetween(p0, p));
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  const usable = box && box.w >= 4 && box.h >= 4 ? box : null;

  const pick = (p: Pt) => {
    if (!picks || !frame || !img.current) return;
    const hex = colourAt(img.current, p);
    if (!hex) return setError("Couldn't read the colour there. Try again.");
    // The pixel's centre, so the engine reads that very pixel.
    if (props.mode === "pixels") return setPicks([...picks, { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5, hex }]);
    if (!usable || props.mode !== "timing") return;
    const next = [...picks, { ...p, hex }];
    const [marker, zone] = next;
    if (!marker || !zone) return setPicks(next);
    props.onTiming({
      marker: marker.hex,
      marker_area: stripAt(usable, marker.y, frame),
      zone: zone.hex,
      zone_area: stripAt(usable, zone.y, frame),
    });
    props.onClose();
  };

  const confirm = async () => {
    if (!usable || !frame) return;
    if (props.mode === "timing") return setPicks([]);
    if (props.mode === "area") {
      props.onArea(toFractions(usable, frame));
      props.onClose();
      return;
    }
    if (props.mode !== "picture") return;
    try {
      const m = await api.saveTemplate(props.macroId, name, usable, round);
      const saved = m.assets.find((a) => a === (name.endsWith(".png") ? name : `${name}.png`)) ?? name;
      props.onSaved(saved, m);
      props.onClose();
    } catch (e) {
      setError(String(e));
    }
  };

  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  // The cut-out, scaled up so a small icon can be checked pixel by pixel.
  const k = usable ? Math.min(160 / usable.w, 64 / usable.h, 8) : 1;
  const smallBtn = "min-h-9 min-w-9 cursor-pointer rounded-[6px] border-[1.5px] border-border bg-surface px-2 font-ui text-sm font-semibold text-ink hover:border-ink";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        { picture: "Capture a picture", timing: "Set up a timing click", area: "Mark an area", pixels: "Pick pixels to watch" }[props.mode]
      }
      className="fixed inset-0 z-50 flex flex-col gap-3 bg-shade/80 p-6"
    >
      <div className="flex flex-wrap items-center gap-3 rounded-[6px] bg-surface px-4 py-3">
        <div className="flex min-w-[220px] flex-1 flex-col gap-0.5">
          <p className="m-0 text-sm font-semibold text-ink">
            {!frozen && !error
              ? countdown > 0
                ? `Switch to your game now. Capturing in ${countdown} s…`
                : "Capturing…"
              : props.mode === "picture"
                ? "Drag a box around the picture to look for."
                : props.mode === "area"
                  ? "Drag a box around the area to watch."
                  : props.mode === "pixels"
                    ? "Click each pixel to watch, on a frame where it looks as it should when the macro fires."
                    : !picks
                    ? "Drag a box along the whole bar, from one end to the other."
                    : picks.length === 0
                      ? "Now click the moving marker on a solid part whose colour is unlike the zone's (on a needle, its knob)."
                      : "Last, click the middle of the zone it has to stop in."}
          </p>
          {frozen && picks && (
            <p className="m-0 text-xs text-muted">
              {props.mode === "pixels" ? "Zoom in to hit the exact pixel" : "Pick a frame where the marker isn't over the zone"} · Ctrl+wheel
              zooms, middle drag pans
            </p>
          )}
          {frozen && !picks && (
            <p className="m-0 text-xs text-muted">
              Drag its edges to resize · arrows move it, Alt+arrows resize · Ctrl+wheel zooms, middle drag pans
            </p>
          )}
        </div>
        {frozen && (
          <div role="group" aria-label="Zoom" className="flex items-center gap-1.5">
            <button type="button" aria-label="Zoom out" onClick={() => zoomTo(zoom / 1.5)} className={smallBtn}>
              −
            </button>
            <span className="min-w-12 text-center font-mono text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <button type="button" aria-label="Zoom in" onClick={() => zoomTo(zoom * 1.5)} className={smallBtn}>
              +
            </button>
            <button type="button" onClick={() => zoomTo(1)} className={smallBtn}>
              Fit
            </button>
          </div>
        )}
        {usable && frozen && (
          <div className="flex items-center gap-2.5">
            {props.mode === "picture" && (
              <span
                aria-hidden="true"
                className={`block flex-none border border-border ${round ? "rounded-full" : ""}`}
                style={{
                  width: usable.w * k,
                  height: usable.h * k,
                  backgroundImage: `url(${frozen.data_url})`,
                  backgroundSize: `${frozen.width * k}px ${frozen.height * k}px`,
                  backgroundPosition: `${-usable.x * k}px ${-usable.y * k}px`,
                  imageRendering: "pixelated",
                }}
              />
            )}
            <span className="font-mono text-xs text-muted tabular-nums">
              {usable.w} × {usable.h} px
            </span>
          </div>
        )}
        {props.mode === "picture" && frozen && (
          <>
            <input
              aria-label="Picture name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-11 rounded-[6px] border-2 border-off px-3 font-mono text-sm"
            />
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={round} onChange={(e) => setRound(e.target.checked)} className="size-4" />
              Round icon
            </label>
          </>
        )}
        {picks?.map((p, i) => (
          <span key={i} className="flex items-center gap-1.5 font-mono text-xs text-muted">
            <span aria-hidden="true" className="size-4 border border-ink" style={{ background: p.hex }} />
            {props.mode === "pixels" ? i + 1 : i === 0 ? "marker" : "zone"} {p.hex}
          </span>
        ))}
        {props.mode === "pixels" && picks && (
          <>
            <button type="button" disabled={picks.length === 0} onClick={() => setPicks(picks.slice(0, -1))} className={outlineBtn}>
              Undo
            </button>
            <button
              type="button"
              disabled={!frame || picks.length === 0}
              onClick={() => {
                if (!frame) return;
                const r = (v: number) => Math.round(v * 1e6) / 1e6;
                props.onPixels(picks.map((p) => ({ x: r(p.x / frame.w), y: r(p.y / frame.h), color: p.hex })));
                props.onClose();
              }}
              className={primaryBtn}
            >
              {picks.length === 1 ? "Watch this pixel" : `Watch ${picks.length} pixels`}
            </button>
          </>
        )}
        {!picks && (
          <button type="button" disabled={!usable} onClick={() => void confirm()} className={primaryBtn}>
            {props.mode === "picture" ? "Save picture" : props.mode === "timing" ? "Next" : "Use this area"}
          </button>
        )}
        <button type="button" onClick={props.onClose} className={outlineBtn}>
          Cancel
        </button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {frozen && (
        <div ref={scroller} className="flex min-h-0 flex-1 overflow-auto">
          <div
            className="relative m-auto flex-none cursor-crosshair touch-none select-none"
            style={fit ? { width: fit.w * zoom, height: fit.h * zoom } : undefined}
            onPointerDown={press}
          >
            <img
              ref={img}
              src={frozen.data_url}
              alt="Frozen screenshot of the window"
              draggable={false}
              className="block size-full max-w-none"
              // Past 200% show real pixels, not a blur: that's what the picture is matched on.
              style={{ imageRendering: zoom >= 2 ? "pixelated" : "auto" }}
            />
            {box && frame && (
              <div
                data-handle="move"
                className={`absolute cursor-move border-2 border-dashed border-highlight ${round ? "rounded-full" : ""}`}
                style={{ left: pct(box.x, frame.w), top: pct(box.y, frame.h), width: pct(box.w, frame.w), height: pct(box.h, frame.h) }}
              >
                {HANDLES.map(({ h, at, cursor }) => (
                  <span
                    key={h}
                    data-handle={h}
                    aria-hidden="true"
                    className={`absolute ${at} ${cursor} size-3 -translate-1/2 border-[1.5px] border-ink bg-highlight`}
                  />
                ))}
              </div>
            )}
            {frame &&
              picks?.map((p, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  className="pointer-events-none absolute size-2.5 -translate-1/2 rounded-full border-2 border-ink bg-highlight"
                  style={{ left: pct(p.x, frame.w), top: pct(p.y, frame.h) }}
                />
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
