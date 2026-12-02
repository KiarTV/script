// Macros page (ADR 0006): the list on the left, the keyboard with each hotkey's macro on
// the right, like the assignments view of Logitech's keyboard software. Tokens from the
// mockup (docs/design/macros-studio-mockup.html).
import { useState } from "react";
import { useMacros } from "./store";
import { sentence } from "./sentence";
import { Switch } from "./parts";
import { KeyboardMap } from "./KeyboardMap";
import type { Macro } from "./types";

export function MacroList() {
  const macros = useMacros((s) => s.macros);
  const running = useMacros((s) => s.running);
  const lastError = useMacros((s) => s.lastError);
  const { create, stopAll, open } = useMacros.getState();
  const [hot, setHot] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = macros.filter(
    (m) => m.name.toLowerCase().includes(q) || (m.trigger.kind === "hotkey" && m.trigger.keys.toLowerCase().includes(q)),
  );

  const names = macros.filter((m) => running.includes(m.id)).map((m) => m.name);
  const runningLabel =
    names.length === 0
      ? "Nothing is running."
      : names.length <= 2
        ? `${names.join(" and ")} ${names.length === 1 ? "is" : "are"} running.`
        : `${names.length} macros are running.`;

  return (
    <main className="mx-auto box-border flex w-full max-w-[1600px] flex-1 flex-wrap items-start gap-8 px-8 pt-6 pb-8">
      <section
        aria-label="Your macros"
        className="box-border flex min-w-0 flex-[1_1_340px] flex-col gap-4 rounded-2xl border border-border bg-surface p-5 sm:max-w-[400px] lg:sticky lg:top-6 lg:h-[calc(100vh-60px-56px)]"
      >
        <h1 className="m-0 font-heading text-[28px] leading-none font-extrabold tracking-[-0.02em]">Macros</h1>
        <button
          type="button"
          onClick={() => void create()}
          className="min-h-11 flex-none cursor-pointer rounded-[10px] border-none bg-lens px-[18px] font-ui text-[15px] font-bold text-surface"
        >
          Write a new macro
        </button>
        {macros.length === 0 ? (
          <p className="m-0 py-6 text-center text-[15px] text-muted">
            No macros yet. Write one and its hotkey lights up on the keyboard.
          </p>
        ) : (
          <>
            <label className="flex min-h-11 flex-none items-center gap-2.5 border-b-2 border-border text-muted focus-within:border-lens">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-4-4" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search macros"
                placeholder="Search macros"
                className="min-w-0 flex-1 border-none bg-transparent font-ui text-[15px] text-ink outline-none placeholder:text-muted"
              />
            </label>
            {shown.length === 0 ? (
              <p className="m-0 py-4 text-[15px] text-muted">No macro matches “{query.trim()}”.</p>
            ) : (
              <ul className="m-0 -mx-2 flex min-h-0 list-none flex-col divide-y divide-border overflow-y-auto p-0">
                {shown.map((m) => (
                  <MacroRow
                    key={m.id}
                    m={m}
                    isRunning={running.includes(m.id)}
                    isHot={hot === m.id}
                    setHot={setHot}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section aria-label="Keyboard" className="flex min-w-0 flex-[999_1_560px] flex-col gap-5 lg:min-h-[calc(100vh-60px-56px)]">
        <div className="flex flex-wrap items-center justify-end gap-4">
          <p className="m-0 mr-auto text-sm text-muted" role="status">
            {runningLabel}
          </p>
          <button
            type="button"
            onClick={() => void stopAll()}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] border-2 border-ink bg-ink px-4 font-heading text-[15px] font-bold text-surface"
          >
            Stop all macros
            <kbd className="rounded-[5px] bg-surface px-[7px] py-0.5 font-mono text-xs text-ink">Pause</kbd>
          </button>
        </div>
        {lastError && (
          <p role="alert" className="m-0 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold text-lens-ink">
            {macros.find((m) => m.id === lastError.id)?.name ?? "A macro"} stopped: {lastError.message}
          </p>
        )}
        <div className="flex flex-1 items-center py-4">
          <KeyboardMap macros={macros} running={running} hot={hot} setHot={setHot} onOpen={open} />
        </div>
        <p className="m-0 text-[13px] text-muted">
          Macros in online games can break the game's rules and get accounts banned.
        </p>
      </section>
    </main>
  );
}

function MacroRow({
  m,
  isRunning,
  isHot,
  setHot,
}: {
  m: Macro;
  isRunning: boolean;
  isHot: boolean;
  setHot: (id: string | null) => void;
}) {
  const { open, setEnabled } = useMacros.getState();
  return (
    <li
      onMouseEnter={() => setHot(m.id)}
      onMouseLeave={() => setHot(null)}
      className={`flex min-h-11 items-center gap-3 px-2 ${isHot ? "bg-ground" : ""}`}
    >
      <span
        aria-hidden="true"
        className={`size-3 flex-none rounded-[3px] ${m.enabled ? "bg-lens" : "bg-off"} ${isRunning ? "live-dot" : ""}`}
      />
      <button
        type="button"
        onClick={() => open(m.id)}
        onFocus={() => setHot(m.id)}
        onBlur={() => setHot(null)}
        aria-label={`Edit ${m.name}`}
        title={sentence(m)
          .map((p) => p.t)
          .join("")}
        className={`min-w-0 flex-1 cursor-pointer truncate border-none bg-transparent p-0 text-left font-ui text-[15px] font-bold ${
          m.enabled ? "text-ink" : "text-muted"
        }`}
      >
        {m.name}
      </button>
      <span className="flex-none font-mono text-[13px] text-muted">
        {m.trigger.kind === "hotkey" ? m.trigger.keys : "Always on"}
      </span>
      <Switch small quiet on={m.enabled} label={m.name} onToggle={() => void setEnabled(m.id, !m.enabled)} />
    </li>
  );
}
