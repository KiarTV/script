// Light or dark (Settings, this PC only). "system" follows Windows' app mode. The choice is
// a data-theme attribute on <html>; styles.css swaps the colour tokens for it (ADR 0018).
import { create } from "zustand";

export type Theme = "system" | "light" | "dark";
const KEY = "macro-tool:theme";
// Optional: jsdom (tests) has no matchMedia.
const media = window.matchMedia?.("(prefers-color-scheme: dark)");

const load = (): Theme => {
  const v = localStorage.getItem(KEY);
  return v === "light" || v === "dark" ? v : "system";
};

export const useTheme = create<{ theme: Theme; set: (t: Theme) => void }>((set) => ({
  theme: load(),
  set: (theme) => {
    set({ theme });
    localStorage.setItem(KEY, theme);
    apply();
  },
}));

function apply() {
  const { theme } = useTheme.getState();
  const dark = theme === "dark" || (theme === "system" && !!media?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

apply();
media?.addEventListener("change", apply);
