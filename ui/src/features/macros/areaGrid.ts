// The area as a 3×3 grid of the window: a cell, or (Shift-click) the block from one cell
// to another. Still one rectangle in window fractions, so the engine is unchanged (ADR 0031).
import type { Area, Preset, Rect } from "./types";

/** Same boxes as `Preset::fractions` in crates/vision/src/area.rs. */
const PRESET_RECT: Record<Preset, Rect> = {
  middle: { x: 0.28, y: 0.26, w: 0.44, h: 0.48 },
  top_left: { x: 0, y: 0, w: 0.4, h: 0.35 },
  top_right: { x: 0.6, y: 0, w: 0.4, h: 0.35 },
  bottom_right: { x: 0.6, y: 0.62, w: 0.4, h: 0.38 },
  whole_screen: { x: 0, y: 0, w: 1, h: 1 },
};

export const toRect = (a: Area): Rect => (typeof a === "string" ? PRESET_RECT[a] : a);

/** Cells 0–8, row by row: on when its middle is inside the area. */
export function cellsOf(a: Area | null): boolean[] {
  if (a === null) return Array<boolean>(9).fill(false);
  const r = toRect(a);
  return Array.from({ length: 9 }, (_, i) => {
    const cx = ((i % 3) + 0.5) / 3;
    const cy = (Math.floor(i / 3) + 0.5) / 3;
    return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h;
  });
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The block of cells from one to another (any order) as an area; all nine is the whole window. */
export function block(from: number, to: number): Area {
  const c0 = Math.min(from % 3, to % 3);
  const c1 = Math.max(from % 3, to % 3);
  const row0 = Math.min(Math.floor(from / 3), Math.floor(to / 3));
  const row1 = Math.max(Math.floor(from / 3), Math.floor(to / 3));
  if (c0 === 0 && c1 === 2 && row0 === 0 && row1 === 2) return "whole_screen";
  return { x: r3(c0 / 3), y: r3(row0 / 3), w: r3((c1 + 1 - c0) / 3), h: r3((row1 + 1 - row0) / 3) };
}

/** Shift-click without a cell clicked before: from the area's first cell. */
export const firstCell = (a: Area | null) => Math.max(0, cellsOf(a).indexOf(true));

const ROW = ["top", "middle", "bottom"];
const COL = ["left", "middle", "right"];

/** "the top right", "the left column"… for a block of grid cells; null for any other box. */
export function gridName(r: Rect): string | null {
  const at = (v: number) => {
    const n = Math.round(v * 3);
    return Math.abs(v * 3 - n) < 0.02 ? n : null;
  };
  const c0 = at(r.x);
  const c1 = at(r.x + r.w);
  const row0 = at(r.y);
  const row1 = at(r.y + r.h);
  if (c0 === null || c1 === null || row0 === null || row1 === null || c1 <= c0 || row1 <= row0) return null;
  const cols = c1 - c0;
  const rows = row1 - row0;
  if (cols === 1 && rows === 1) return c0 === 1 && row0 === 1 ? "the middle" : `the ${ROW[row0]} ${COL[c0]}`;
  if (cols === 3 && rows === 1) return `the ${ROW[row0]} row`;
  if (rows === 3 && cols === 1) return `the ${COL[c0]} column`;
  if (cols === 3 && rows === 3) return "the window";
  return `${rows * cols} squares of the window`;
}
