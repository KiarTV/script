// Kiar's G910 photo (gitignored `local/`) and whether to show it (Settings, this PC only).
import { create } from "zustand";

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

const KEY = "macro-tool:show-photo";

export const useBoardPrefs = create<{ photo: boolean; setPhoto: (on: boolean) => void }>((set) => ({
  photo: localStorage.getItem(KEY) !== "0",
  setPhoto: (on) => {
    localStorage.setItem(KEY, on ? "1" : "0");
    set({ photo: on });
  },
}));
