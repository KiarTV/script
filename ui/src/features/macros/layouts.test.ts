import { expect, test } from "vitest";
import { LANGS, SIZES, drawnBoard } from "./layouts";

const all = LANGS.flatMap((l) => SIZES.map((s) => ({ lang: l.value, size: s.value })));

test.each(all)("$lang $size: no keys overlap, all inside the board", ({ lang, size }) => {
  const { keys, w, h } = drawnBoard(lang, size);
  for (const a of keys) {
    expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= w + 1e-9 && a.y + a.h <= h + 1e-9).toBe(true);
    for (const b of keys) {
      if (a === b) continue;
      const overlap = a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;
      expect(overlap, `${a.legend} overlaps ${b.legend}`).toBe(false);
    }
  }
});

const ids = (lang: "de" | "us" | "uk", size: "100" | "80" | "75" | "65" | "60") =>
  new Set(drawnBoard(lang, size).keys.map((k) => k.id));

test("sizes keep the clusters they really have", () => {
  expect(ids("us", "100").has("Num5")).toBe(true);
  expect(ids("us", "80").has("Num5")).toBe(false);
  expect(ids("us", "75").has("F6")).toBe(true);
  expect(ids("us", "65").has("F6")).toBe(false);
  expect(ids("us", "65").has("Up")).toBe(true);
  expect(ids("us", "60").has("Up")).toBe(false);
  expect(ids("us", "60").has("Esc")).toBe(true);
});

test("the language moves the letters: Z sits where US boards have Y", () => {
  const at = (lang: "de" | "us", id: string) => drawnBoard(lang, "100").keys.find((k) => k.id === id);
  expect(at("de", "Z")?.x).toBe(at("us", "Y")?.x);
  expect(at("de", "Z")?.y).toBe(at("us", "Y")?.y);
});
