// The app frame's left rail: pages, what's running, and Stop all (always one key away).
import { create } from "zustand";
import { PixelIcon } from "./PixelIcon";
import { useMacros } from "../macros/store";

export type PageId = "macros" | "send" | "account" | "settings";

export const useNav = create<{
  page: PageId;
  /** A subpage of the page (Settings → Plugins); any page change goes back to the page itself. */
  sub: "plugins" | null;
  go: (page: PageId) => void;
  goSub: (sub: "plugins" | null) => void;
}>((set) => ({
  page: "macros",
  sub: null,
  go: (page) => {
    // Leaving for another page closes an open macro, so Macros comes back to the board.
    // Unsaved edits: the editor asks first, and the page changes only once they're dealt with.
    if (page === "macros") return set({ page, sub: null });
    useMacros.getState().leave(() => {
      useMacros.getState().open(null);
      set({ page, sub: null });
    });
  },
  goSub: (sub) => set({ sub }),
}));

/** 8×8 pixel icons, drawn on the same grid as the bitmap type. "#" is a lit pixel. */
const ICONS: Record<PageId, string[]> = {
  macros: ["########", "#......#", "#.####.#", "#.#..#.#", "#.####.#", "#......#", "########", ".######."],
  send: ["##......", ".###....", "..####..", "...#####", "..####..", ".###....", "##......", "........"],
  account: ["..####..", ".#....#.", ".#....#.", "..####..", "........", ".######.", "#......#", "#......#"],
  settings: ["...##...", ".#.##.#.", "..####..", "###..###", "###..###", "..####..", ".#.##.#.", "...##..."],
};

export function Rail({ pages }: { pages: { id: PageId; label: string }[] }) {
  const { page, go } = useNav();
  const macros = useMacros((s) => s.macros);
  const running = useMacros((s) => s.running);
  const names = macros.filter((m) => running.includes(m.id)).map((m) => m.name);
  const live = names.length > 0;
  const status =
    names.length === 0
      ? "Nothing is running"
      : names.length <= 2
        ? `${names.join(" and ")} ${names.length === 1 ? "is" : "are"} running`
        : `${names.length} macros are running`;

  const stop = () => {
    void useMacros.getState().stopAll();
    // One inverted frame says "stopped" without a toast (off under reduced motion).
    const root = document.documentElement;
    root.classList.remove("stopped");
    void root.offsetWidth;
    root.classList.add("stopped");
  };

  return (
    <nav
      data-tauri-drag-region
      aria-label="Main"
      className="stay-light box-border flex w-[216px] flex-none border-r border-border flex-col gap-1 bg-ink px-3 pt-6 pb-4 text-surface max-md:w-[184px]"
    >
      <span data-tauri-drag-region className="px-3 pb-6 font-pixel text-base leading-none text-hot">
        MACRO TOOL
      </span>
      {pages.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => go(p.id)}
          aria-current={p.id === page ? "page" : undefined}
          className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-[6px] border-none px-3 text-left font-ui text-[15px] font-semibold ${
            p.id === page ? "bg-surface text-ink" : "bg-transparent text-off hover:bg-surface/10 hover:text-surface"
          }`}
        >
          {/* The brand's pink at rest: still, so it never reads as running (ADR 0045). */}
          <span className={`flex ${p.id === page ? "text-hot" : ""}`}>
            <PixelIcon rows={ICONS[p.id]} />
          </span>
          {p.label}
        </button>
      ))}

      <div className="mt-auto flex flex-col gap-3 px-1 pt-6">
        <p role="status" className="m-0 flex items-start gap-2.5 text-[13px] leading-snug text-off">
          <span
            aria-hidden="true"
            className={`mt-[5px] size-2 flex-none ${live ? "live-dot bg-hot" : "border border-off/70"}`}
          />
          <span className={live ? "text-surface" : ""}>{status}</span>
        </p>
        <button
          type="button"
          onClick={stop}
          className={`flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-[6px] px-3 font-ui whitespace-nowrap text-[15px] font-semibold ${
            live
              ? "border-none bg-hot text-ink hover:bg-[color-mix(in_srgb,var(--color-hot)_85%,var(--color-surface))]"
              : "border-[1.5px] border-surface/35 bg-transparent text-surface hover:border-surface"
          }`}
        >
          Stop all
          <kbd className="rounded-[3px] bg-surface px-1.5 py-1 font-pixel text-[16px] leading-none font-normal text-ink">
            Pause
          </kbd>
        </button>
      </div>
    </nav>
  );
}
