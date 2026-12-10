// Drawn keyboards for everyone without Kiar's photo (ADR 0016). The language sets the
// legends and so the key names the engine gets (a US board's Y key is "Y"); the size says
// which clusters exist. Standard key sizes, in key units (1 = one letter key).
import { SHIFT_X, SHIFT_Y, type Key } from "./keyboard";

export type Lang = "de" | "us" | "uk";
export type Size = "100" | "80" | "75" | "65" | "60";
export const LANGS: { value: Lang; label: string }[] = [
  { value: "de", label: "German" },
  { value: "us", label: "US" },
  { value: "uk", label: "UK" },
];
export const SIZES: { value: Size; label: string }[] = [
  { value: "100", label: "Full-size" },
  { value: "80", label: "80%" },
  { value: "75", label: "75%" },
  { value: "65", label: "65%" },
  { value: "60", label: "60%" },
];

export interface Board {
  keys: Key[];
  w: number;
  h: number;
}

const k = (id: string | null, legend: string, x: number, y: number, w = 1, h = 1): Key => ({ id, legend, x, y, w, h });
/** What a German keyboard prints on its word keys (Strg, Entf…). */
const DE_WORDS: Record<string, string> = { Ctrl: "Strg", Ins: "Einfg", Del: "Entf", End: "Ende", Home: "Pos1", Prt: "Druck", Scr: "Rollen" };
const word = (lang: Lang, en: string) => (lang === "de" ? (DE_WORDS[en] ?? en) : en);
/** Letters and digits bind; punctuation is only drawn (its name differs per layout). */
const keys = (legends: string[], x: number, y: number): Key[] =>
  legends.map((l, i) => k(/^[A-Z0-9]$/.test(l) ? l : null, l, x + i, y));

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
const ROWS: Record<Lang, { num: string[]; top: string[]; home: string[]; bottom: string[] }> = {
  de: {
    num: ["^", ...DIGITS, "ß", "´"],
    top: ["Q", "W", "E", "R", "T", "Z", "U", "I", "O", "P", "Ü", "+"],
    home: ["A", "S", "D", "F", "G", "H", "J", "K", "L", "Ö", "Ä", "#"],
    bottom: ["<", "Y", "X", "C", "V", "B", "N", "M", ",", ".", "-"],
  },
  uk: {
    num: ["`", ...DIGITS, "-", "="],
    top: ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]"],
    home: ["A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'", "#"],
    bottom: ["\\", "Z", "X", "C", "V", "B", "N", "M", ",", ".", "/"],
  },
  us: {
    num: ["`", ...DIGITS, "-", "="],
    top: ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]", "\\"],
    home: ["A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'"],
    bottom: ["Z", "X", "C", "V", "B", "N", "M", ",", ".", "/"],
  },
};

/** The five letter rows, starting at `y`. `compact`: 75%/65% (short right Shift, arrows). */
function alpha(lang: Lang, y: number, size: Size): Key[] {
  const r = ROWS[lang];
  const iso = lang !== "us";
  const compact = size === "75" || size === "65";
  const noFrow = size === "65" || size === "60";
  const num = keys(r.num, 0, y);
  // Without an F-row the top-left key is Esc (` moves to a layer).
  if (noFrow) num[0] = k("Esc", "Esc", 0, y);
  const top = keys(r.top, 1.5, y + 1);
  if (!iso) top[top.length - 1].w = 1.5;
  const mods = [
    k("Ctrl", word(lang, "Ctrl"), 0, y + 4, 1.25),
    k("Win", "Win", 1.25, y + 4, 1.25),
    k("Alt", "Alt", 2.5, y + 4, 1.25),
    k("Space", "", 3.75, y + 4, 6.25),
  ];
  const altGr = lang === "us" ? "Alt" : "AltGr";
  const bottomRight = compact
    ? [
        k(null, altGr, 10, y + 4),
        k(null, "Fn", 11, y + 4),
        k("Ctrl", word(lang, "Ctrl"), 12, y + 4),
        k("Left", "←", 13, y + 4),
        k("Down", "↓", 14, y + 4),
        k("Right", "→", 15, y + 4),
        k("Up", "↑", 14, y + 3),
      ]
    : [
        k(null, altGr, 10, y + 4, 1.25),
        k("Win", "Win", 11.25, y + 4, 1.25),
        k(null, "Menu", 12.5, y + 4, 1.25),
        k("Ctrl", word(lang, "Ctrl"), 13.75, y + 4, 1.25),
      ];
  const shiftL = iso ? 1.25 : 2.25;
  return [
    ...num,
    k("Backspace", "Back", 13, y, 2),
    k("Tab", "Tab", 0, y + 1, 1.5),
    ...top,
    k(null, "Caps", 0, y + 2, 1.75),
    ...keys(r.home, 1.75, y + 2),
    // shortcut: ISO Enter drawn as a 1.25-wide bar over two rows, not the real L shape.
    iso ? k("Enter", "Enter", 13.75, y + 1, 1.25, 2) : k("Enter", "Enter", 12.75, y + 2, 2.25),
    k("Shift", "Shift", 0, y + 3, shiftL),
    ...keys(r.bottom, shiftL, y + 3),
    k("Shift", "Shift", 12.25, y + 3, compact ? 1.75 : 2.75),
    ...mods,
    ...bottomRight,
  ];
}

