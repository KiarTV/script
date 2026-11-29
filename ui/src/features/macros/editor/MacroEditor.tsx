// Full-screen editor from docs/design/macros-studio-mockup.html (open view).
// Phase 1: a HOTKEY card (the trigger) and DO cards; the Code tab is read-only.
import { useEffect, useState } from "react";
import { api } from "../api";
import { useMacros } from "../store";
import { sentence, triggerLabel } from "../sentence";
import { Sentence, Switch } from "../parts";
import type { Action, ActionName, HotkeyMode, Macro, Step } from "../types";
import { ACTIONS, StepSettings, TriggerSettings } from "./Settings";

type Selected = "trigger" | number;

export function MacroEditor({ saved }: { saved: Macro }) {
  const macros = useMacros((s) => s.macros);
  const isRunning = useMacros((s) => s.running.includes(saved.id));
  const { open, save, remove, setEnabled, testRun } = useMacros.getState();

  const [draft, setDraft] = useState<Macro>(saved);
  const [sel, setSel] = useState<Selected>("trigger");
  const [tab, setTab] = useState<"steps" | "code">("steps");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [code, setCode] = useState("");

  useEffect(() => {
    if (tab !== "code") return;
    let live = true;
    void api.previewCode(draft).then((c) => live && setCode(c.trimEnd()));
    return () => {
      live = false;
    };
  }, [tab, draft]);

  const update = (patch: Partial<Macro>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setNotice(null);
  };
  const setStep = (i: number, step: Step) => update({ steps: draft.steps.map((s, j) => (j === i ? step : s)) });

  const doSave = async (): Promise<boolean> => {
    try {
      const m = await save(draft);
      setDraft(m);
      setNotice({ ok: true, text: "Changes saved." });
      return true;
    } catch (e) {
      setNotice({ ok: false, text: String(e) });
      return false;
    }
  };

  const doTestRun = async () => {
    if (await doSave()) {
      await testRun(draft.id);
      setNotice({ ok: true, text: "Test run started: the steps run once." });
    }
  };

  const addStep = () => {
    update({ steps: [...draft.steps, { kind: "do", action: "left_click" }] });
    setSel(draft.steps.length);
  };

  return (
    <div className="sheet flex flex-1 flex-wrap items-stretch bg-surface">
      <aside
        aria-label="All macros"
        className="box-border flex max-w-[280px] flex-[1_1_240px] flex-col gap-1.5 border-r border-border bg-ground px-3.5 py-5"
      >
        <button
          type="button"
          onClick={() => open(null)}
          className="mb-2.5 flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] border border-border bg-surface px-2.5 font-ui text-sm font-bold text-ink"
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
              className={`flex min-h-[58px] cursor-pointer flex-col gap-[3px] rounded-[10px] border-2 px-3 py-[9px] text-left font-ui text-ink ${current ? "border-ink bg-surface" : "border-transparent bg-transparent"}`}
            >
              <span className="flex items-center gap-2 text-sm font-bold">
                <span className={`size-2 flex-none rounded-full ${m.enabled ? "bg-lens" : "bg-[#A6B0C0]"}`} />
                {m.name}
              </span>
              <span className="text-xs text-muted">{triggerLabel(m)}</span>
            </button>
          );
        })}
      </aside>

      <section
        aria-label={`Edit ${draft.name}`}
        className="box-border flex min-w-0 flex-[999_1_640px] flex-col gap-5 px-9 pt-[26px] pb-9"
      >
        <div className="flex flex-wrap items-center gap-3">
          <input
            aria-label="Macro name"
            value={draft.name}
            onChange={(e) => update({ name: e.target.value })}
            className="field-sizing-content min-w-[4ch] rounded-lg border-2 border-transparent bg-transparent px-1 font-heading text-[30px] font-extrabold tracking-[-0.02em] text-ink hover:border-border"
          />
          <span className="rounded-full bg-chip px-2.5 py-1 text-[13px] text-muted">{triggerLabel(draft)}</span>
          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <Switch
              small
              on={saved.enabled}
              label={saved.name}
              onToggle={() => void setEnabled(saved.id, !saved.enabled)}
            />
            <button type="button" onClick={() => void doTestRun()} className={outlineBtn}>
              Test run
            </button>
            <button
              type="button"
              onClick={() => void doSave()}
              className="min-h-11 cursor-pointer rounded-[10px] border-2 border-lens bg-lens px-[18px] font-ui text-sm font-bold text-surface"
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

        <div role="group" aria-label="View" className="flex gap-1 self-start rounded-xl bg-chip p-1">
          {(["steps", "code"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={`min-h-10 cursor-pointer rounded-[9px] border-none px-[18px] font-ui text-sm font-bold text-ink ${tab === t ? "bg-surface shadow-[0_1px_3px_rgba(15,21,32,0.15)]" : "bg-transparent"}`}
            >
              {t === "steps" ? "Steps" : "Code"}
            </button>
          ))}
        </div>

        {tab === "steps" ? (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col">
              <div className="flex flex-wrap items-stretch gap-y-4">
                <StepCard
                  num={1}
                  type="HOTKEY"
                  title="Hotkey"
                  detail={draft.trigger.kind === "hotkey" ? `${modeWord(draft.trigger.mode)} · ${draft.trigger.keys}` : "Always on"}
                  selected={sel === "trigger"}
                  onPick={() => setSel("trigger")}
                />
                {draft.steps.map((s, i) => (
                  <div key={i} className="flex items-stretch">
                    <Arrow running={isRunning} />
                    <StepCard
                      num={i + 2}
                      type="DO"
                      title={s.kind === "do" ? actionTitle(s.action) : "Not supported yet"}
                      detail={s.kind === "do" ? actionDetail(s) : ""}
                      selected={sel === i}
                      onPick={() => setSel(i)}
                    />
                  </div>
                ))}
                <div aria-hidden="true" className="w-6" />
                <button
                  type="button"
                  onClick={addStep}
                  className="min-h-[120px] flex-[0_0_96px] cursor-pointer rounded-xl border-2 border-dashed border-[#A6B0C0] bg-transparent font-ui text-sm font-bold text-muted"
                >
                  Add step
                </button>
              </div>
              {draft.loop && !(draft.trigger.kind === "hotkey" && draft.trigger.mode === "once") && (
                <div className="mx-[70px] flex flex-col">
                  <div aria-hidden="true" className="h-[22px] rounded-b-[14px] border-2 border-t-0 border-dashed border-[#6B7487]" />
                  <span className="-mt-[11px] self-center bg-surface px-2.5 font-mono text-xs">
                    repeats every {draft.loop.every_ms} ms
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-[18px] rounded-2xl border border-border bg-[#FAFBFC] px-[22px] py-5">
              {sel === "trigger" ? (
                <TriggerSettings draft={draft} update={update} />
              ) : draft.steps[sel] ? (
                <StepSettings
                  num={sel + 2}
                  step={draft.steps[sel]}
                  onChange={(s) => setStep(sel, s)}
                  onRemove={() => {
                    update({ steps: draft.steps.filter((_, j) => j !== sel) });
                    setSel("trigger");
                  }}
                />
              ) : null}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-sm text-muted">
              Built from the steps. Editing the code by hand comes in a later version.
            </p>
            <div className="flex overflow-hidden rounded-[14px] bg-ink">
              <pre aria-hidden="true" className="m-0 py-4 pr-3 pl-[18px] text-right font-mono text-sm leading-[22px] text-[#6B7487] select-none">
                {code.split("\n").map((_, i) => i + 1).join("\n")}
              </pre>
              <pre
                aria-label={`Lua code for ${draft.name}`}
                className="m-0 min-h-[420px] min-w-0 flex-1 overflow-auto py-4 pr-[18px] pl-2 font-mono text-sm leading-[22px] whitespace-pre text-[#E7ECF5]"
              >
                {code}
              </pre>
            </div>
            <span className="text-[13px] text-muted">
              Lua · sandboxed: input, screen, pictures, text and lighting only. No files, network or other programs.
            </span>
          </div>
        )}

        {notice && (
          <div
            role={notice.ok ? "status" : "alert"}
            className="flex items-center gap-2.5 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold text-lens-ink"
          >
            {notice.text}
          </div>
        )}
      </section>
    </div>
  );
}

const outlineBtn =
  "min-h-11 cursor-pointer rounded-[10px] border-2 border-ink bg-surface px-4 font-ui text-sm font-bold text-ink";

const modeWord = (m: HotkeyMode) => ({ toggle: "Toggle", hold: "Hold", once: "Once" })[m];


const actionTitle = (name: ActionName) => ACTIONS.find((a) => a.name === name)?.label ?? name;

function actionDetail(a: Action): string {
  if (a.action === "press_key") return a.key;
  if (a.action === "type_text") return `“${a.text}”`;
  if (a.action === "run_macro") return a.name;
  return "wherever the mouse is";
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
  type: string;
  title: string;
  detail: string;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onPick}
      aria-pressed={props.selected}
      aria-label={`Step ${props.num}: ${props.title}`}
      className={`flex flex-[0_0_142px] cursor-pointer flex-col overflow-hidden rounded-xl border-2 bg-surface p-0 text-left font-ui text-ink ${props.selected ? "border-lens shadow-[0_0_0_4px_#C7D4FF]" : "border-ink shadow-[0_4px_0_rgba(15,21,32,0.08)]"}`}
    >
      <span className="box-border w-full border-b border-ink bg-step-do px-2.5 py-1.5 font-mono text-[11px] tracking-[0.03em] text-surface">
        {props.type}
      </span>
      <span className="box-border flex w-full flex-col gap-2 p-2.5">
        <span className="text-sm leading-tight font-bold">{props.title}</span>
        <span className="text-xs leading-snug text-muted">{props.detail}</span>
      </span>
    </button>
  );
}
