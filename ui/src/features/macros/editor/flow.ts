// The editor's step row draws waits as the gaps between cards, not as cards of their own.
// Macros stay data (PLAN.md §4): a gap is a plain "wait" step; this only maps between the two.
import type { Step } from "../types";

/** cards: every step that isn't a wait. gaps[k]: ms to wait before card k; the last gap is after every card. */
export interface Flow {
  cards: Step[];
  gaps: number[];
}

/** Waits in a row add up into one gap. */
export function toFlow(steps: Step[]): Flow {
  const cards: Step[] = [];
  const gaps: number[] = [];
  let gap = 0;
  for (const s of steps) {
    if (s.kind === "wait") gap += s.ms;
    else {
      gaps.push(gap);
      cards.push(s);
      gap = 0;
    }
  }
  gaps.push(gap);
  return { cards, gaps };
}

const wait = (ms = 0): Step[] => (ms > 0 ? [{ kind: "wait", ms }] : []);

export const fromFlow = ({ cards, gaps }: Flow): Step[] => [
  ...cards.flatMap((c, k) => [...wait(gaps[k]), c]),
  ...wait(gaps[cards.length]),
];

export const setGap = (f: Flow, k: number, ms: number): Flow => ({ ...f, gaps: f.gaps.map((g, j) => (j === k ? ms : g)) });

export const setCard = (f: Flow, k: number, s: Step): Flow => ({ ...f, cards: f.cards.map((c, j) => (j === k ? s : c)) });

/** Cards move; the gaps stay where they are in the row. */
export function moveCard(f: Flow, from: number, to: number): Flow {
  const cards = [...f.cards];
  cards.splice(to, 0, ...cards.splice(from, 1));
  return { ...f, cards };
}

/** The waits on both sides of a removed card join, so the timing around it stays the same. */
export const removeCard = (f: Flow, k: number): Flow => ({
  cards: f.cards.filter((_, j) => j !== k),
  gaps: [...f.gaps.slice(0, k), (f.gaps[k] ?? 0) + (f.gaps[k + 1] ?? 0), ...f.gaps.slice(k + 2)],
});

/** A new card goes after the last one; the wait after every card stays at the end. */
export const addCard = (f: Flow, s: Step): Flow => ({
  cards: [...f.cards, s],
  gaps: [...f.gaps.slice(0, -1), 0, f.gaps.at(-1) ?? 0],
});
