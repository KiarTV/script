import { expect, test } from "vitest";
import { onLayerKey, useMacros } from "./store";
import { placeLabel, triggerLabel } from "./sentence";
import { autoClick } from "./testMacro";
import { keyOnly, plainSlot, type Macro } from "./types";

const folder: Macro = { ...autoClick, id: "f", name: "Stream", trigger: { kind: "hotkey", keys: "F8", mode: "toggle" }, folder: { name: "Stream" } };
const slot: Macro = { ...autoClick, id: "s", trigger: { kind: "hotkey", keys: "1", mode: "toggle" }, in_folder: "f" };
const plain: Macro = { ...autoClick, id: "p", trigger: { kind: "hotkey", keys: "1", mode: "toggle" } };

test("a key belongs to the board layer shown: main board or one folder", () => {
  useMacros.setState({ macros: [folder, slot, plain], layer: null });
  expect([folder, slot, plain].filter((m) => onLayerKey(m, "1")).map((m) => m.id)).toEqual(["p"]);
  useMacros.setState({ layer: "f" });
  expect([folder, slot, plain].filter((m) => onLayerKey(m, "1")).map((m) => m.id)).toEqual(["s"]);
  useMacros.setState({ layer: null });
});

test("slots read as folder key › slot key; a folder is only its key", () => {
  useMacros.setState({ macros: [folder, slot] });
  expect(placeLabel(slot)).toBe("F8 › 1");
  expect(triggerLabel(slot)).toBe("F8 › 1 starts and stops it");
  expect(keyOnly(folder)).toBe(true);
});

test("only the number row is a slot key without a warning", () => {
  expect(["1", "0", " 9 "].every(plainSlot)).toBe(true);
  expect(["Q", "Num1", "Ctrl+1", "F1"].some(plainSlot)).toBe(false);
});
