import { useEffect } from "react";
import { MacroList } from "./features/macros/MacroList";
import { MacroEditor } from "./features/macros/editor/MacroEditor";
import { useMacros } from "./features/macros/store";

export function App() {
  const open = useMacros((s) => s.macros.find((m) => m.id === s.openId));

  useEffect(() => {
    const { load, listen } = useMacros.getState();
    void load();
    const off = listen();
    return () => void off.then((f) => f());
  }, []);

  return (
    <div className="flex min-h-screen flex-col">
      <nav
        aria-label="Main"
        className="flex min-h-[60px] flex-wrap items-center gap-6 border-b border-border bg-surface px-10"
      >
        <span className="font-heading text-lg font-extrabold">Macro tool</span>
        <span
          aria-current="page"
          className="flex min-h-11 items-center rounded-lg bg-lens-soft px-3 text-[15px] font-bold text-lens-ink"
        >
          Macros
        </span>
      </nav>
      {open ? <MacroEditor key={open.id} saved={open} /> : <MacroList />}
    </div>
  );
}
