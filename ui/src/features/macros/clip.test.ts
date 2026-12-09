import { expect, test } from "vitest";
import { cardFor, fromBase64, parseClip, picturesOf, toBase64, type CardClip } from "./clip";
import type { Macro, Step } from "./types";

const macro = (id: string, assets: string[]): Macro => ({
  id,
  name: id,
  version: 1,
  enabled: false,
  trigger: { kind: "hotkey", keys: "", mode: "toggle" },
  window: null,
  steps: [],
  code: null,
  code_manual: false,
  assets,
  asset_info: {},
  permissions: [],
  light: null,
});
const find: Step = { kind: "find_image", template: "alpha.png", similarity: 0.9, area: null, keep_looking: false, if_missing: "restart" };
const code: Step = { kind: "luau", code: 'local hit = find_image("alpha.png")\nfind_image(\'beta.png\')' };
const pic = (name: string) => ({ name, png: "iVBO", window_w: 1920, window_h: 1080 });

test("a card takes the pictures it finds or its code names", () => {
  const m = macro("a", ["alpha.png", "beta.png", "gamma.png"]);
  expect(picturesOf(m, find)).toEqual(["alpha.png"]);
  expect(picturesOf(m, code)).toEqual(["alpha.png", "beta.png"]);
  expect(picturesOf(m, { kind: "wait", ms: 5 })).toEqual([]);
});

test("pasting never overwrites a picture: a taken name gets a free one, in the card too", () => {
  const clip: CardClip = { tag: "macro-tool/1", from: "a", card: code, pictures: [pic("alpha.png"), pic("beta.png"), pic("alpha-2.png")] };
  const { card, pictures } = cardFor(macro("b", ["alpha.png", "beta.png"]), clip);
  expect(pictures.map((p) => p.name)).toEqual(["alpha-3.png", "beta-2.png", "alpha-2.png"]);
  expect(card).toEqual({ kind: "luau", code: 'local hit = find_image("alpha-3.png")\nfind_image(\'beta-2.png\')' });
  // Back into its own macro: the pictures are already there.
  expect(cardFor(macro("a", ["alpha.png"]), clip)).toEqual({ card: code, pictures: [] });
});

test("only our own clipboard text is read", () => {
  const card = { tag: "macro-tool/1", from: "a", card: find, pictures: [pic("alpha.png")] };
  expect(parseClip(JSON.stringify(card))).toEqual(card);
  expect(parseClip("hello")).toBeNull();
  expect(parseClip(JSON.stringify({ ...card, tag: "other" }))).toBeNull();
  expect(parseClip(JSON.stringify({ ...card, pictures: [{ name: 1 }] }))).toBeNull();
  const m = { tag: "macro-tool/1", macro: macro("a", []), pictures: [] };
  expect(parseClip(JSON.stringify(m))).toEqual(m);
});

test("picture bytes survive the trip through base64", () => {
  const bytes = Array.from({ length: 70000 }, (_, i) => i % 256);
  expect(fromBase64(toBase64(new Uint8Array(bytes).buffer))).toEqual(bytes);
});
