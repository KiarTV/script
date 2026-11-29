// The settings panel under the step cards: one for the trigger, one for a DO step.
import type { Action, ActionName, HotkeyMode, Macro, Step } from "../types";

export function TriggerSettings({ draft, update }: { draft: Macro; update: (p: Partial<Macro>) => void }) {
  const t = draft.trigger;
  return (
    <>
      <Heading type="HOTKEY" title="Step 1 · Hotkey" />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-x-7 gap-y-[18px]">
        {t.kind === "hotkey" && (
          <>
            <Field label="Hotkey">
              <TextInput
                label="Hotkey"
                value={t.keys}
                placeholder="Ctrl+Alt+C"
                onChange={(keys) => update({ trigger: { ...t, keys } })}
              />
            </Field>
            <Field label="Mode">
              <Pills<HotkeyMode>
                value={t.mode}
                options={[
                  { value: "toggle", label: "Toggle" },
                  { value: "hold", label: "Hold" },
                  { value: "once", label: "Once" },
                ]}
                onPick={(mode) => update({ trigger: { ...t, mode } })}
              />
            </Field>
          </>
        )}
        <Field label="Only in window (program name, empty = any window)">
          <TextInput
            label="Only in window"
            value={draft.window?.value ?? ""}
            placeholder="RobloxPlayerBeta.exe"
            onChange={(v) => update({ window: v.trim() ? { match: "process", value: v.trim() } : null })}
          />
        </Field>
        <Field label="Repeat every (ms, empty = run once)">
          <TextInput
            label="Repeat every"
            value={draft.loop ? String(draft.loop.every_ms) : ""}
            placeholder="80"
            onChange={(v) => {
              const n = Number.parseInt(v, 10);
              update({ loop: Number.isFinite(n) && n > 0 ? { every_ms: n } : null });
            }}
          />
        </Field>
      </div>
    </>
  );
}

export const ACTIONS: { name: ActionName; label: string }[] = [
  { name: "left_click", label: "Left click" },
  { name: "right_click", label: "Right click" },
  { name: "press_key", label: "Press a key" },
  { name: "type_text", label: "Type text" },
  { name: "run_macro", label: "Run a macro" },
];

const DEFAULTS: Record<ActionName, Action> = {
  left_click: { action: "left_click" },
  right_click: { action: "right_click" },
  press_key: { action: "press_key", key: "E" },
  type_text: { action: "type_text", text: "" },
  run_macro: { action: "run_macro", name: "" },
};

export function StepSettings(props: { num: number; step: Step; onChange: (s: Step) => void; onRemove: () => void }) {
  const { step } = props;
  return (
    <>
      <Heading type="DO" title={`Step ${props.num} · Do`} />
      {step.kind === "do" ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-x-7 gap-y-[18px]">
          <Field label="Action">
            <Pills<ActionName>
              value={step.action}
              options={ACTIONS.map((a) => ({ value: a.name, label: a.label }))}
              onPick={(name) => props.onChange({ kind: "do", ...DEFAULTS[name] })}
            />
          </Field>
          {step.action === "press_key" && (
            <Field label="Key">
              <TextInput label="Key" value={step.key} placeholder="E" onChange={(key) => props.onChange({ ...step, key })} />
            </Field>
          )}
          {step.action === "type_text" && (
            <Field label="Text">
              <TextInput label="Text" value={step.text} onChange={(text) => props.onChange({ ...step, text })} />
            </Field>
          )}
          {step.action === "run_macro" && (
            <Field label="Macro to run (its name)">
              <TextInput label="Macro to run" value={step.name} onChange={(name) => props.onChange({ ...step, name })} />
            </Field>
          )}
        </div>
      ) : (
        <p className="m-0 text-sm text-muted">This step needs a newer version of Macro tool.</p>
      )}
      <button
        type="button"
        onClick={props.onRemove}
        className="min-h-10 cursor-pointer self-start rounded-[10px] border border-off bg-surface px-3.5 font-ui text-[13px] font-bold text-ink"
      >
        Remove step
      </button>
    </>
  );
}

function Heading({ type, title }: { type: string; title: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="rounded border border-ink bg-step-do px-2 py-[3px] font-mono text-[11px] text-surface">{type}</span>
      <h3 className="m-0 font-heading text-xl font-bold">{title}</h3>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-bold text-muted">{label}</span>
      {children}
    </div>
  );
}

function TextInput(props: { label: string; value: string; placeholder?: string; onChange: (v: string) => void }) {
  return (
    <input
      type="text"
      aria-label={props.label}
      value={props.value}
      placeholder={props.placeholder}
      onChange={(e) => props.onChange(e.target.value)}
      className="box-border min-h-11 rounded-[10px] border-2 border-off bg-surface px-3 font-mono text-sm text-ink"
    />
  );
}

function Pills<V extends string>(props: { value: V; options: { value: V; label: string }[]; onPick: (v: V) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {props.options.map((o) => {
        const on = o.value === props.value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => props.onPick(o.value)}
            aria-pressed={on}
            className={`min-h-10 cursor-pointer rounded-full border-2 px-3 font-ui text-[13px] font-bold ${on ? "border-ink bg-ink text-surface" : "border-off bg-surface text-ink"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
