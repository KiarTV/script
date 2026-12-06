// The settings panel under the step cards: the trigger, or the selected step.
import { useEffect, useState } from "react";
import { api } from "../api";
import { placeName } from "../sentence";
import { Pill, Pills } from "../parts";
import type { Action, ActionName, Area, ClickAt, ClickStep, DoStep, HotkeyMode, IfMissing, Macro, Preset, Step, StepKind } from "../types";
import { CaptureModal } from "./CaptureModal";
import { useBoardPrefs } from "../boardPrefs";
import { LookTest } from "./LookTest";
import { CodeEditor } from "./CodeEditor";

// Step colours (PLAN.md §7) as token references, so changing a token reaches the cards.
const ink = "var(--color-ink)";
const white = "var(--color-surface)";
export const STEP_LOOK: Record<StepKind | "hotkey", { label: string; head: string; ink: string; line: string }> = {
  hotkey: { label: "HOTKEY", head: ink, ink: white, line: ink },
  watch_area: { label: "WATCH AREA", head: "var(--color-step-watch)", ink, line: "var(--color-off)" },
  find_image: { label: "FIND PICTURE", head: "var(--color-step-find)", ink: white, line: "var(--color-step-find)" },
  // The yellow head needs a darker edge to show on white.
  // Yellow is the same in both themes, so its text is always light-theme ink.
  read_text: { label: "READ TEXT", head: "var(--color-step-read)", ink: "var(--color-shade)", line: "color-mix(in srgb, var(--color-step-read) 80%, var(--color-ink))" },
  // Click and Do both act on the game, so they share the "act" colour; the title tells them apart.
  click: { label: "CLICK", head: "var(--color-step-do)", ink: white, line: "var(--color-step-do)" },
  do: { label: "DO", head: "var(--color-step-do)", ink: white, line: "var(--color-step-do)" },
  wait: { label: "WAIT", head: white, ink, line: "var(--color-border)" },
  luau: { label: "CODE", head: ink, ink: white, line: ink },
  // Flow, not an action: plain like a wait, with an ink edge so it stands out from one.
  repeat: { label: "REPEAT", head: white, ink, line: ink },
  unsupported: { label: "UNKNOWN", head: white, ink, line: "var(--color-border)" },
};

export const NEW_STEPS: { kind: StepKind; label: string; make: () => Step }[] = [
  { kind: "watch_area", label: "Watch an area", make: () => ({ kind: "watch_area", area: "whole_screen" }) },
  {
    kind: "find_image",
    label: "Find a picture",
    make: () => ({ kind: "find_image", template: "", similarity: 0.85, area: null, keep_looking: false, if_missing: "restart", if_found: "continue" }),
  },
  {
    kind: "read_text",
    label: "Read text",
    make: () => ({ kind: "read_text", area: null, look_for: "", match: "contains", keep_looking: false, if_missing: "restart", if_found: "continue" }),
  },
  // "If … then" (ADR 0026): a look-once step that jumps when it's there and carries on when not.
  {
    kind: "find_image",
    label: "If a picture shows…",
    make: () => ({ kind: "find_image", template: "", similarity: 0.85, area: null, keep_looking: false, if_missing: "continue", if_found: "go_to", found_go_to: 0 }),
  },
  {
    kind: "read_text",
    label: "If text shows…",
    make: () => ({ kind: "read_text", area: null, look_for: "", match: "contains", keep_looking: false, if_missing: "continue", if_found: "go_to", found_go_to: 0 }),
  },
  {
    kind: "click",
    label: "Click",
    make: () => ({ kind: "click", at: "mouse", x: 0.5, y: 0.5, button: "left", hold_ms: 0, times: 1, gap_ms: 0 }),
  },
  { kind: "do", label: "Press, type or run", make: () => ({ kind: "do", action: "press_key", key: "E", times: 1, gap_ms: 0 }) },
  { kind: "repeat", label: "Repeat", make: () => ({ kind: "repeat", go_to: 0, times: 2 }) },
  { kind: "wait", label: "Wait", make: () => ({ kind: "wait", ms: 500 }) },
  { kind: "luau", label: "Code", make: () => ({ kind: "luau", code: "-- your Lua here\n" }) },
];

