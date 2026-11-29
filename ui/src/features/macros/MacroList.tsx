// List view from docs/design/macros-studio-mockup.html.
import { useMacros } from "./store";
import { sentence, stepCount, triggerLabel, windowLabel } from "./sentence";
import { Chip, Sentence, Switch } from "./parts";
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
      <section aria-label="Your macros" className="flex min-w-0 flex-[999_1_600px] flex-col gap-[18px]">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="m-0 font-heading text-[44px] leading-none font-extrabold tracking-[-0.02em]">Macros</h1>
            <p className="m-0 text-base text-muted">Click a macro to open it in the editor.</p>
          </div>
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
            <p className="m-0 mt-2 text-[15px] text-muted">
              Write one and it shows up here as a sentence you can read.
            </p>
          </div>
        ) : (
          macros.map((m) => <MacroCard key={m.id} m={m} isRunning={running.includes(m.id)} />)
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
        <Legend />
        <p className="m-0 text-[13px] text-muted">
          Macros in online games can break the game's rules and get accounts banned.
        </p>
      </aside>
    </main>
  );
}

function MacroCard({ m, isRunning }: { m: Macro; isRunning: boolean }) {
  const { open, setEnabled } = useMacros.getState();
  return (
    <article className="flex flex-col gap-3 rounded-2xl border-2 border-border bg-surface px-[22px] py-[18px]">
      <div className="flex items-start gap-5">
        <button
          type="button"
          onClick={() => open(m.id)}
          aria-label={`Edit ${m.name}`}
          className={`min-w-0 flex-1 cursor-pointer border-none bg-transparent p-0 text-left font-heading text-[23px] leading-[1.55] font-semibold ${m.enabled ? "text-ink" : "text-muted"}`}
        >
          <Sentence parts={sentence(m)} />
        </button>
        <Switch on={m.enabled} label={m.name} onToggle={() => void setEnabled(m.id, !m.enabled)} />
      </div>
      <div className="flex flex-wrap items-center gap-2.5 text-[13px] text-muted">
        {isRunning && (
          <span className="inline-flex items-center gap-2 font-bold text-lens-ink">
            <span className="live-dot size-2 rounded-full bg-lens" />
            Running
          </span>
        )}
        <Chip>{windowLabel(m)}</Chip>
        <Chip>{triggerLabel(m)}</Chip>
        <Chip>{stepCount(m)}</Chip>
      </div>
    </article>
  );
}

function Legend() {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-[18px] text-sm">
      <h2 className="m-0 font-heading text-[17px] font-bold">How to read a macro</h2>
      <div className="flex items-center gap-2.5">
        <span className="rounded-full border-2 border-lens bg-lens-soft px-2.5 py-px font-mono text-[13px] text-lens-ink">
          picture
        </span>
        a picture it looks for
      </div>
      <div className="flex items-center gap-2.5">
        <mark className="rounded bg-highlight px-1.5 font-bold text-ink">text</mark>
        text it reads off the screen
      </div>
      <div className="flex items-center gap-2.5">
        <span className="font-bold underline decoration-ink decoration-dotted decoration-2 underline-offset-[5px]">
          place
        </span>
        where on screen it looks
      </div>
      <div className="flex items-center gap-2.5">
        <kbd className="rounded-[5px] border-2 border-b-[3px] border-ink px-1.5 py-px font-mono text-[13px]">Key</kbd>a
        key you press
      </div>
    </div>
  );
}
