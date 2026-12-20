import { expect, test } from "vitest";
import { exitsOf, leadFor, leadOf, leadWords, setLead, targetOf } from "./exits";
import type { Step } from "../types";

const find: Step = { kind: "find_image", template: "a.png", similarity: 0.85, area: null, keep_looking: false, if_missing: "restart", if_found: "continue" };

test("a look-once card has two exits; waiting forever only 'there'; a Repeat goes back", () => {
  expect(exitsOf(find)).toEqual(["found", "missing"]);
  expect(exitsOf({ ...find, keep_looking: true })).toEqual(["found"]);
  expect(exitsOf({ ...find, keep_looking: true, give_up_ms: 3000 })).toEqual(["found", "missing"]);
  expect(exitsOf({ kind: "repeat", go_to: 0, times: 2 })).toEqual(["repeat"]);
  expect(exitsOf({ kind: "wait", ms: 5 })).toEqual([]);
  // A pixel watch always waits: it can only miss with a time limit.
  const px: Step = { kind: "watch_pixels", spots: [], change: false, any: false, tolerance: 16, if_missing: "restart", if_found: "continue" };
  expect(exitsOf(px)).toEqual(["found"]);
  expect(exitsOf({ ...px, give_up_ms: 500 })).toEqual(["found", "missing"]);
});

test("dropping an exit on a card connects it like n8n", () => {
  const at = { card: 2, which: "missing" } as const;
  expect(leadFor(at, 3)).toEqual({ then: "continue" }); // the next card
  expect(leadFor(at, "hotkey")).toEqual({ then: "restart" });
  expect(leadFor(at, 2)).toBeNull(); // itself
  expect(leadFor(at, 0)).toEqual({ then: "go_to", to: 0 });
  expect(leadFor({ card: 2, which: "repeat" }, 4)).toBeNull(); // a Repeat only goes back
  const s = setLead(find, "missing", { then: "go_to", to: 0 });
  expect(leadOf(s, "missing")).toEqual({ then: "go_to", to: 0 });
  expect(targetOf(s, "missing", 3)).toBe(0);
});

test("the port says where it leads; a removed target starts over", () => {
  expect(leadWords({ then: "go_to", to: 2 }, 5)).toBe("→ step 4");
  expect(leadWords({ then: "go_to", to: 7 }, 5)).toBe("start over");
  expect(leadWords({ then: "continue" }, 5)).toBe("carry on");
});
