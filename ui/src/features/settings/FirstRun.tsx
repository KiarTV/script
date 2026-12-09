// First-run note (PLAN.md Phase 5, §6 rules 1 and 5): the panic key and the ban warning,
// once, before anything else. Settings can show it again.
import { create } from "zustand";
import { Dialog, primaryBtn } from "../macros/parts";

const KEY = "macro-tool:first-run-seen";

export const useFirstRun = create<{ open: boolean; show: () => void; done: () => void }>((set) => ({
  open: localStorage.getItem(KEY) === null,
  show: () => set({ open: true }),
  done: () => {
    localStorage.setItem(KEY, "1");
    set({ open: false });
  },
}));

export function FirstRun() {
  const { open, done } = useFirstRun();
  if (!open) return null;
  return (
    <Dialog label="Before you start" onClose={done}>
      <div className="flex items-center gap-5 border-y border-border py-5">
        <kbd className="flex-none rounded-[6px] border-[1.5px] border-b-4 border-ink bg-surface px-3 py-2.5 font-pixel text-[32px] leading-none">
          Pause
        </kbd>
        <p className="m-0 text-[15px] leading-snug">
          <b className="font-semibold">Pause stops every macro, right away.</b> It works in any window, and no macro can
          change it.
        </p>
      </div>
      <p className="m-0 text-[15px] leading-snug">
        <b className="font-semibold">Macros in online games can get your account banned.</b> Many games forbid them in
        their rules. Use macros where that's allowed: this app doesn't hide from anti-cheat.
      </p>
      <p className="m-0 text-[15px] leading-snug text-muted">
        Macros a friend sends you never run until you look at them and install them.
      </p>
      <div className="flex justify-end pt-1">
        <button type="button" autoFocus onClick={done} className={primaryBtn}>
          Got it
        </button>
      </div>
    </Dialog>
  );
}
