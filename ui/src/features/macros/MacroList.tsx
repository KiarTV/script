// List view from docs/design/macros-studio-mockup.html, compacted to one row per macro
// (ADR 0006): the full sentence is in the editor and the row's tooltip.
import { useMacros } from "./store";
import { sentence, stepCount, triggerLabel, windowLabel } from "./sentence";
import { Switch } from "./parts";
import type { Macro } from "./types";

export function MacroList() {
  const macros = useMacros((s) => s.macros);
  const running = useMacros((s) => s.running);
  const lastError = useMacros((s) => s.lastError);
  const { create, stopAll } = useMacros.getState();

  const runningLabel =
    running.length === 0
      ? "Nothing is running."
      : running.length === 1
        ? "1 macro is running."
        : `${running.length} macros are running.`;

  return (
    <main className="mx-auto box-border flex w-full max-w-[1440px] flex-1 flex-wrap items-start gap-8 px-10 pt-8 pb-9">
      <section aria-label="Your macros" className="flex min-w-0 flex-[999_1_600px] flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="m-0 font-heading text-[28px] leading-none font-extrabold tracking-[-0.02em]">Macros</h1>
          <button
            type="button"
            onClick={() => void create()}
            className="min-h-11 cursor-pointer rounded-[10px] border-none bg-lens px-[18px] font-ui text-[15px] font-bold text-surface"
          >
            Write a new macro
          </button>
        </header>

        {macros.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-off bg-surface px-[22px] py-10 text-center">
            <p className="m-0 font-heading text-[23px] font-semibold">No macros yet.</p>
            <p className="m-0 mt-2 text-[15px] text-muted">Write one and it shows up here.</p>
          </div>
        ) : (
          <ul className="m-0 list-none divide-y divide-border overflow-hidden rounded-2xl border-2 border-border bg-surface p-0">
            {macros.map((m) => (
              <MacroRow key={m.id} m={m} isRunning={running.includes(m.id)} />
            ))}
          </ul>
        )}
      </section>

      <aside aria-label="Controls" className="flex min-w-0 flex-[1_1_260px] flex-col gap-4">
        <button
          type="button"
          onClick={() => void stopAll()}
          className="flex min-h-[60px] cursor-pointer items-center justify-center gap-3 rounded-[14px] border-2 border-ink bg-ink font-heading text-[19px] font-bold text-surface"
        >
          Stop all macros
          <kbd className="rounded-[5px] bg-surface px-[7px] py-0.5 font-mono text-xs text-ink">Pause</kbd>
        </button>
        <p className="m-0 text-sm text-muted" role="status">
          {runningLabel}
        </p>
        {lastError && (
          <p role="alert" className="m-0 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold text-lens-ink">
            {macros.find((m) => m.id === lastError.id)?.name ?? "A macro"} stopped: {lastError.message}
          </p>
        )}
        <p className="m-0 text-[13px] text-muted">
          Macros in online games can break the game's rules and get accounts banned.
        </p>
      </aside>
    </main>
  );
}

function MacroRow({ m, isRunning }: { m: Macro; isRunning: boolean }) {
  const { open, setEnabled } = useMacros.getState();
  return (
    <li className="flex items-center gap-4 pr-[18px] hover:bg-ground">
      <button
        type="button"
        onClick={() => open(m.id)}
        aria-label={`Edit ${m.name}`}
        title={sentence(m)
          .map((p) => p.t)
          .join("")}
        className="flex min-h-[60px] min-w-0 flex-1 cursor-pointer flex-col justify-center gap-0.5 border-none bg-transparent py-2.5 pl-[18px] text-left font-ui"
      >
        <span className={`flex items-center gap-2 text-[15px] font-bold ${m.enabled ? "text-ink" : "text-muted"}`}>
          <span className={`size-2 flex-none rounded-full ${isRunning ? "live-dot bg-lens" : "bg-transparent"}`} />
          <span className="truncate">{m.name}</span>
          {isRunning && <span className="text-xs text-lens-ink">Running</span>}
        </span>
        <span className="truncate pl-4 text-[13px] text-muted">
          {[triggerLabel(m), windowLabel(m), stepCount(m)].join(" · ")}
        </span>
      </button>
      <Switch small on={m.enabled} label={m.name} onToggle={() => void setEnabled(m.id, !m.enabled)} />
    </li>
  );
}