export const ACTIONS: { name: ActionName; label: string }[] = [
  { name: "press_key", label: "Press a key" },
  { name: "type_text", label: "Type text" },
  { name: "run_macro", label: "Run a macro" },
];

const CLICK_AT: { value: ClickAt; label: string }[] = [
  { value: "mouse", label: "Wherever the mouse is" },
  { value: "picture", label: "The found picture" },
  { value: "spot", label: "A set spot" },
];

const DEFAULTS: Record<ActionName, Action> = {
  press_key: { action: "press_key", key: "E" },
  type_text: { action: "type_text", text: "", as_text: false },
  run_macro: { action: "run_macro", name: "" },
};

const PRESETS: { value: Preset; label: string }[] = [
  { value: "middle", label: "Middle" },
  { value: "top_left", label: "Top left" },
  { value: "top_right", label: "Top right" },
  { value: "bottom_right", label: "Bottom right" },
  { value: "whole_screen", label: "Whole window" },
];

const IF_MISSING: { value: IfMissing; label: string }[] = [
  { value: "restart", label: "Start over" },
  { value: "stop", label: "Stop the macro" },
  { value: "continue", label: "Carry on" },
];
const IF_FOUND: { value: IfMissing; label: string }[] = [
  { value: "continue", label: "Carry on" },
  { value: "stop", label: "Stop the macro" },
  { value: "restart", label: "Start over" },
];
const GO_TO = { value: "go_to" as const, label: "Go to a step" };


