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
  /** G910-only parts (media keys, game mode, wheel…): drawn only over Kiar's photo. */
  extra?: boolean;
}

const k = (id: string | null, legend: string, x: number, y: number, w = 1, h = 1): Key => ({ id, legend, x, y, w, h });
const row = (ids: string[], x: number, y: number): Key[] => ids.map((id, i) => k(id, id, x + i, y));
const shown = (legends: string[], x: number, y: number): Key[] => legends.map((l, i) => k(null, l, x + i, y));

/*
 * Positions are measured from the G910 itself (key pitch = 1): its F-row groups, the
 * shorter gap above the number row, the ISO Enter and the spaced bottom row differ from a
 * generic board. A photo of the board, if Kiar has one locally, lines up with these
 * numbers (see `PHOTO` in KeyboardMap.tsx).
 */
/** The G-keys sit left of and above the standard board, which is shifted by this much. */
export const SHIFT_X = 1.21;
export const SHIFT_Y = 1.26;
const NUM = 1.26; // number row, below the F-row
const NAV = 15.34; // Ins/Del/arrows column
const PAD_X = 18.67; // numpad

/** Legend of the volume wheel, which is drawn as a roller rather than a keycap. */
export const WHEEL = "volume";

/** The case's light bar and lock LEDs, between G9 and the game mode button. */
export const LIGHT_BAR = { x: SHIFT_X + 8.17, w: 4.78, ledsX: SHIFT_X + 13.75 };

export const BOARD_W = PAD_X + 4 + SHIFT_X;
export const BOARD_H = NUM + 5 + SHIFT_Y;

const numpad = (ids: string[], y: number): Key[] =>
  row(ids, PAD_X, y).map((key) => ({ ...key, legend: key.legend.slice(3) }));

