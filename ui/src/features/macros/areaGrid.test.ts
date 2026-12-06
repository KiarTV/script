import { expect, test } from "vitest";
import { block, cellsOf, firstCell, gridName } from "./areaGrid";
import { placeName } from "./sentence";

test("a cell is a third of the window; Shift picks the block between two cells", () => {
  expect(block(2, 2)).toEqual({ x: 0.667, y: 0, w: 0.333, h: 0.333 });
  expect(block(5, 1)).toEqual({ x: 0.333, y: 0, w: 0.667, h: 0.667 }); // any order
  expect(block(0, 8)).toBe("whole_screen");
  expect(cellsOf(block(5, 1))).toEqual([false, true, true, false, true, true, false, false, false]);
});

test("old presets show as the cells they cover", () => {
  expect(cellsOf("top_right")).toEqual([false, false, true, false, false, false, false, false, false]);
  expect(cellsOf("whole_screen").every(Boolean)).toBe(true);
  expect(cellsOf(null).some(Boolean)).toBe(false);
  expect(firstCell("bottom_right")).toBe(8);
});

test("grid blocks get names in the sentence; other boxes stay 'a marked area'", () => {
  expect(gridName({ x: 0.667, y: 0, w: 0.333, h: 0.333 })).toBe("the top right");
  expect(gridName({ x: 0.333, y: 0.333, w: 0.333, h: 0.333 })).toBe("the middle");
  expect(gridName({ x: 0, y: 0.667, w: 1, h: 0.333 })).toBe("the bottom row");
  expect(gridName({ x: 0, y: 0, w: 0.333, h: 1 })).toBe("the left column");
  expect(placeName({ x: 0.333, y: 0, w: 0.667, h: 0.667 })).toBe("4 squares of the window");
  expect(placeName({ x: 0.1, y: 0.2, w: 0.3, h: 0.3 })).toBe("a marked area");
});
