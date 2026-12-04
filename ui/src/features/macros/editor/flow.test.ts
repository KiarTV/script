import { expect, test } from "vitest";
import { addCard, fromFlow, moveCard, removeCard, setGap, toFlow } from "./flow";
import type { Step } from "../types";

const a: Step = { kind: "click", at: "mouse", x: 0.5, y: 0.5, button: "left", hold_ms: 0, times: 1, gap_ms: 0 };
const b: Step = { kind: "do", action: "press_key", key: "E", times: 1, gap_ms: 0 };
const w = (ms: number): Step => ({ kind: "wait", ms });

test("waits become the gaps around the cards, and back", () => {
  const steps = [w(100), a, w(200), w(50), b, w(300)];
  const f = toFlow(steps);
  expect(f).toEqual({ cards: [a, b], gaps: [100, 250, 300] });
  expect(fromFlow(f)).toEqual([w(100), a, w(250), b, w(300)]);
  expect(toFlow([])).toEqual({ cards: [], gaps: [0] });
});

test("a gap set to 0 drops its wait; a gap typed in adds one", () => {
  const f = toFlow([a, w(200), b]);
  expect(fromFlow(setGap(f, 1, 0))).toEqual([a, b]);
  expect(fromFlow(setGap(f, 2, 400))).toEqual([a, w(200), b, w(400)]);
});

test("cards move past the gaps, removing one joins its gaps, adding keeps the end wait last", () => {
  const f = toFlow([w(10), a, w(20), b, w(30)]);
  expect(fromFlow(moveCard(f, 0, 1))).toEqual([w(10), b, w(20), a, w(30)]);
  expect(fromFlow(removeCard(f, 0))).toEqual([w(30), b, w(30)]);
  expect(fromFlow(addCard(f, a))).toEqual([w(10), a, w(20), b, a, w(30)]);
});