const STANDARD: Key[] = [
  // Function row
  k("Esc", "Esc", 0, 0),
  ...row(["F1", "F2", "F3", "F4"], 1.69, 0),
  ...row(["F5", "F6", "F7", "F8"], 6.3, 0),
  ...row(["F9", "F10", "F11", "F12"], 10.93, 0),
  k(null, "Prt", NAV, 0),
  k(null, "Scr", NAV + 1, 0),
  k("Pause", "Pause", NAV + 2, 0),
  // Number row
  k(null, "^", 0, NUM),
  ...row(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"], 1, NUM),
  ...shown(["ß", "´"], 11, NUM),
  k("Backspace", "Back", 13, NUM, 2),
  k("Insert", "Ins", NAV, NUM),
  k("Home", "Home", NAV + 1, NUM),
  k("PageUp", "PgUp", NAV + 2, NUM),
  k(null, "Num", PAD_X, NUM),
  ...shown(["/", "*", "-"], PAD_X + 1, NUM),
  // Top letter row
  k("Tab", "Tab", 0, NUM + 1, 1.5),
  ...row(["Q", "W", "E", "R", "T", "Z", "U", "I", "O", "P"], 1.5, NUM + 1),
  ...shown(["Ü", "+"], 11.5, NUM + 1),
  k("Enter", "Enter", 13.5, NUM + 1, 1.5, 2),
  k("Delete", "Del", NAV, NUM + 1),
  k("End", "End", NAV + 1, NUM + 1),
  k("PageDown", "PgDn", NAV + 2, NUM + 1),
  ...numpad(["Num7", "Num8", "Num9"], NUM + 1),
  k(null, "+", PAD_X + 3, NUM + 1, 1, 2),
  // Home row
  k(null, "Caps", 0, NUM + 2, 1.75),
  ...row(["A", "S", "D", "F", "G", "H", "J", "K", "L"], 1.75, NUM + 2),
  ...shown(["Ö", "Ä", "#"], 10.75, NUM + 2),
  ...numpad(["Num4", "Num5", "Num6"], NUM + 2),
  // Bottom letter row
  k("Shift", "Shift", 0, NUM + 3, 1.25),
  k(null, "<", 1.25, NUM + 3),
  ...row(["Y", "X", "C", "V", "B", "N", "M"], 2.25, NUM + 3),
  ...shown([",", ".", "-"], 9.25, NUM + 3),
  k("Shift", "Shift", 12.25, NUM + 3, 2.75),
  k("Up", "↑", NAV + 1, NUM + 3),
  ...numpad(["Num1", "Num2", "Num3"], NUM + 3),
  k(null, "Enter", PAD_X + 3, NUM + 3, 1, 2),
  // Space row: the G910 spaces its bottom-row keys apart
  k("Ctrl", "Ctrl", 0, NUM + 4, 1.3),
  k("Win", "Win", 1.5, NUM + 4),
  k("Alt", "Alt", 2.75, NUM + 4),
  k("Space", "", 4, NUM + 4, 5.5),
  k(null, "AltGr", 9.75, NUM + 4),
  k("Win", "Win", 11, NUM + 4),
  k(null, "Menu", 12.25, NUM + 4),
  k("Ctrl", "Ctrl", 13.55, NUM + 4, 1.35),
  k("Left", "←", NAV, NUM + 4),
  k("Down", "↓", NAV + 1, NUM + 4),
  k("Right", "→", NAV + 2, NUM + 4),
  k("Num0", "0", PAD_X, NUM + 4, 2),
  k(null, ",", PAD_X + 2, NUM + 4),
];

const TOP = 0.23; // M-keys and G6–G9 sit a little below the media keys

export const KEYS: Key[] = [
  ...[1, 2, 3, 4, 5].map((n) => k(`G${n}`, `G${n}`, 0, SHIFT_Y + NUM + n - 1)),
  ...[6, 7, 8, 9].map((n) => k(`G${n}`, `G${n}`, SHIFT_X + 1.69 + n - 6, TOP)),
  // G910 extras: MR, game mode over Prt, backlight over Pause, media keys over the numpad,
  // mute and the volume roller beside the F-row. The light bar is part of the case.
  ...[
    k(null, "MR", 1.98, TOP, 0.62, 0.6),
    k(null, "Game", SHIFT_X + NAV - 0.15, 0, 1.05, 0.55),
    k(null, "Light", SHIFT_X + NAV + 1.82, 0, 1.05, 0.55),
    ...["◀◀", "▶", "■", "▶▶"].map((l, i) => k(null, l, SHIFT_X + 18.5 + i, 0, 1, 0.55)),
    k(null, "◁×", SHIFT_X + 18.94, SHIFT_Y + 0.12, 1.04, 0.62),
    k(null, WHEEL, SHIFT_X + 20.6, SHIFT_Y + 0.12, 1.8, 0.72),
  ].map((key) => ({ ...key, extra: true })),
  ...STANDARD.map((key) => ({ ...key, x: key.x + SHIFT_X, y: key.y + SHIFT_Y })),
];

/** M1–M3 sit left of MR; they pick which bank of G-key macros the board shows. */
export const BANK_KEYS = [1, 2, 3].map((bank) => ({ bank, x: (bank - 1) * 0.66, y: TOP, w: 0.62, h: 0.6 }));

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
  return gColumn || (key.y > SHIFT_Y + NUM + 0.5 && key.x + key.w / 2 < SHIFT_X + 7) ? "left" : "top";
}

