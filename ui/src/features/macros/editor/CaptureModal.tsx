// "Capture from screen": freeze one frame of the macro's window, then drag a box on it.
// Mode "picture" saves the box as a template; mode "area" returns it as window fractions.
import { useEffect, useState } from "react";
import { api, type Frozen, type PxBox } from "../api";
import type { Macro, Rect } from "../types";

/** Display-pixel drag → frame pixels, clamped to the frame. Exported for tests. */
export function toFramePx(
  a: { x: number; y: number },
  b: { x: number; y: number },
  shown: { w: number; h: number },
  frame: { w: number; h: number },
): PxBox {
  const sx = frame.w / shown.w;
  const sy = frame.h / shown.h;
  const clampX = (v: number) => Math.min(Math.max(v, 0), shown.w);
  const clampY = (v: number) => Math.min(Math.max(v, 0), shown.h);
  const x0 = Math.min(clampX(a.x), clampX(b.x));
  const y0 = Math.min(clampY(a.y), clampY(b.y));
  const x1 = Math.max(clampX(a.x), clampX(b.x));
  const y1 = Math.max(clampY(a.y), clampY(b.y));
  return { x: Math.round(x0 * sx), y: Math.round(y0 * sy), w: Math.round((x1 - x0) * sx), h: Math.round((y1 - y0) * sy) };
}

/** Frame pixels → fractions of the window, rounded to 0.001. */
export function toFractions(box: PxBox, frame: { w: number; h: number }): Rect {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { x: r(box.x / frame.w), y: r(box.y / frame.h), w: r(box.w / frame.w), h: r(box.h / frame.h) };
}

type Props =
  | { mode: "picture"; macroId: string; hasWindow: boolean; onSaved: (name: string, m: Macro) => void; onClose: () => void }
  | { mode: "area"; macroId: string; hasWindow: boolean; onArea: (r: Rect) => void; onClose: () => void };

const DELAY_S = 3;

export function CaptureModal(props: Props) {
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const [countdown, setCountdown] = useState(props.hasWindow ? 0 : DELAY_S);
  const [error, setError] = useState<string | null>(null);
  type Pt = { x: number; y: number };
  const [drag, setDrag] = useState<{ a: Pt; b: Pt; shown: { w: number; h: number } } | null>(null);
  const [name, setName] = useState("picture.png");
  const [round, setRound] = useState(false);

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

  const point = (e: React.PointerEvent<HTMLImageElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const shownSize = (e: React.PointerEvent<HTMLImageElement>) => ({ w: e.currentTarget.clientWidth, h: e.currentTarget.clientHeight });

  const box = (): PxBox | null => {
    if (!drag || !frozen) return null;
    const b = toFramePx(drag.a, drag.b, drag.shown, { w: frozen.width, h: frozen.height });
    return b.w >= 4 && b.h >= 4 ? b : null;
  };

  const confirm = async () => {
    const b = box();
    if (!b || !frozen) return;
    if (props.mode === "area") {
      props.onArea(toFractions(b, { w: frozen.width, h: frozen.height }));
      props.onClose();
      return;
    }
    try {
      const m = await api.saveTemplate(props.macroId, name, b, round);
      const saved = m.assets.find((a) => a === (name.endsWith(".png") ? name : `${name}.png`)) ?? name;
      props.onSaved(saved, m);
      props.onClose();
    } catch (e) {
      setError(String(e));
    }
  };

  const sel = drag
    ? {
        x: Math.min(drag.a.x, drag.b.x),
        y: Math.min(drag.a.y, drag.b.y),
        w: Math.abs(drag.b.x - drag.a.x),
        h: Math.abs(drag.b.y - drag.a.y),
      }
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={props.mode === "picture" ? "Capture a picture" : "Mark an area"}
      className="fixed inset-0 z-50 flex flex-col gap-3 bg-ink/80 p-6"
    >
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface px-4 py-3">
        <p className="m-0 flex-1 text-sm font-bold text-ink">
          {!frozen && !error
            ? countdown > 0
              ? `Switch to your game now. Capturing in ${countdown} s…`
              : "Capturing…"
            : props.mode === "picture"
              ? "Drag a box around the picture to look for."
              : "Drag a box around the area to watch."}
        </p>
        {props.mode === "picture" && frozen && (
          <>
            <input
              aria-label="Picture name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-10 rounded-[10px] border-2 border-off px-3 font-mono text-sm"
            />
            <label className="flex min-h-10 items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={round} onChange={(e) => setRound(e.target.checked)} className="size-4" />
              Round icon
            </label>
          </>
        )}
        <button
          type="button"
          disabled={!box()}
          onClick={() => void confirm()}
          className="min-h-10 cursor-pointer rounded-[10px] border-2 border-lens bg-lens px-4 font-ui text-sm font-bold text-surface disabled:cursor-default disabled:opacity-50"
        >
          {props.mode === "picture" ? "Save picture" : "Use this area"}
        </button>
        <button
          type="button"
          onClick={props.onClose}
          className="min-h-10 cursor-pointer rounded-[10px] border-2 border-ink bg-surface px-4 font-ui text-sm font-bold text-ink"
        >
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="m-0 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold text-lens-ink">
          {error}
        </p>
      )}
      {frozen && (
        <div className="relative min-h-0 flex-1 self-center">
          <img
            src={frozen.data_url}
            alt="Frozen screenshot of the window"
            draggable={false}
            className="block max-h-full max-w-full cursor-crosshair select-none"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const p = point(e);
              setDrag({ a: p, b: p, shown: shownSize(e) });
            }}
            onPointerMove={(e) => drag && e.buttons === 1 && setDrag({ ...drag, b: point(e) })}
          />
          {sel && (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute border-2 border-dashed border-highlight ${round ? "rounded-full" : ""}`}
              style={{ left: sel.x, top: sel.y, width: sel.w, height: sel.h }}
            />
          )}
        </div>
      )}
    </div>
  );
}
