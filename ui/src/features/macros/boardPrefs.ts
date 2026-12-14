// How the Macros page draws the keyboard (Settings, this PC only): Kiar's G910 photo if it's
// here and wanted, else a drawn board in the chosen language and size (ADR 0016).
import { create } from "zustand";
import { LANGS, SIZES, type Lang, type Size } from "./layouts";

/*
 * Kiar's photo of the G910, if it's on this PC (`local/` is gitignored: it's Logitech's
 * render, so it never goes in the repo or anything shared). Without it the board is drawn.
 * Pixel numbers are measured on that image: where key x/y 0 is, one key's width, and how
 * far the case reaches past the keys on each side, in keys.
 */
const photos = import.meta.glob<string>("./local/g910*.png", { eager: true, query: "?url", import: "default" });
const photoSrc = photos["./local/g910.png"];
/** The backlight alone (lit photo minus dark, as alpha): painted in any colour over the photo. */
export const lightSrc = photos["./local/g910-light.png"];
export const PHOTO_FILE = photoSrc
  ? { src: photoSrc, x0: 38.9, y0: 69.7, unit: 32.4, w: 846, h: 416, pad: { l: 1.2, t: 0.21, r: 1, b: 3.08 } }
  : null;

const KEY = "macro-tool:board";
const OLD_PHOTO_KEY = "macro-tool:show-photo";

interface Prefs {
  photo: boolean;
  lang: Lang | "auto";
  size: Size;
  /** The key colour of a running macro without its own (the engine's lens blue). */
  runColor: string;
  /** How each plugin's keys light while on, by plugin id; missing = PLUGIN_LIGHT. */
  pluginLight: Record<string, PluginLight>;
}

export const RUN_COLOR = "#2b59ff";
export interface PluginLight {
  color: string;
  pulse: boolean;
}
/** A plugin key that's on, unless Settings → Plugins says otherwise (engine `light::PLUGIN_ON`). */
export const PLUGIN_LIGHT: PluginLight = { color: "#ff0000", pulse: false };
const isColor = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);

/** Saved choices, checked value by value: anything unknown falls back to the default. */
function load(): Prefs {
  let saved: Partial<Record<keyof Prefs, unknown>> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as typeof saved;
  } catch {
    // A broken entry just means the defaults.
  }
  return {
    photo: typeof saved.photo === "boolean" ? saved.photo : localStorage.getItem(OLD_PHOTO_KEY) !== "0",
    lang: LANGS.some((l) => l.value === saved.lang) ? (saved.lang as Lang) : "auto",
    size: SIZES.some((s) => s.value === saved.size) ? (saved.size as Size) : "100",
    runColor: isColor(saved.runColor) ? saved.runColor : RUN_COLOR,
    pluginLight: Object.fromEntries(
      Object.entries(typeof saved.pluginLight === "object" && saved.pluginLight ? saved.pluginLight : {}).filter(
        ([, l]) => isColor((l as PluginLight | null)?.color) && typeof (l as PluginLight).pulse === "boolean",
      ),
    ) as Record<string, PluginLight>,
  };
}

/** The language from Windows' active keyboard layout (WebView2's Keyboard API), else the UI language. */
async function detectLang(): Promise<Lang> {
  const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
  try {
    const map = await kb?.getLayoutMap?.();
    if (map?.get("KeyY") === "z") return "de";
    if (map?.get("Backslash") === "#") return "uk";
    if (map?.get("KeyY") === "y") return "us";
  } catch {
    // Not allowed here: fall back to the language below.
  }
  return guessLang();
}
const guessLang = (): Lang => {
  const l = navigator.language.toLowerCase();
  return l.startsWith("de") ? "de" : l === "en-gb" ? "uk" : "us";
};

export const useBoardPrefs = create<Prefs & { detected: Lang; set: (p: Partial<Prefs>) => void }>((set, get) => ({
  ...load(),
  detected: guessLang(),
  set: (p) => {
    set(p);
    const { photo, lang, size, runColor, pluginLight } = get();
    localStorage.setItem(KEY, JSON.stringify({ photo, lang, size, runColor, pluginLight }));
  },
}));
void detectLang().then((detected) => useBoardPrefs.setState({ detected }));
