import { expect, test } from "vitest";
import { ago, span } from "./time";

test("span reads like speech", () => {
  expect(span(400)).toBe("under a second");
  expect(span(45_000)).toBe("45 s");
  expect(span(80_000)).toBe("1 min 20 s");
  expect(span(120_000)).toBe("2 min");
  expect(span(7_500_000)).toBe("2 h 5 min");
});

test("ago is coarse", () => {
  expect(ago(3_000)).toBe("just now");
  expect(ago(40_000)).toBe("40 s ago");
  expect(ago(200_000)).toBe("3 min ago");
  expect(ago(7_300_000)).toBe("2 h ago");
});
