// Cards and whole macros on the Windows clipboard as text, their pictures inside (ADR 0032),
// so they paste into another macro, after a restart, or on a friend's PC.
import { api } from "./api";
import type { Macro, Step } from "./types";

const TAG = "macro-tool/1";

/** A picture's PNG bytes in base64, with the window size it was cut from (0 = unknown). */
export interface Picture {
  name: string;
  png: string;
  window_w: number;
  window_h: number;
}

/** `from`: the macro the card was copied out of. */
export type CardClip = { tag: typeof TAG; from: string; card: Step; pictures: Picture[] };
export type MacroClip = { tag: typeof TAG; macro: Macro; pictures: Picture[] };
export type Clip = CardClip | MacroClip;

/** The pictures a card uses: its own, or ones its code names in quotes. */
export function picturesOf(m: Macro, s: Step): string[] {
  if (s.kind === "find_image") return m.assets.filter((n) => n === s.template);
  if (s.kind === "luau") return m.assets.filter((n) => s.code.includes(`"${n}"`) || s.code.includes(`'${n}'`));
  return [];
}

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  // In slices: spreading a whole picture into one call overflows the stack.
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export const fromBase64 = (s: string): number[] => Array.from(atob(s), (c) => c.charCodeAt(0));

const pack = (m: Macro, names: string[]): Promise<Picture[]> =>
  Promise.all(
    names.map(async (name) => ({
      name,
      png: toBase64(await api.templateBytes(m.id, name)),
      window_w: m.asset_info[name]?.window_w ?? 0,
      window_h: m.asset_info[name]?.window_h ?? 0,
    })),
  );

export const cardClip = async (m: Macro, card: Step): Promise<CardClip> => ({
  tag: TAG,
  from: m.id,
  card,
  pictures: await pack(m, picturesOf(m, card)),
});

export const macroClip = async (m: Macro): Promise<MacroClip> => ({ tag: TAG, macro: m, pictures: await pack(m, m.assets) });

export const copyClip = (c: Clip) => navigator.clipboard.writeText(JSON.stringify(c));

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isPicture = (p: unknown) =>
  isObj(p) &&
  typeof p.name === "string" &&
  typeof p.png === "string" &&
  typeof p.window_w === "number" &&
  typeof p.window_h === "number";

/** Our clipboard text, or null for anything else. The clipboard can hold anyone's text:
 * the shape is checked here, the macro itself when the backend saves it, pictures on upload. */
export function parseClip(text: string): Clip | null {
  let c: unknown;
  try {
    c = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(c) || c.tag !== TAG || !Array.isArray(c.pictures) || !c.pictures.every(isPicture)) return null;
  if (typeof c.from === "string" && isObj(c.card) && typeof c.card.kind === "string") return c as CardClip;
  if (isObj(c.macro) && typeof c.macro.name === "string" && Array.isArray(c.macro.steps)) return c as MacroClip;
  return null;
}

export const readClip = async (): Promise<Clip | null> => parseClip(await navigator.clipboard.readText());

/** "alpha.png" → "alpha-2.png", the first that isn't taken. */
function freeName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let n = 2;
  while (taken.has(`${stem}-${n}${ext}`)) n++;
  return `${stem}-${n}${ext}`;
}

function rename(s: Step, from: string, to: string): Step {
  if (s.kind === "find_image" && s.template === from) return { ...s, template: to };
  if (s.kind === "luau") return { ...s, code: s.code.replaceAll(`"${from}"`, `"${to}"`).replaceAll(`'${from}'`, `'${to}'`) };
  return s;
}

/** A copied card as it goes into macro `m`, and the pictures to add to `m`. A picture whose
 * name `m` already uses gets a free one, so pasting never overwrites a picture. */
export function cardFor(m: Macro, clip: CardClip): { card: Step; pictures: Picture[] } {
  // Back into the macro it came from: its pictures are already there.
  if (clip.from === m.id) return { card: clip.card, pictures: [] };
  const taken = new Set([...m.assets, ...clip.pictures.map((p) => p.name)]);
  let card = clip.card;
  const pictures = clip.pictures.map((p) => {
    if (!m.assets.includes(p.name)) return p;
    const name = freeName(p.name, taken);
    taken.add(name);
    card = rename(card, p.name, name);
    return { ...p, name };
  });
  return { card, pictures };
}
