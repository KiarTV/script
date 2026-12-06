import { expect, test } from "vitest";
import { addCard, fromFlow, insertCard, moveCard, removeCard, setGap, toFlow } from "./flow";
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

test("a go-to follows its card when cards move or one is removed", () => {
  const jump: Step = { kind: "read_text", area: null, look_for: "ok", match: "contains", keep_looking: false, if_missing: "go_to", go_to: 2, if_found: "go_to", found_go_to: 0 };
  const f = toFlow([a, jump, b]);
  // b moves to the front: it was card 2, now 0; a was 0, now 1.
  expect(moveCard(f, 2, 0).cards[2]).toMatchObject({ go_to: 0, found_go_to: 1 });
  // a goes: b slides to 1; the jump to a lands on what's there now.
  expect(removeCard(f, 0).cards[0]).toMatchObject({ go_to: 1, found_go_to: 0 });
});

test("a duplicate goes right after its card, keeps the wait after it, and jumps still land on the same cards", () => {
  const jump: Step = { kind: "find_image", template: "x.png", similarity: 0.8, area: null, keep_looking: false, if_missing: "go_to", go_to: 2, if_found: "go_to", found_go_to: 0 };
  const f = toFlow([a, jump, w(100), b]);
  const g = insertCard(f, 2, f.cards[1]);
  expect(fromFlow(g).map((s) => s.kind)).toEqual(["click", "find_image", "find_image", "wait", "do"]);
  // b moved from 2 to 3: both copies follow it; a stays 0.
  expect(g.cards[1]).toMatchObject({ go_to: 3, found_go_to: 0 });
  expect(g.cards[2]).toMatchObject({ go_to: 3, found_go_to: 0 });
});

test("a Repeat keeps pointing at its card when cards move", () => {
  const rep: Step = { kind: "repeat", go_to: 1, times: 3 };
  expect(moveCard(toFlow([a, b, rep]), 1, 0).cards[2]).toEqual({ ...rep, go_to: 0 });
});