const num = (v: string, fallback = 0) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export function TriggerSettings({ draft, update }: { draft: Macro; update: (p: Partial<Macro>) => void }) {
  const t = draft.trigger;
  const runColor = useBoardPrefs((s) => s.runColor);
  return (
    <>
      <Heading kind="hotkey" title="Step 1 · Hotkey" />
      <Grid>
        {t.kind === "hotkey" && (
          <>
            <Field label="Hotkey">
              <TextInput label="Hotkey" value={t.keys} placeholder="Ctrl+Alt+C" onChange={(keys) => update({ trigger: { ...t, keys } })} />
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
              <p className="m-0 text-[13px] leading-snug text-muted">
                {t.mode === "once"
                  ? "Runs the steps once per press."
                  : "Starts the steps again each time they end. For a pause, put a wait on the line after the last step."}
              </p>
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
        <Field label="Key colour while it runs">
          <div className="flex items-center gap-3">
            <input
              type="color"
              aria-label="Key colour while it runs"
              value={draft.light?.color ?? runColor}
              onChange={(e) => update({ light: { color: e.target.value } })}
              className="box-border min-h-11 w-14 cursor-pointer rounded-[6px] border-2 border-off bg-surface p-1"
            />
            {draft.light && (
              <button type="button" className={smallBtn} onClick={() => update({ light: null })}>
                Use the default
              </button>
            )}
          </div>
          <p className="m-0 text-[13px] leading-snug text-muted">
            Its key pulses in this colour on your keyboard. The default is in Settings. A G-key running on another M bank
            pulses yellow.
          </p>
        </Field>
      </Grid>
    </>
  );
}

interface StepProps {
  num: number;
  /** Every card's name ("3 · Click"), first first: where "Go to a step" can go (ADR 0026). */
  cards: string[];
  /** This card's place in `cards`. */
  self: number;
  step: Step;
  draft: Macro;
  onChange: (s: Step) => void;
  onRemove: () => void;
  /** The backend changed the macro (a picture was saved). */
  onMacro: (m: Macro) => void;
}

export function StepSettings(props: StepProps) {
  const { step } = props;
  const title = NEW_STEPS.find((n) => n.kind === step.kind)?.label ?? "Step";
  return (
    <>
      <Heading kind={step.kind} title={`Step ${props.num} · ${title}`} />
      {step.kind === "watch_area" && (
        <Grid>
          <Field label="Area">
            <AreaPicker area={step.area} draft={props.draft} onPick={(area) => props.onChange({ ...step, area: area ?? "whole_screen" })} />
          </Field>
        </Grid>
      )}
      {step.kind === "find_image" && <FindImageSettings {...props} step={step} />}
      {step.kind === "read_text" && (
        <>
          <Grid>
            <Field label="Area (empty = the watched area)">
              <AreaPicker area={step.area} draft={props.draft} allowWatched onPick={(area) => props.onChange({ ...step, area })} />
            </Field>
            <Field label="Look for">
              <TextInput label="Look for" value={step.look_for} placeholder="Caught!" onChange={(look_for) => props.onChange({ ...step, look_for })} />
            </Field>
            <Field label="Match">
              <Pills
                value={step.match}
                options={[
                  { value: "contains", label: "Contains" },
                  { value: "exactly", label: "Exactly" },
                ]}
                onPick={(match) => props.onChange({ ...step, match })}
              />
            </Field>
            <MissingFields step={step} cards={props.cards} self={props.self} onChange={(p) => props.onChange({ ...step, ...p })} />
          </Grid>
          <LookTest draft={props.draft} step={step} />
        </>
      )}
      {step.kind === "wait" && (
        <Grid>
          <Field label="Wait (ms)">
            <TextInput label="Wait" value={String(step.ms)} onChange={(v) => props.onChange({ ...step, ms: num(v) })} />
          </Field>
        </Grid>
      )}
      {step.kind === "click" && <ClickSettings {...props} step={step} />}
      {step.kind === "do" && <DoSettings {...props} step={step} />}
      {step.kind === "luau" && (
        <Field label="Lua code (runs in the sandbox, like the Code tab)">
          <CodeEditor label="Lua code" value={step.code} errorLine={null} minHeight="200px" onChange={(code) => props.onChange({ ...step, code })} />
          <span className="text-[13px] text-muted">Start typing for the functions you can use; rest the pointer on one for help.</span>
        </Field>
      )}
      {step.kind === "repeat" && <RepeatSettings {...props} step={step} />}
      {step.kind === "unsupported" && <p className="m-0 text-sm text-muted">This step needs a newer version of Macro tool.</p>}
      <div className="flex flex-wrap gap-2.5">
        <button type="button" onClick={props.onRemove} className={smallBtn}>
          Remove step
        </button>
        {/* Only this card becomes code; the rest stay steps (ADR 0029). Jumps need the loop around them. */}
        {step.kind !== "luau" && step.kind !== "unsupported" && !jumps(step) && (
          <button type="button" onClick={() => void api.stepCode(step).then((code) => props.onChange({ kind: "luau", code }))} className={smallBtn}>
            Turn into code
          </button>
        )}
      </div>
    </>
  );
}

function FindImageSettings(props: StepProps & { step: Extract<Step, { kind: "find_image" }> }) {
  const { step, draft } = props;
  const [capturing, setCapturing] = useState(false);
  const [thumb, setThumb] = useState<{ name: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasPicture = step.template !== "" && draft.assets.includes(step.template);

  useEffect(() => {
    if (!hasPicture) return;
    let live = true;
    api
      .templateUrl(draft.id, step.template)
      .then((url) => live && setThumb({ name: step.template, url }))
      .catch(() => live && setThumb(null));
    return () => {
      live = false;
    };
  }, [draft.id, step.template, hasPicture, draft.asset_info]);
  const thumbUrl = hasPicture && thumb?.name === step.template ? thumb.url : null;

  const upload = async (file: File) => {
    try {
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
      const m = await api.uploadTemplate(draft.id, file.name, bytes);
      props.onMacro(m);
      props.onChange({ ...step, template: file.name.endsWith(".png") ? file.name : `${file.name}.png` });
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3.5">
        {thumbUrl ? (
          <img src={thumbUrl} alt={step.template} className="max-h-16 max-w-40 rounded-[6px] border border-border bg-ground object-contain" />
        ) : (
          <span className="flex size-16 items-center justify-center rounded-[6px] bg-chip text-xs text-muted">No picture</span>
        )}
        <span className="font-mono text-sm">{step.template || "—"}</span>
        <button
          type="button"
          onClick={() => setCapturing(true)}
          className="min-h-11 cursor-pointer rounded-[6px] border-2 border-lens bg-surface px-3.5 font-ui text-sm font-semibold text-lens-ink"
        >
          Capture from screen
        </button>
        <label className="flex min-h-11 cursor-pointer items-center rounded-[6px] border border-off bg-surface px-3.5 font-ui text-sm text-ink focus-within:outline-3 focus-within:outline-lens">
          Upload picture
          <input
            type="file"
            accept="image/png"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="m-0 text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <Grid>
        <Field label="How similar it has to be">
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={50}
              max={100}
              aria-label="How similar it has to be"
              value={Math.round(step.similarity * 100)}
              onChange={(e) => props.onChange({ ...step, similarity: Number(e.target.value) / 100 })}
              className="flex-1 accent-lens"
            />
            <span className="min-w-11 font-mono text-sm">{Math.round(step.similarity * 100)}%</span>
          </div>
        </Field>
        <Field label="Area (empty = the watched area)">
          <AreaPicker area={step.area} draft={draft} allowWatched onPick={(area) => props.onChange({ ...step, area })} />
        </Field>
        <MissingFields step={step} cards={props.cards} self={props.self} onChange={(p) => props.onChange({ ...step, ...p })} />
      </Grid>
      <LookTest draft={props.draft} step={step} onSimilarity={(similarity) => props.onChange({ ...step, similarity })} />
      {capturing && (
        <CaptureModal
          mode="picture"
          macroId={draft.id}
          hasWindow={draft.window !== null}
          onSaved={(name, m) => {
            props.onMacro(m);
            props.onChange({ ...step, template: name });
          }}
          onClose={() => setCapturing(false)}
        />
      )}
    </>
  );
}

function ClickSettings(props: StepProps & { step: ClickStep }) {
  const { step } = props;
  const [picking, setPicking] = useState(false);
  const set = (p: Partial<ClickStep>) => props.onChange({ ...step, ...p });
  const held = step.hold_ms > 0;
  return (
    <Grid>
      <Field label="Where">
        <Pills<ClickAt> value={step.at} options={CLICK_AT} onPick={(at) => set({ at })} />
        {step.at === "picture" && (
          <p className="m-0 text-[13px] leading-snug text-muted">
            The middle of the picture an earlier Find step found. If it found nothing, there's no click.
          </p>
        )}
        {step.at === "spot" && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-sm">
              {Math.round(step.x * 100)}% across, {Math.round(step.y * 100)}% down
            </span>
            <button type="button" onClick={() => setPicking(true)} className={smallBtn}>
              Pick on screen
            </button>
          </div>
        )}
        {picking && (
          <CaptureModal
            mode="area"
            macroId={props.draft.id}
            hasWindow={props.draft.window !== null}
            onArea={(r) => set({ x: r.x + r.w / 2, y: r.y + r.h / 2 })}
            onClose={() => setPicking(false)}
          />
        )}
      </Field>
      <Field label="Button">
        <Pills<"left" | "right">
          value={step.button}
          options={[
            { value: "left", label: "Left" },
            { value: "right", label: "Right" },
          ]}
          onPick={(button) => set({ button })}
        />
      </Field>
      <Field label="Press">
        <Pills<"click" | "hold">
          value={held ? "hold" : "click"}
          options={[
            { value: "click", label: "Quick click" },
            { value: "hold", label: "Hold it down" },
          ]}
          onPick={(how) => set({ hold_ms: how === "hold" ? 1000 : 0 })}
        />
      </Field>
      {held && (
        <Field label="Hold for (ms)">
          <TextInput label="Hold for" value={String(step.hold_ms)} onChange={(v) => set({ hold_ms: Math.max(1, num(v, 1)) })} />
        </Field>
      )}
      <Field label="Times">
        <TextInput label="Times" value={String(step.times)} onChange={(v) => set({ times: Math.max(1, num(v, 1)) })} />
      </Field>
      {step.times > 1 && (
        <Field label="Pause between (ms)">
          <TextInput label="Pause between" value={String(step.gap_ms)} onChange={(v) => set({ gap_ms: num(v) })} />
        </Field>
      )}
    </Grid>
  );
}

function DoSettings(props: StepProps & { step: DoStep }) {
  const { step } = props;
  const set = (a: Action) => props.onChange({ kind: "do", times: step.times, gap_ms: step.gap_ms, ...a } as DoStep);
  return (
    <Grid>
      <Field label="Action">
        <Pills<ActionName>
          value={step.action}
          options={ACTIONS.map((a) => ({ value: a.name, label: a.label }))}
          onPick={(name) => set(DEFAULTS[name])}
        />
      </Field>
      {step.action === "press_key" && (
        <Field label="Key, or a combo like Ctrl+A">
          <TextInput label="Key" value={step.key} placeholder="E" onChange={(key) => set({ action: "press_key", key })} />
        </Field>
      )}
      {step.action === "type_text" && (
        <>
          <Field label="Text">
            <TextInput
              label="Text"
              value={step.text}
              onChange={(text) => set({ action: "type_text", text, as_text: step.as_text ?? false })}
            />
          </Field>
          <Field label="Send it as">
            <Pills<"keys" | "text">
              value={step.as_text ? "text" : "keys"}
              options={[
                { value: "keys", label: "Key presses" },
                { value: "text", label: "Text" },
              ]}
              onPick={(how) => set({ action: "type_text", text: step.text, as_text: how === "text" })}
            />
            <p className="m-0 text-[13px] leading-snug text-muted">
              {step.as_text
                ? "Types any character, emoji too. Games that read keys directly, like ARK, can misread it."
                : "Presses the real keys, like your fingers. Works in games; click into the text field first."}
            </p>
          </Field>
        </>
      )}
      {step.action === "run_macro" && (
        <Field label="Macro to run (its name)">
          <TextInput label="Macro to run" value={step.name} onChange={(name) => set({ action: "run_macro", name })} />
        </Field>
      )}
      <Field label="Times">
        <TextInput label="Times" value={String(step.times)} onChange={(v) => props.onChange({ ...step, times: Math.max(1, num(v, 1)) })} />
      </Field>
      {step.times > 1 && (
        <Field label="Pause between (ms)">
          <TextInput label="Pause between" value={String(step.gap_ms)} onChange={(v) => props.onChange({ ...step, gap_ms: num(v) })} />
        </Field>
      )}
    </Grid>
  );
}

function RepeatSettings(props: StepProps & { step: Extract<Step, { kind: "repeat" }> }) {
  const { step, cards, self } = props;
  const earlier = cards.slice(0, self).map((name, j) => ({ value: String(j), label: name }));
  if (earlier.length === 0) return <p className="m-0 text-sm text-muted">Add the steps to repeat before this one.</p>;
  const from = Math.min(step.go_to, earlier.length - 1);
  return (
    <Grid>
      <Field label="Repeat from">
        <Pills value={String(from)} options={earlier} onPick={(v) => props.onChange({ ...step, go_to: Number(v) })} />
      </Field>
      <Field label="Times in all">
        <TextInput label="Times in all" value={String(step.times)} onChange={(v) => props.onChange({ ...step, times: Math.max(1, num(v, 1)) })} />
        <p className="m-0 text-[13px] leading-snug text-muted">
          {from + 2 === self + 1 ? `Runs step ${self + 1}` : `Runs steps ${from + 2} to ${self + 1}`}, {step.times} times in all, then carries on.
        </p>
      </Field>
    </Grid>
  );
}

type Missing = { keep_looking: boolean; give_up_ms?: number; if_missing: IfMissing; go_to?: number; if_found?: IfMissing; found_go_to?: number };

function MissingFields(props: { step: Missing; cards: string[]; self: number; onChange: (p: Partial<Missing>) => void }) {
  const { step, cards, self } = props;
  const giveUp = step.give_up_ms ?? 0;
  const found = step.if_found ?? "continue";
  // "Go to" needs another card to go to.
  const others = cards.map((name, j) => ({ value: String(j), label: name })).filter((_, j) => j !== self);
  const withGoTo = (list: typeof IF_MISSING) => (others.length > 0 ? [...list, GO_TO] : list);
  const canMiss = !step.keep_looking || giveUp > 0;
  // Until one is picked, a jump goes to the first other card; it's stored as soon as "Go to" is chosen.
  const first = Number(others[0]?.value ?? 0);
  const goTo = (label: string, at: number | undefined, pick: (n: number) => void) => (
    <Field label={label}>
      <Pills value={String(at ?? first)} options={others} onPick={(v) => pick(Number(v))} />
    </Field>
  );
  return (
    <>
      <Field label="Look">
        <Pills<"once" | "wait">
          value={props.step.keep_looking ? "wait" : "once"}
          options={[
            { value: "once", label: "Look once" },
            { value: "wait", label: "Wait until it shows" },
          ]}
          onPick={(how) => props.onChange({ keep_looking: how === "wait" })}
        />
        {step.keep_looking && giveUp === 0 && (
          <p className="m-0 text-[13px] leading-snug text-muted">Stays on this step, however long it takes. Stop or Pause ends it.</p>
        )}
      </Field>
      {step.keep_looking && (
        <Field label="Give up after (ms, empty = never)">
          <TextInput
            label="Give up after"
            value={giveUp > 0 ? String(giveUp) : ""}
            placeholder="never"
            onChange={(v) => props.onChange({ give_up_ms: num(v) })}
          />
        </Field>
      )}
      <Field label="If it's there">
        <Pills<IfMissing> value={found} options={withGoTo(IF_FOUND)} onPick={(if_found) => props.onChange({ if_found, found_go_to: step.found_go_to ?? first })} />
      </Field>
      {found === "go_to" && others.length > 0 && goTo("If it's there, go to", step.found_go_to, (found_go_to) => props.onChange({ found_go_to }))}
      {canMiss && (
        <Field label="If it's not there">
          <Pills<IfMissing> value={step.if_missing} options={withGoTo(IF_MISSING)} onPick={(if_missing) => props.onChange({ if_missing, go_to: step.go_to ?? first })} />
        </Field>
      )}
      {canMiss && step.if_missing === "go_to" && others.length > 0 && (
        <>
          {goTo("If it's not there, go to", step.go_to, (go_to) => props.onChange({ go_to }))}
          <p className="m-0 text-[13px] leading-snug text-muted">Runs on from that step, e.g. to redo a click a laggy game missed.</p>
        </>
      )}
    </>
  );
}

function AreaPicker(props: { area: Area | null; draft: Macro; allowWatched?: boolean; onPick: (a: Area | null) => void }) {
  const [drawing, setDrawing] = useState(false);
  const custom = props.area !== null && typeof props.area !== "string";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {props.allowWatched && <Pill on={props.area === null} label="Watched area" onPick={() => props.onPick(null)} />}
        {PRESETS.map((p) => (
          <Pill key={p.value} on={props.area === p.value} label={p.label} onPick={() => props.onPick(p.value)} />
        ))}
        <Pill on={custom} label={custom ? "Marked area ✓" : "Mark on screen"} onPick={() => setDrawing(true)} />
      </div>
      <span className="text-xs text-muted">Looks in {placeName(props.area)}.</span>
      {drawing && (
        <CaptureModal
          mode="area"
          macroId={props.draft.id}
          hasWindow={props.draft.window !== null}
          onArea={(r) => props.onPick(r)}
          onClose={() => setDrawing(false)}
        />
      )}
    </div>
  );
}

/** A card that sends the run to another card (ADR 0026, 0027). */
const jumps = (s: Step) =>
  s.kind === "repeat" || ((s.kind === "find_image" || s.kind === "read_text") && (s.if_missing === "go_to" || s.if_found === "go_to"));

const smallBtn = "min-h-11 cursor-pointer rounded-[6px] border border-off bg-surface px-3.5 font-ui text-[13px] font-semibold text-ink";

export function Heading({ kind, title }: { kind: StepKind | "hotkey"; title: string }) {
  const look = STEP_LOOK[kind];
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden="true" className="size-3 flex-none border" style={{ background: look.head, borderColor: look.line }} />
      <h2 className="m-0 font-heading text-xl font-semibold">{title}</h2>
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-x-7 gap-y-[18px]">{children}</div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold text-muted">{label}</span>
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
      className="box-border min-h-11 rounded-[6px] border-2 border-off bg-surface px-3 font-mono text-sm text-ink"
    />
  );
}

