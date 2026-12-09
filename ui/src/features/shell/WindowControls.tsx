// The window has no Windows title bar (ADR 0015). Only close shows, at the end of each
// header's buttons; holding the pointer on it (or tabbing to it) slides out minimize and
// maximize to its left.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PixelIcon } from "./PixelIcon";

const ICONS = {
  minimize: ["........", "........", "........", "........", "........", "........", "########", "........"],
  maximize: ["########", "#......#", "#......#", "#......#", "#......#", "#......#", "########", "........"],
  close: ["##....##", ".##..##.", "..####..", "...##...", "..####..", ".##..##.", "##....##", "........"],
};

const btn = "flex size-11 flex-none cursor-pointer items-center justify-center rounded-[6px] border-none bg-transparent p-0";

export function WindowControls() {
  return (
    // -mr-3: the × sits 20px from the right edge, as from the top (headers pad 32px, pt-5).
    <div role="group" aria-label="Window" className="group -mr-3 flex items-center">
      {/* Hidden until a held hover (0.45s) or focus; they fold away at once when you leave. */}
      <div className="flex w-0 overflow-hidden opacity-0 transition-[width,opacity] duration-150 group-focus-within:w-[88px] group-focus-within:opacity-100 group-hover:w-[88px] group-hover:opacity-100 group-hover:delay-[450ms]">
        <button type="button" aria-label="Minimize" title="Minimize" onClick={() => void getCurrentWindow().minimize()} className={`${btn} text-muted hover:bg-ground hover:text-ink`}>
          <PixelIcon rows={ICONS.minimize} />
        </button>
        <button type="button" aria-label="Maximize or restore" title="Maximize or restore" onClick={() => void getCurrentWindow().toggleMaximize()} className={`${btn} text-muted hover:bg-ground hover:text-ink`}>
          <PixelIcon rows={ICONS.maximize} />
        </button>
      </div>
      {/* Closing hides to the tray (src-tauri on_window_event), as the old title bar did. */}
      <button type="button" aria-label="Close to the tray" title="Close to the tray" onClick={() => void getCurrentWindow().close()} className={`${btn} text-muted hover:bg-hot hover:text-ink`}>
        <PixelIcon rows={ICONS.close} />
      </button>
    </div>
  );
}