/** Top edge of the first drawn key with this id: left callouts run along it. */
export function keyTop(id: string, keys: Key[] = KEYS): { x: number; y: number } | null {
  const key = keys.find((key) => key.id === id);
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
export function keyCenter(id: string, keys: Key[] = KEYS): { x: number; y: number } | null {
  const key = keys.find((key) => key.id === id);
  return key ? { x: key.x + key.w / 2, y: key.y + key.h / 2 } : null;
}

export interface Group {
  /** Indexes into `xs`, left to right. */
  at: number[];
  /** Where the label starts (at or left of its first key) and how wide it is, in key units. */
  x: number;
  w: number;
}

/**
 * Puts callout labels above the keyboard in one row: keys next to each other (or under a
 * label already started) share one label that lists all their macros. Stacking them in
 * rows instead pushed the board far down on a busy G-key/F-row (ADR 0044). A shared label
 * widens toward the next one (or left, down to `from`), so its names fit.
 */
export function groupLabels(xs: number[], width: number, from = -Infinity): Group[] {
  const MAX_SHARED = 4; // a longer list is hard to read: the next key starts its own label
  const out: Group[] = [];
  for (const { x, i } of xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x)) {
    const last = out.at(-1);
    const prev = last ? xs[last.at[last.at.length - 1]] : 0;
    if (last && last.at.length < MAX_SHARED && (x - prev < 1.6 || x < last.x + last.w + 0.2)) {
      last.at.push(i);
      last.w = Math.max(width, x - last.x + 0.6);
    } else out.push({ at: [i], x, w: width });
  }
  out.forEach((g, k) => {
    const want = g.at.length > 1 ? Math.max(g.w, width * 1.6) : g.w;
    // Stop short of the next label (a full one may be followed closely), but past its own keys.
    const span = xs[g.at[g.at.length - 1]] - g.x;
    g.w = Math.max(span + 0.3, Math.min(want, (out[k + 1]?.x ?? Infinity) - g.x - 0.3));
    // Still short: grow left, over free space up to the previous label or `from`.
    const prev = out[k - 1];
    const grow = Math.max(0, Math.min(want - g.w, g.x - (prev ? prev.x + prev.w + 0.3 : from)));
    g.x -= grow;
    g.w += grow;
  });
  return out;
}

/** Windows key codes the engine names (hotkey.rs NAMED), besides A–Z, 0–9, Num0–9 and F1–F24. */
const VK_NAMES: Record<number, string> = {
  0x20: "Space",
  0x0d: "Enter",
  0x09: "Tab",
  0x1b: "Esc",
  0x08: "Backspace",
  0x2d: "Insert",
  0x2e: "Delete",
  0x24: "Home",
  0x23: "End",
  0x21: "PageUp",
  0x22: "PageDown",
  0x25: "Left",
  0x26: "Up",
  0x27: "Right",
  0x28: "Down",
  0x13: "Pause",
  0xe2: "<",
  0xc0: "Ö",
};

/** The engine's name for a key from its Windows key code; null for modifiers and keys it has no name for. */
export function vkName(vk: number): string | null {
  if ((vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5a)) return String.fromCharCode(vk);
  if (vk >= 0x60 && vk <= 0x69) return `Num${vk - 0x60}`;
  if (vk >= 0x70 && vk <= 0x87) return `F${vk - 0x6f}`;
  return VK_NAMES[vk] ?? null;
}

/**
 * A key press as a hotkey ("Ctrl+Alt+C"), named like the engine does. WebView2's `keyCode`
 * is the Windows key code, so letters follow the keyboard's language (Z on a German board).
 */
export function hotkeyOf(e: { keyCode: number; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): string | null {
  const key = vkName(e.keyCode);
  if (!key) return null;
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Win", key].filter(Boolean).join("+");
}

/** Keys no keyboard has, outside the G-keys' F13–F21 (plain, Ctrl+, Shift+): nothing else reacts. */
const FREE = ["F22", "F23", "F24", ...["Alt", "Ctrl+Alt", "Ctrl+Shift"].flatMap((m) => [...Array(12)].map((_, i) => `${m}+F${13 + i}`))];

/** The first key no keyboard has that no macro sits on and no rebound key sends. */
export function freeKey(taken: (string | null | undefined)[]): string | undefined {
  return FREE.find((k) => !taken.some((t) => t?.toLowerCase() === k.toLowerCase()));
}
