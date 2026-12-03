// The window has no Windows title bar (ADR 0015): page headers and the rail drag it, and
// these three buttons sit small in the top-right corner of every page.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PixelIcon } from "../macros/parts";

const ICONS = {
  minimize: ["........", "........", "........", "........", "........", "........", "########", "........"],
  maximize: ["########", "#......#", "#......#", "#......#", "#......#", "#......#", "########", "........"],
  close: ["##....##", ".##..##.", "..####..", "...##...", "..####..", ".##..##.", "##....##", "........"],
};

export function WindowControls() {
  // Closing hides to the tray (src-tauri on_window_event), same as the old title bar.
  const buttons = [
    { id: "minimize", label: "Minimize", run: () => getCurrentWindow().minimize() },
    { id: "maximize", label: "Maximize or restore", run: () => getCurrentWindow().toggleMaximize() },
    { id: "close", label: "Close to the tray", run: () => getCurrentWindow().close() },
  ] as const;
  return (
    <div className="fixed top-0 right-0 z-40 flex">
      {buttons.map((b) => (
        <button
          key={b.id}
          type="button"
          aria-label={b.label}
          title={b.label}
          onClick={() => void b.run()}
          className={`flex h-8 w-11 cursor-pointer items-center justify-center border-none bg-transparent p-0 text-muted ${
            b.id === "close" ? "hover:bg-hot hover:text-ink" : "hover:bg-ground hover:text-ink"
          }`}
        >
          <PixelIcon rows={ICONS[b.id]} />
        </button>
      ))}
    </div>
  );
}