function standard(lang: Lang, size: Size): { keys: Key[]; w: number; h: number } {
  if (size === "60") return { keys: alpha(lang, 0, size), w: 15, h: 5 };
  if (size === "65") {
    const col = ["Delete:Del", "PageUp:PgUp", "PageDown:PgDn", "End:End"].map((s, i) => {
      const [id, legend] = s.split(":");
      return k(id, legend, 15, i);
    });
    return { keys: [...alpha(lang, 0, size), ...col], w: 16, h: 5 };
  }
  if (size === "75") {
    const y = 1.25;
    const frow = [
      k("Esc", "Esc", 0, 0),
      ...["F1", "F2", "F3", "F4"].map((f, i) => k(f, f, 1.25 + i, 0)),
      ...["F5", "F6", "F7", "F8"].map((f, i) => k(f, f, 5.5 + i, 0)),
      ...["F9", "F10", "F11", "F12"].map((f, i) => k(f, f, 9.75 + i, 0)),
      k("Pause", "Pause", 14, 0),
      k("Delete", word(lang, "Del"), 15, 0),
    ];
    const col = ["Home:Home", "PageUp:PgUp", "PageDown:PgDn", "End:End"].map((s, i) => {
      const [id, legend] = s.split(":");
      return k(id, word(lang, legend), 15, y + i);
    });
    return { keys: [...frow, ...alpha(lang, y, size), ...col], w: 16, h: y + 5 };
  }
  // Full-size and 80% (tenkeyless): spaced F-row, the six-key block and arrows.
  const y = 1.5;
  const NAV = 15.25;
  const tkl = [
    k("Esc", "Esc", 0, 0),
    ...["F1", "F2", "F3", "F4"].map((f, i) => k(f, f, 2 + i, 0)),
    ...["F5", "F6", "F7", "F8"].map((f, i) => k(f, f, 6.5 + i, 0)),
    ...["F9", "F10", "F11", "F12"].map((f, i) => k(f, f, 11 + i, 0)),
    k(null, word(lang, "Prt"), NAV, 0),
    k(null, word(lang, "Scr"), NAV + 1, 0),
    k("Pause", "Pause", NAV + 2, 0),
    ...alpha(lang, y, size),
    k("Insert", word(lang, "Ins"), NAV, y),
    k("Home", word(lang, "Home"), NAV + 1, y),
    k("PageUp", "PgUp", NAV + 2, y),
    k("Delete", word(lang, "Del"), NAV, y + 1),
    k("End", word(lang, "End"), NAV + 1, y + 1),
    k("PageDown", "PgDn", NAV + 2, y + 1),
    k("Up", "↑", NAV + 1, y + 3),
    k("Left", "←", NAV, y + 4),
    k("Down", "↓", NAV + 1, y + 4),
    k("Right", "→", NAV + 2, y + 4),
  ];
  if (size === "80") return { keys: tkl, w: NAV + 3, h: y + 5 };
  const P = 18.5;
  const pad = [
    k(null, "Num", P, y),
    ...["/", "*", "-"].map((l, i) => k(null, l, P + 1 + i, y)),
    ...[7, 8, 9].map((n, i) => k(`Num${n}`, `${n}`, P + i, y + 1)),
    k(null, "+", P + 3, y + 1, 1, 2),
    ...[4, 5, 6].map((n, i) => k(`Num${n}`, `${n}`, P + i, y + 2)),
    ...[1, 2, 3].map((n, i) => k(`Num${n}`, `${n}`, P + i, y + 3)),
    k(null, "Enter", P + 3, y + 3, 1, 2),
    k("Num0", "0", P, y + 4, 2),
    k(null, lang === "de" ? "," : ".", P + 2, y + 4),
  ];
  return { keys: [...tkl, ...pad], w: P + 4, h: y + 5 };
}

/**
 * A drawn board: G1–G5 left of it and G6–G9 above it (shown only when G HUB is there),
 * the standard keys shifted by SHIFT_X/SHIFT_Y as on the G910.
 */
export function drawnBoard(lang: Lang, size: Size): Board {
  const s = standard(lang, size);
  const firstRow = size === "65" || size === "60" ? 0 : size === "75" ? 1.25 : 1.5;
  return {
    keys: [
      ...[1, 2, 3, 4, 5].map((n) => k(`G${n}`, `G${n}`, 0, SHIFT_Y + firstRow + n - 1)),
      ...[6, 7, 8, 9].map((n) => k(`G${n}`, `G${n}`, SHIFT_X + 2 + n - 6, 0.23)),
      ...s.keys.map((key) => ({ ...key, x: key.x + SHIFT_X, y: key.y + SHIFT_Y })),
    ],
    w: s.w + SHIFT_X,
    h: s.h + SHIFT_Y,
  };
}
