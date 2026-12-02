// The keyboard on the Macros page (ADR 0006): a German QWERTZ full-size board like Kiar's
// G910, G-keys, M-keys and media keys included, in key units (1 = one letter key). `id` is
// the hotkey name the engine accepts (crates/engine/src/hotkey.rs), or G1–G9 (bound through
// G HUB, see `gkeyHotkey`); keys without one are only drawn.

export interface Key {
  id: string | null;
  legend: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const k = (id: string | null, legend: string, x: number, y: number, w = 1, h = 1): Key => ({ id, legend, x, y, w, h });
const row = (ids: string[], x: number, y: number): Key[] => ids.map((id, i) => k(id, id, x + i, y));
const shown = (legends: string[], x: number, y: number): Key[] => legends.map((l, i) => k(null, l, x + i, y));

/** The G-keys sit left of and above the standard board, which is shifted by this much. */
const SHIFT_X = 1.5;
const SHIFT_Y = 1.25;

/** Legend of the volume wheel, which is drawn as a roller rather than a keycap. */
export const WHEEL = "volume";

/** The case's light bar and lock LEDs, between G9 and the game mode button. */
export const LIGHT_BAR = { x: SHIFT_X + 8.3, w: 4.8, ledsX: SHIFT_X + 13.6 };

export const BOARD_W = 22.5 + SHIFT_X;
export const BOARD_H = 6.5 + SHIFT_Y;

const STANDARD: Key[] = [
  // Function row
  k("Esc", "Esc", 0, 0),
  ...row(["F1", "F2", "F3", "F4"], 2, 0),
  ...row(["F5", "F6", "F7", "F8"], 6.5, 0),
  ...row(["F9", "F10", "F11", "F12"], 11, 0),
  k(null, "Prt", 15.25, 0),
  k(null, "Scr", 16.25, 0),
  k("Pause", "Pause", 17.25, 0),
  // Number row
  k(null, "^", 0, 1.5),
  ...row(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"], 1, 1.5),
  ...shown(["ß", "´"], 11, 1.5),
  k("Backspace", "Back", 13, 1.5, 2),
  k("Insert", "Ins", 15.25, 1.5),
  k("Home", "Home", 16.25, 1.5),
  k("PageUp", "PgUp", 17.25, 1.5),
  k(null, "Num", 18.5, 1.5),
  ...shown(["/", "*", "-"], 19.5, 1.5),
  // Top letter row
  k("Tab", "Tab", 0, 2.5, 1.5),
  ...row(["Q", "W", "E", "R", "T", "Z", "U", "I", "O", "P"], 1.5, 2.5),
  ...shown(["Ü", "+"], 11.5, 2.5),
  k("Enter", "Enter", 13.75, 2.5, 1.25, 2),
  k("Delete", "Del", 15.25, 2.5),
  k("End", "End", 16.25, 2.5),
  k("PageDown", "PgDn", 17.25, 2.5),
  ...row(["Num7", "Num8", "Num9"], 18.5, 2.5).map((key) => ({ ...key, legend: key.legend.slice(3) })),
  k(null, "+", 21.5, 2.5, 1, 2),
  // Home row
  k(null, "Caps", 0, 3.5, 1.75),
  ...row(["A", "S", "D", "F", "G", "H", "J", "K", "L"], 1.75, 3.5),
  ...shown(["Ö", "Ä", "#"], 10.75, 3.5),
  ...row(["Num4", "Num5", "Num6"], 18.5, 3.5).map((key) => ({ ...key, legend: key.legend.slice(3) })),
  // Bottom letter row
  k("Shift", "Shift", 0, 4.5, 1.25),
  k(null, "<", 1.25, 4.5),
  ...row(["Y", "X", "C", "V", "B", "N", "M"], 2.25, 4.5),
  ...shown([",", ".", "-"], 9.25, 4.5),
  k("Shift", "Shift", 12.25, 4.5, 2.75),
  k("Up", "↑", 16.25, 4.5),
  ...row(["Num1", "Num2", "Num3"], 18.5, 4.5).map((key) => ({ ...key, legend: key.legend.slice(3) })),
  k(null, "Enter", 21.5, 4.5, 1, 2),
  // Space row
  k("Ctrl", "Ctrl", 0, 5.5, 1.25),
  k("Win", "Win", 1.25, 5.5, 1.25),
  k("Alt", "Alt", 2.5, 5.5, 1.25),
  k("Space", "", 3.75, 5.5, 6.25),
  k(null, "AltGr", 10, 5.5, 1.25),
  k("Win", "Win", 11.25, 5.5, 1.25),
  k(null, "Menu", 12.5, 5.5, 1.25),
  k("Ctrl", "Ctrl", 13.75, 5.5, 1.25),
  k("Left", "←", 15.25, 5.5),
  k("Down", "↓", 16.25, 5.5),
  k("Right", "→", 17.25, 5.5),
  k("Num0", "0", 18.5, 5.5, 2),
  k(null, ",", 20.5, 5.5),
];

export const KEYS: Key[] = [
  ...[1, 2, 3, 4, 5].map((n) => k(`G${n}`, `G${n}`, 0, SHIFT_Y + 0.5 + n)),
  ...[6, 7, 8, 9].map((n) => k(`G${n}`, `G${n}`, SHIFT_X + n - 4, 0)),
  k(null, "MR", 2.25, 0, 0.75),
  // G910 extras, drawn only: game mode over Ins, backlight over PgUp, media keys over the
  // numpad, mute and the volume roller beside the F-row. The light bar is part of the case.
  k(null, "Game", SHIFT_X + 15.25, 0.1, 1, 0.8),
  k(null, "Light", SHIFT_X + 17.25, 0.1, 1, 0.8),
  ...["◀◀", "▶", "■", "▶▶"].map((l, i) => k(null, l, SHIFT_X + 18.5 + i, 0.1, 1, 0.8)),
  k(null, "◁×", SHIFT_X + 19, SHIFT_Y + 0.1, 0.8, 0.8),
  k(null, WHEEL, SHIFT_X + 20.4, SHIFT_Y + 0.25, 2.1, 0.5),
  ...STANDARD.map((key) => ({ ...key, x: key.x + SHIFT_X, y: key.y + SHIFT_Y })),
];

/** M1–M3 sit left of MR; they pick which bank of G-key macros the board shows. */
export const BANK_KEYS = [1, 2, 3].map((bank) => ({ bank, x: (bank - 1) * 0.75, y: 0, w: 0.75, h: 1 }));

/*
 * G-keys reach the engine as keystrokes G HUB sends (ADR 0007). Mirrors
 * crates/engine/src/gkeys.rs: G1–G9 send F13–F21 in M1, with Ctrl in M2, with Shift in M3.
 */
const BANK_PREFIX = ["", "Ctrl+", "Shift+"];

export function gkeyHotkey(g: number, bank: number): string {
  return `${BANK_PREFIX[bank - 1]}F${12 + g}`;
}

export function gkeyOf(keys: string): { g: number; bank: number } | null {
  for (let bank = 1; bank <= 3; bank++)
    for (let g = 1; g <= 9; g++) if (gkeyHotkey(g, bank).toLowerCase() === keys.trim().toLowerCase()) return { g, bank };
  return null;
}

/** How a hotkey reads to a person: "G4 · M1" for G-keys, "" means no key yet. */
export function keyLabel(keys: string): string {
  const gk = gkeyOf(keys);
  if (gk) return `G${gk.g} · M${gk.bank}`;
  return keys.trim() || "No key";
}

const MODIFIER_IDS = new Set(["Ctrl", "Alt", "Shift", "Win"]);

/** Keys a macro can be dropped on: bindable, not a lone modifier, never the panic key. */
export const droppable = (id: string | null): id is string => !!id && !MODIFIER_IDS.has(id) && id !== "Pause";

/** The hotkey a drop makes: G-keys use the shown bank; others take the held modifiers. */
export function hotkeyFor(id: string, bank: number, mods: { ctrl: boolean; alt: boolean; shift: boolean }): string {
  const g = /^G(\d)$/.exec(id);
  if (g) return gkeyHotkey(Number(g[1]), bank);
  return [mods.ctrl && "Ctrl", mods.alt && "Alt", mods.shift && "Shift", id].filter(Boolean).join("+");
}

/**
 * Which side a key's callout goes, like Logitech's assignments view: keys in the left
 * part of the letter rows get a label left of the board, the rest one above it.
 */
export function sideOf(id: string): "left" | "top" {
  const key = KEYS.find((key) => key.id === id);
  if (!key) return "top";
  const gColumn = key.x < SHIFT_X; // G1–G5
  return gColumn || (key.y >= SHIFT_Y + 2.5 && key.x + key.w / 2 < SHIFT_X + 7) ? "left" : "top";
}

/** Top edge of the first drawn key with this id: left callouts run along it. */
export function keyTop(id: string): { x: number; y: number } | null {
  const key = KEYS.find((key) => key.id === id);
  return key ? { x: key.x, y: key.y } : null;
}

/**
 * Heights for left-side labels: each label's underline sits level with its key's top
 * edge (`ys`) when it can, and at least `rowH` below the one before, in key order.
 */
export function placeLeft(ys: number[], rowH: number): number[] {
  const out = new Array<number>(ys.length);
  let last = -Infinity;
  for (const { y, i } of ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y || a.i - b.i)) {
    last = Math.max(y, last + rowH);
    out[i] = last;
  }
  return out;
}

const MODS: Record<string, string> = { ctrl: "Ctrl", control: "Ctrl", alt: "Alt", shift: "Shift", win: "Win" };

/**
 * "Ctrl+Alt+C" → main key id "C" and modifier ids, or null if the main key isn't drawn.
 * A G-key hotkey ("Ctrl+F16") → "G4" with its bank.
 */
export function parseHotkey(keys: string): { main: string; mods: string[]; bank?: number } | null {
  const gk = gkeyOf(keys);
  if (gk) return { main: `G${gk.g}`, mods: [], bank: gk.bank };
  const parts = keys.split("+").map((p) => p.trim()).filter(Boolean);
  const mods = parts.flatMap((p) => MODS[p.toLowerCase()] ?? []);
  const main = parts.find((p) => !MODS[p.toLowerCase()]);
  const key = main ? KEYS.find((key) => key.id?.toLowerCase() === main.toLowerCase()) : undefined;
  return key?.id ? { main: key.id, mods } : null;
}

/** Centre of the first drawn key with this id. */
export function keyCenter(id: string): { x: number; y: number } | null {
  const key = KEYS.find((key) => key.id === id);
  return key ? { x: key.x + key.w / 2, y: key.y + key.h / 2 } : null;
}

export interface Placed {
  /** Where the callout line runs and the label starts, in key units. */
  x: number;
  /** 0 = the row nearest the keyboard. */
  row: number;
}

/**
 * Stacks callout labels above the keyboard so they don't overlap each other and no
 * line runs through another label. Each label starts at its line (`xs`, the bound keys'
 * centres) and is `width` wide, so labels may hang past the board's right edge.
 *
 * Placed right to left: a label's line is then left of every label already placed, so a
 * row above all of them always fits and the loop ends.
 */
export function placeLabels(xs: number[], width: number): Placed[] {
  const placed: Placed[] = [];
  const out = new Array<Placed>(xs.length);
  const order = xs.map((x, i) => ({ x, i })).sort((a, b) => b.x - a.x);
  const inside = (v: number, from: number) => v > from + 0.01 && v < from + width;
  for (const { x, i } of order) {
    let row = 0;
    while (
      placed.some(
        (p) =>
          (p.row === row && x < p.x + width + 0.2 && p.x < x + width + 0.2) ||
          (p.row < row && inside(x, p.x)) ||
          (p.row > row && inside(p.x, x)),
      )
    ) {
      row++;
    }
    out[i] = { x, row };
    placed.push(out[i]);
  }
  return out;
}
