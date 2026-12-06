// The lines from a card's exits to the cards they go to, and the strip that sets an exit,
// after n8n's node outputs (ADR 0030). The row lays the cards out; this only draws over it.
import { useEffect, useState, type RefObject } from "react";
import type { Step } from "../types";
import { Seg } from "../parts";
import { exitsOf, leadOf, targetOf, type Exit, type Lead, type Which } from "./exits";

export const EXIT_WORD: Record<Which, string> = {
  found: "there",
  missing: "not there",
  repeat: "back",
};
export const exitId = (e: Exit) => `${e.card}-${e.which}`;

export type Link = Exit & { to: number };

/** Every exit that goes to a card; "carry on", "start over" and "stop" need no line. */
export function links(cards: Step[]): Link[] {
  return cards.flatMap((s, card) =>
    exitsOf(s).flatMap((which) => {
      const to = targetOf(s, which, cards.length);
      return to === null ? [] : [{ card, which, to }];
    }),
  );
}

/** The wire being pulled out of an exit, in the row's coordinates; `over` is the card box under the pointer. */
export type Pull = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  over: string | null;
};

/** Room under each row for this many lines (they run in lanes below the cards). */
export const laneRoom = (n: number) => (n > 0 ? 14 + n * 7 : 0);

export function Wires({
  row,
  list,
  pull,
  mine,
}: {
  row: RefObject<HTMLElement | null>;
  list: Link[];
  pull: Pull | null;
  mine: number | null;
}) {
  // Kept as a string so drawing the same lines again doesn't render again.
  const [drawn, setDrawn] = useState("[]");
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const draw = () => {
      const c = el.getBoundingClientRect();
      const paths = list.flatMap((l, k) => {
        const p = el.querySelector(`[data-exit="${exitId(l)}"]`)?.getBoundingClientRect();
        const t = el.querySelector(`[data-card-box="${l.to}"]`)?.getBoundingClientRect();
        if (!p || !t) return [];
        const x1 = Math.round(p.left + p.width / 2 - c.left);
        const y1 = Math.round(p.bottom - c.top);
        const x2 = Math.round(t.left + t.width / 2 - c.left) + ((k % 3) - 1) * 8;
        const y2 = Math.round(t.bottom - c.top) + 2;
        // shortcut: a line to a card on another wrapped row runs up through the row between; fine for a few rows.
        const lane = Math.max(y1, y2) + 8 + k * 7;
        return [
          {
            d: `M${x1} ${y1}V${lane}H${x2}V${y2}M${x2 - 4} ${y2 + 6}L${x2} ${y2}L${x2 + 4} ${y2 + 6}`,
            mine: l.card === mine,
          },
        ];
      });
      setDrawn(JSON.stringify(paths));
    };
    const id = requestAnimationFrame(draw);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(draw);
    ro?.observe(el);
    return () => {
      cancelAnimationFrame(id);
      ro?.disconnect();
    };
  }, [row, list, mine]);
  const paths = JSON.parse(drawn) as { d: string; mine: boolean }[];
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5] size-full overflow-visible">
      {paths.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill="none"
          strokeWidth={p.mine ? 2 : 1.5}
          style={{ stroke: p.mine ? "var(--color-ink)" : "var(--color-muted)" }}
        />
      ))}
      {pull && (
        <line
          x1={pull.x1}
          y1={pull.y1}
          x2={pull.x2}
          y2={pull.y2}
          strokeWidth={2}
          strokeDasharray="5 4"
          style={{ stroke: "var(--color-hot)" }}
        />
      )}
    </svg>
  );
}

const THEN: { value: string; label: string }[] = [
  { value: "continue", label: "Carry on" },
  { value: "restart", label: "Start over" },
  { value: "stop", label: "Stop" },
];

/** Opened from a port: what the exit does, or which card it goes to. */
export function ExitStrip(props: {
  exit: Exit;
  step: Step;
  names: string[];
  onLead: (l: Lead) => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const { exit } = props;
  const lead = leadOf(props.step, exit.which);
  const back = exit.which === "repeat";
  const targets = props.names
    .map((label, j) => ({ value: String(j), label }))
    .filter((_, j) => j !== exit.card && (!back || j < exit.card));
  const link =
    "min-h-9 cursor-pointer border-none bg-transparent p-0 font-ui text-[13px] font-semibold text-muted underline underline-offset-4 hover:text-ink";
  return (
    <div
      role="group"
      aria-label={`Step ${exit.card + 2}, ${back ? "goes back to" : `if it's ${EXIT_WORD[exit.which]}`}`}
      onKeyDown={(e) => e.key === "Escape" && props.onClose()}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[6px] border-[1.5px] border-ink px-3.5 py-2.5"
    >
      <span className="text-sm font-semibold">
        {back ? `Step ${exit.card + 2} goes back to` : `Step ${exit.card + 2}, if it's ${EXIT_WORD[exit.which]}:`}
      </span>
      {!back && <Seg label="Then" value={lead.then} options={THEN} onPick={(then) => props.onLead({ then: then as Lead["then"] })} />}
      {targets.length > 0 && (
        <>
          {!back && <span className="text-[13px] text-muted">or go to</span>}
          <Seg
            label="Go to"
            value={lead.then === "go_to" ? String(lead.to) : ""}
            options={targets}
            onPick={(v) => props.onLead({ then: "go_to", to: Number(v) })}
          />
        </>
      )}
      <span className="ml-auto flex gap-4">
        {!back && (
          <button type="button" onClick={props.onNew} className={link}>
            New step
          </button>
        )}
        <button type="button" onClick={props.onClose} className={link}>
          Done
        </button>
      </span>
    </div>
  );
}
