// Full-screen editor from docs/design/macros-studio-mockup.html (open view).
import { WindowControls } from "../../shell/WindowControls";
import { useEffect, useState } from "react";
import { api } from "../api";
import { useMacros } from "../store";
import { placeName, sentence, triggerLabel } from "../sentence";
import { Sentence, Switch } from "../parts";
import { keyLabel } from "../keyboard";
import type { HotkeyMode, Macro, Step } from "../types";
import { ACTIONS, NEW_STEPS, STEP_LOOK, StepSettings, TriggerSettings } from "./Settings";
import { CodeEditor, editCode, resetToSteps } from "./CodeEditor";

type Selected = "trigger" | number;

export function MacroEditor({ saved }: { saved: Macro }) {
  const macros = useMacros((s) => s.macros);
  const isRunning = useMacros((s) => s.running.includes(saved.id));
  const running = useMacros((s) => s.running);
  const lastError = useMacros((s) => (s.lastError?.id === saved.id ? s.lastError : null));
  const traces = useMacros((s) => s.traces[saved.id]);
  const notice = useMacros((s) => (s.notice?.id === saved.id ? s.notice.text : null));
  const { open, save, remove, setEnabled, testRun, replace } = useMacros.getState();

  const [draft, setDraft] = useState<Macro>(saved);
  const [sel, setSel] = useState<Selected>("trigger");
  const [tab, setTab] = useState<"steps" | "code">("steps");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [adding, setAdding] = useState(false);
  const [generated, setGenerated] = useState("");
  const [tested, setTested] = useState(false);

  useEffect(() => {
    if (tab !== "code" || draft.code_manual) return;
    let live = true;
    void api.previewCode(draft).then((c) => live && setGenerated(c.trimEnd()));
    return () => {
      live = false;
    };
  }, [tab, draft]);

  const update = (patch: Partial<Macro>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setStatus(null);
  };
  const setStep = (i: number, step: Step) => update({ steps: draft.steps.map((s, j) => (j === i ? step : s)) });
  const onMacro = (m: Macro) => {
    replace(m);
    setDraft((d) => ({ ...d, assets: m.assets, asset_info: m.asset_info }));
  };

  const doSave = async (): Promise<boolean> => {
    try {
      const m = await save(draft);
      setDraft(m);
      setStatus({ ok: true, text: "Changes saved." });
      return true;
    } catch (e) {
      setStatus({ ok: false, text: String(e) });
      return false;
    }
  };

  const doTestRun = async () => {
    if (await doSave()) {
      setTested(true);
      await testRun(draft.id);
      setStatus(null);
    }
  };

  const addStep = (step: Step) => {
    update({ steps: [...draft.steps, step] });
    setSel(draft.steps.length);
    setAdding(false);
  };

  const repeats = draft.loop && !(draft.trigger.kind === "hotkey" && draft.trigger.mode === "once");

  return (
    <div className="sheet flex min-w-0 flex-1 flex-wrap items-stretch overflow-y-auto bg-surface">
      <aside
        aria-label="All macros"
        className="box-border flex max-w-[280px] flex-[1_1_240px] flex-col gap-1.5 border-r border-border bg-ground px-3.5 py-5"
      >
        <button
          type="button"
          onClick={() => open(null)}
          className="mb-2.5 flex min-h-11 cursor-pointer items-center gap-2 rounded-[6px] border border-border bg-surface px-2.5 font-ui text-sm font-semibold text-ink"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          All macros
        </button>
        {macros.map((m) => {
          const current = m.id === saved.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => open(m.id)}
              aria-pressed={current}
              className={`flex min-h-[58px] cursor-pointer flex-col gap-[3px] rounded-[6px] border-2 px-3 py-[9px] text-left font-ui text-ink ${current ? "border-ink bg-surface" : "border-transparent bg-transparent"}`}
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                <span
                  aria-hidden="true"
                  className={`box-border size-2.5 flex-none ${
                    running.includes(m.id) ? "live-dot bg-hot" : m.enabled ? "bg-ink" : "border-2 border-muted"
                  }`}
                />
                {m.name}
              </span>
              <span className="text-xs text-muted">
                {m.enabled ? "On" : "Off"} · {triggerLabel(m)}
              </span>
            </button>
          );
        })}
      </aside>

      <section
        aria-label={`Edit ${draft.name}`}
        className="box-border flex min-w-0 flex-[999_1_640px] flex-col gap-5 pt-5 pr-8 pb-9 pl-9"
      >
        <div className="flex flex-col gap-3">
        <div data-tauri-drag-region className="flex items-start gap-3">
        <div data-tauri-drag-region className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          <input
            aria-label="Macro name"
            value={draft.name}
            onChange={(e) => update({ name: e.target.value })}
            className="field-sizing-content min-w-[4ch] rounded-[6px] border-[1.5px] border-transparent bg-transparent px-1 font-heading text-[30px] font-bold tracking-[-0.02em] text-ink hover:border-border focus:border-ink"
          />
          <span className="rounded-full bg-chip px-2.5 py-1 text-[13px] text-muted">{triggerLabel(draft)}</span>
        </div>
        <WindowControls />
        </div>
        {/* Its own row, right edge under the window's ×. */}
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {/* Hotkey macros are on while they sit on a key (ADR 0008); only the rest switch. */}
            {saved.trigger.kind !== "hotkey" && (
              <Switch small on={saved.enabled} label={saved.name} onToggle={() => void setEnabled(saved.id, !saved.enabled)} />
            )}
            <button type="button" onClick={() => void doTestRun()} className={outlineBtn}>
              Test run
            </button>
            <button
              type="button"
              onClick={() => void doSave()}
              className="min-h-11 cursor-pointer rounded-[6px] border-2 border-ink bg-ink px-[18px] font-ui text-sm font-semibold text-surface disabled:border-off disabled:bg-off disabled:text-muted"
            >
              Save changes
            </button>
            <button
              type="button"
              onClick={() => (confirmDelete ? void remove(saved.id) : setConfirmDelete(true))}
              onBlur={() => setConfirmDelete(false)}
              className={outlineBtn}
            >
              {confirmDelete ? "Click again to delete" : "Delete"}
            </button>
          </div>
        </div>

        <p className="m-0 font-heading text-lg leading-[1.6] font-semibold text-ink">
          <Sentence parts={sentence(draft)} keySize="text-sm" />
        </p>

        <div role="group" aria-label="View" className="flex gap-1 self-start rounded-[6px] bg-chip p-1">
          {(["steps", "code"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={`min-h-11 cursor-pointer rounded-[4px] border-none px-[18px] font-ui text-sm font-semibold text-ink ${tab === t ? "bg-surface shadow-[0_1px_3px_color-mix(in_srgb,var(--color-shade)_15%,transparent)]" : "bg-transparent"}`}
            >
              {t === "steps" ? "Steps" : "Code"}
            </button>
          ))}
        </div>

        {tab === "steps" && draft.code_manual && (
          <div className="flex flex-col gap-3">
            <ManualBanner onReset={() => update(resetToSteps(draft))} />
            <div className="flex">
              <StepCard num={1} kind="luau" title="Edited by hand" detail="Open the Code tab to change it." selected onPick={() => setTab("code")} />
            </div>
          </div>
        )}

        {tab === "steps" && !draft.code_manual && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col">
              <div className="flex flex-wrap items-stretch gap-y-4">
                <StepCard
                  num={1}
                  kind="hotkey"
                  title="Hotkey"
                  detail={draft.trigger.kind === "hotkey" ? `${modeWord(draft.trigger.mode)} · ${keyLabel(draft.trigger.keys)}` : "Always on"}
                  selected={sel === "trigger"}
                  onPick={() => setSel("trigger")}
                />
                {draft.steps.map((s, i) => (
                  <div key={i} className="flex items-stretch">
                    <Arrow running={isRunning} />
                    <StepCard
                      num={i + 2}
                      kind={s.kind}
                      title={cardTitle(s)}
                      detail={cardDetail(s)}
                      selected={sel === i}
                      onPick={() => setSel(i)}
                    />
                  </div>
                ))}
                <div aria-hidden="true" className="w-6" />
                <div
                  className="relative flex"
                  onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
                  onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setAdding(false)}
                >
                  <button
                    type="button"
                    onClick={() => setAdding((a) => !a)}
                    aria-expanded={adding}
                    className="min-h-[120px] w-24 cursor-pointer rounded-[6px] border-2 border-dashed border-off bg-transparent font-ui text-sm font-semibold text-muted"
                  >
                    Add step
                  </button>
                  {adding && (
                    <div
                      role="group"
                      aria-label="Step types"
                      className="absolute top-full left-0 z-10 mt-2 flex w-52 flex-col gap-1 rounded-[6px] border border-border bg-surface p-2 shadow-[0_8px_24px_color-mix(in_srgb,var(--color-shade)_15%,transparent)]"
                    >
                      {NEW_STEPS.map((n) => (
                        <button
                          key={n.kind}
                          type="button"
                          onClick={() => addStep(n.make())}
                          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[6px] border-none bg-transparent px-2 text-left font-ui text-sm text-ink hover:bg-chip"
                        >
                          <span className="size-3 rounded-sm border" style={{ background: STEP_LOOK[n.kind].head, borderColor: STEP_LOOK[n.kind].line }} />
                          {n.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {repeats && (
                <div className="mx-[70px] flex flex-col">
                  <div aria-hidden="true" className="h-[22px] rounded-b-[14px] border-2 border-t-0 border-dashed border-muted" />
                  <span className="-mt-[11px] self-center bg-surface px-2.5 font-mono text-xs">repeats every {draft.loop?.every_ms} ms</span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-[18px] border-t border-ink pt-6">
              {sel === "trigger" ? (
                <TriggerSettings draft={draft} update={update} />
              ) : draft.steps[sel] ? (
                <StepSettings
                  num={sel + 2}
                  step={draft.steps[sel]}
                  draft={draft}
                  onMacro={onMacro}
                  onChange={(s) => setStep(sel, s)}
                  onRemove={() => {
                    update({ steps: draft.steps.filter((_, j) => j !== sel) });
                    setSel("trigger");
                  }}
                />
              ) : null}
            </div>
          </div>
        )}

        {tab === "code" && (
          <div className="flex flex-col gap-3">
            {draft.code_manual ? (
              <ManualBanner onReset={() => update(resetToSteps(draft))} />
            ) : (
              <p className="m-0 text-sm text-muted">
                Built from the steps. Edit it to take full control; your steps then stay as they are.
              </p>
            )}
            {lastError?.line && (
              <p role="alert" className="m-0 rounded-[6px] bg-danger-soft px-4 py-2 font-mono text-sm font-semibold text-danger">
                Line {lastError.line}: {lastError.message}
              </p>
            )}
            <CodeEditor
              label={`Lua code for ${draft.name}`}
              value={draft.code_manual ? (draft.code ?? "") : generated}
              errorLine={lastError?.line ?? null}
              onChange={(text) => setDraft((d) => editCode(d, text))}
            />
            <span className="text-[13px] text-muted">
              Lua · sandboxed: input, screen, pictures, text and lighting only. No files, network or other programs.
            </span>
          </div>
        )}

        {tested && (traces?.length || lastError) && !isRunning ? (
          <div role="status" className="flex flex-col gap-1 rounded-[6px] bg-lens-soft px-4 py-3 text-sm text-lens-ink">
            <span className="font-semibold">{lastError ? "Test run stopped" : "Test run finished"}</span>
            {(traces ?? []).map((t, i) => (
              <span key={i}>{t}</span>
            ))}
            {lastError && (
              <span className="font-semibold">
                {lastError.line ? `Line ${lastError.line}: ` : ""}
                {lastError.message}
              </span>
            )}
          </div>
        ) : null}
        {status && (
          <div
            role={status.ok ? "status" : "alert"}
            className={`rounded-[6px] px-4 py-3 text-sm font-semibold ${status.ok ? "bg-lens-soft text-lens-ink" : "bg-danger-soft text-danger"}`}
          >
            {status.text}
          </div>
        )}
        {notice && (
          <div role="status" className="stay-light rounded-[6px] bg-highlight px-4 py-3 text-sm font-semibold text-ink">
            {notice}
          </div>
        )}
      </section>
    </div>
  );
}

function ManualBanner({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
      <span>You edited this code by hand, so changes to the steps won't overwrite it.</span>
      <button
        type="button"
        onClick={onReset}
        className="min-h-11 cursor-pointer rounded-[6px] border border-off bg-surface px-3.5 font-ui text-[13px] font-semibold text-ink"
      >
        Reset to steps
      </button>
    </div>
  );
}

const outlineBtn = "min-h-11 cursor-pointer rounded-[6px] border-2 border-ink bg-surface px-4 font-ui text-sm font-semibold text-ink";

const modeWord = (m: HotkeyMode) => ({ toggle: "Toggle", hold: "Hold", once: "Once" })[m];

function cardTitle(s: Step): string {
  switch (s.kind) {
    case "watch_area":
      return "Watch an area";
    case "find_image":
      return s.wait_ms > 0 ? "Wait for a picture" : "Find a picture";
    case "read_text":
      return s.wait_ms > 0 ? "Wait for text" : "Read text";
    case "wait":
      return "Wait";
    case "do":
      return ACTIONS.find((a) => a.name === s.action)?.label ?? s.action;
    case "luau":
      return "Code";
    default:
      return "Not supported yet";
  }
}

function doDetail(s: Extract<Step, { kind: "do" }>): string {
  switch (s.action) {
    case "press_key":
      return s.key;
    case "type_text":
      return `“${s.text}”`;
    case "run_macro":
      return s.name;
    case "hold_click":
      return `${s.ms} ms`;
    case "click_match":
      return "the found picture";
    case "click_at":
      return "a set spot";
    default:
      return "wherever the mouse is";
  }
}

function cardDetail(s: Step): string {
  switch (s.kind) {
    case "watch_area":
      return placeName(s.area);
    case "find_image":
      return `${s.template || "no picture yet"} · ${Math.round(s.similarity * 100)}%`;
    case "read_text":
      return `“${s.look_for}” · ${s.match}`;
    case "wait":
      return `${s.ms} ms`;
    case "do":
      return s.times > 1 ? `${doDetail(s)} · ${s.times}×` : doDetail(s);
    case "luau":
      return `${s.code.split("\n").length} lines`;
    default:
      return "";
  }
}

function Arrow({ running }: { running: boolean }) {
  return (
    <div aria-hidden="true" className="flex w-6 items-center">
      <div className={`h-0.5 w-full ${running ? "flow" : "bg-off"}`} />
    </div>
  );
}

function StepCard(props: {
  num: number;
  kind: keyof typeof STEP_LOOK;
  title: string;
  detail: string;
  selected: boolean;
  onPick: () => void;
}) {
  const look = STEP_LOOK[props.kind];
  return (
    <button
      type="button"
      onClick={props.onPick}
      aria-pressed={props.selected}
      aria-label={`Step ${props.num}: ${props.title}`}
      className={`flex flex-[0_0_142px] cursor-pointer flex-col overflow-hidden rounded-[6px] border-2 bg-surface p-0 text-left font-ui text-ink ${props.selected ? "border-[3px] border-ink" : "border-border hover:border-ink"}`}
    >
      <span
        className="box-border w-full border-b px-2.5 py-1.5 text-sm leading-tight font-semibold"
        style={{ background: look.head, color: look.ink, borderColor: look.line }}
      >
        {props.title}
      </span>
      <span className="box-border flex w-full flex-col gap-2 p-2.5">
        <span className="text-xs leading-snug break-words text-muted">{props.detail}</span>
      </span>
    </button>
  );
}
