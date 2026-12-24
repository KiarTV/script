// The settings panel under the step cards: the trigger, or the selected step.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api } from "../api";
import { placeName, pluginDo } from "../sentence";
import { block, cellsOf, firstCell, gridName } from "../areaGrid";
import { Seg } from "../parts";
import type { Action, ActionName, Area, ClickAt, ClickStep, DoStep, HotkeyMode, Macro, PixelsStep, SpamStep, Step, StepKind, TimingStep } from "../types";
import { CaptureModal } from "./CaptureModal";
import { PictureLibrary } from "./PictureLibrary";
import { useBoardPrefs } from "../boardPrefs";
import { hotkeyOf, keyLabel } from "../keyboard";
import { LookTest } from "./LookTest";
import { CodeEditor } from "./CodeEditor";
import { runningActions, usePlugins } from "../../plugins/store";
import { ChoicePicker } from "../../plugins/Choices";
import { Menu, type MenuItem } from "../../shell/ContextMenu";

// Step colours (PLAN.md §7) as token references, so changing a token reaches the cards.
const ink = "var(--color-ink)";
const white = "var(--color-surface)";
export const STEP_LOOK: Record<StepKind | "hotkey", { label: string; head: string; ink: string; line: string }> = {
  hotkey: { label: "HOTKEY", head: ink, ink: white, line: ink },
  watch_area: {
    label: "WATCH AREA",
    head: "var(--color-step-watch)",
    ink,
    line: "var(--color-off)",
  },
  find_image: {
    label: "FIND PICTURE",
    head: "var(--color-step-find)",
    ink: white,
    line: "var(--color-step-find)",
  },
  // The yellow head needs a darker edge to show on white.
  // Yellow is the same in both themes, so its text is always light-theme ink.
  read_text: {
    label: "READ TEXT",
    head: "var(--color-step-read)",
    ink: "var(--color-shade)",
    line: "color-mix(in srgb, var(--color-step-read) 80%, var(--color-ink))",
  },
  // Click and Do both act on the game, so they share the "act" colour; the title tells them apart.
  click: {
    label: "CLICK",
    head: "var(--color-step-do)",
    ink: white,
    line: "var(--color-step-do)",
  },
  do: {
    label: "DO",
    head: "var(--color-step-do)",
    ink: white,
    line: "var(--color-step-do)",
  },
  wait: { label: "WAIT", head: white, ink, line: "var(--color-border)" },
  luau: { label: "CODE", head: ink, ink: white, line: ink },
  // Flow, not an action: plain like a wait, with an ink edge so it stands out from one.
  repeat: { label: "REPEAT", head: white, ink, line: ink },
  // It clicks, so it acts like Click.
  timing_click: {
    label: "TIMING",
    head: "var(--color-step-do)",
    ink: white,
    line: "var(--color-step-do)",
  },
  // It clicks, so it acts like Click.
  spam: {
    label: "AUTOCLICK",
    head: "var(--color-step-do)",
    ink: white,
    line: "var(--color-step-do)",
  },
  // A look, like Find picture.
  watch_pixels: {
    label: "PIXELS",
    head: "var(--color-step-find)",
    ink: white,
    line: "var(--color-step-find)",
  },
  unsupported: {
    label: "UNKNOWN",
    head: white,
    ink,
    line: "var(--color-border)",
  },
};

export const NEW_STEPS: { kind: StepKind; label: string; make: () => Step }[] = [
  {
    kind: "watch_area",
    label: "Watch an area",
    make: () => ({ kind: "watch_area", area: "whole_screen" }),
  },
  {
    kind: "find_image",
    label: "Find a picture",
    make: () => ({
      kind: "find_image",
      template: "",
      similarity: 0.85,
      area: null,
      keep_looking: false,
      if_missing: "restart",
      if_found: "continue",
    }),
  },
  {
    kind: "read_text",
    label: "Read text",
    make: () => ({
      kind: "read_text",
      area: null,
      look_for: "",
      match: "contains",
      keep_looking: false,
      if_missing: "restart",
      if_found: "continue",
    }),
  },
  {
    kind: "watch_pixels",
    label: "Watch pixels (fastest)",
    make: () => ({ kind: "watch_pixels", spots: [], change: false, any: false, tolerance: 16, if_missing: "restart", if_found: "continue" }),
  },
  {
    kind: "click",
    label: "Click",
    make: () => ({
      kind: "click",
      at: "mouse",
      x: 0.5,
      y: 0.5,
      button: "left",
      hold_ms: 0,
      times: 1,
      gap_ms: 0,
    }),
  },
  {
    kind: "do",
    label: "Press, type or run",
    make: () => ({
      kind: "do",
      action: "press_key",
      key: "E",
      times: 1,
      gap_ms: 0,
    }),
  },
  {
    kind: "repeat",
    label: "Repeat",
    make: () => ({ kind: "repeat", go_to: 0, times: 2 }),
  },
  {
    kind: "timing_click",
    label: "Timing click (skill check)",
    make: () => ({
      kind: "timing_click",
      marker: "",
      marker_area: "whole_screen",
      zone: "",
      zone_area: "whole_screen",
      tolerance: 16,
      button: "left",
    }),
  },
  {
    kind: "spam",
    label: "Autoclick",
    make: () => ({ kind: "spam", target: "left", cps: 20, jitter: 0, stop_after: 0, hold: false }),
  },
  { kind: "wait", label: "Wait", make: () => ({ kind: "wait", ms: 500 }) },
  {
    kind: "luau",
    label: "Code",
    make: () => ({ kind: "luau", code: "-- your Lua here\n" }),
  },
];

export const ACTIONS: { name: ActionName; label: string }[] = [
  { name: "press_key", label: "Press a key" },
  { name: "type_text", label: "Type text" },
  { name: "run_macro", label: "Run a macro" },
  { name: "plugin", label: "Use a plugin" },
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
  plugin: { action: "plugin", plugin: "", plugin_action: "", to: null },
};

const num = (v: string, fallback = 0) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** "Only in window": the program's exe, typed or picked from the ones with a window open. */
export function WindowField({ draft, update }: { draft: Macro; update: (p: Partial<Macro>) => void }) {
  const [programs, setPrograms] = useState<{ x: number; y: number; keyboard: boolean; items: MenuItem[] } | null>(null);
  const setWindow = (v: string) => update({ window: v.trim() ? { match: "process", value: v.trim() } : null });
  const pickProgram = async (at: HTMLElement, keyboard: boolean) => {
    const r = at.getBoundingClientRect();
    const names = await api.windowPrograms().catch(() => []);
    const items: MenuItem[] = names.length
      ? names.map((p) => ({ label: p.title || p.exe, hint: p.title ? p.exe : undefined, onPick: () => setWindow(p.exe) }))
      : [{ label: "No windows open", onPick: () => {}, disabled: true }];
    setPrograms({ x: r.left, y: r.bottom + 4, keyboard, items });
  };
  return (
    <Field label="Only in window (program name, empty = any window)">
      <TextInput label="Only in window" value={draft.window?.value ?? ""} placeholder="RobloxPlayerBeta.exe" onChange={setWindow} />
      <button
        type="button"
        aria-haspopup="menu"
        className={`${linkBtn} self-start`}
        onClick={(e) => void pickProgram(e.currentTarget, e.detail === 0)}
      >
        Pick a running program
      </button>
      {programs && <Menu {...programs} label="Running programs" close={() => setPrograms(null)} />}
    </Field>
  );
}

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
              <HotkeyRecorder keys={t.keys} onChange={(keys) => update({ trigger: { ...t, keys } })} />
            </Field>
            <Field label="Mode">
              <Seg<HotkeyMode>
                value={t.mode}
                options={[
                  { value: "toggle", label: "Toggle" },
                  { value: "hold", label: "Hold" },
                  { value: "once", label: "Once" },
                ]}
                onPick={(mode) => update({ trigger: { ...t, mode } })}
              />
              <Hint>
                {t.mode === "once"
                  ? "Runs the steps once per press."
                  : "Starts the steps again each time they end. For a pause, put a wait on the line after the last step."}
              </Hint>
            </Field>
          </>
        )}
        <Field label="Waits vary by up to (ms)">
          <TextInput
            label="Waits vary by up to"
            value={String(draft.wait_random_ms ?? 0)}
            onChange={(v) => update({ wait_random_ms: num(v) })}
          />
          <Hint>Each wait between steps lasts up to this much longer, a different amount each time. 0 keeps waits exact.</Hint>
        </Field>
        <WindowField draft={draft} update={update} />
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
          <Hint>
            Its key pulses in this colour on your keyboard. The default is in Settings. A G-key running on another M bank pulses yellow.
          </Hint>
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
  /** A copy right after it (Ctrl+D). */
  onDuplicate: () => void;
  /** The backend changed the macro (a picture was saved). */
  onMacro: (m: Macro) => void;
  /** A picture was renamed: the saved macro and the draft, renamed the same way. */
  onRenamed: (saved: Macro, draft: Macro) => void;
}

export function StepSettings(props: StepProps) {
  const { step } = props;
  const title = NEW_STEPS.find((n) => n.kind === step.kind)?.label ?? "Step";
  return (
    <>
      <Heading kind={step.kind} title={`Step ${props.num} · ${title}`}>
        {/* Only this card becomes code; the rest stay steps (ADR 0029). Jumps need the loop around them. */}
        {step.kind !== "luau" && step.kind !== "unsupported" && !jumps(step) && (
          <button
            type="button"
            onClick={() => void api.stepCode(step).then((code) => props.onChange({ kind: "luau", code }))}
            className={linkBtn}
          >
            Turn into code
          </button>
        )}
        <button
          type="button"
          onClick={props.onDuplicate}
          title="Ctrl+D. Ctrl+C and Ctrl+V copy a step into another macro too."
          aria-keyshortcuts="Control+D"
          className={linkBtn}
        >
          Duplicate
        </button>
        <button type="button" onClick={props.onRemove} className={linkBtn}>
          Remove step
        </button>
      </Heading>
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
              <TextInput
                label="Look for"
                value={step.look_for}
                placeholder="Caught!"
                onChange={(look_for) => props.onChange({ ...step, look_for })}
              />
            </Field>
            <Field label="Match">
              <Seg
                value={step.match}
                options={[
                  { value: "contains", label: "Contains" },
                  { value: "exactly", label: "Exactly" },
                ]}
                onPick={(match) => props.onChange({ ...step, match })}
              />
            </Field>
            <LookFields step={step} onChange={(p) => props.onChange({ ...step, ...p })} />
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
          <CodeEditor
            label="Lua code"
            value={step.code}
            errorLine={null}
            minHeight="200px"
            onChange={(code) => props.onChange({ ...step, code })}
          />
          <span className="text-[13px] text-muted">Start typing for the functions you can use; rest the pointer on one for help.</span>
        </Field>
      )}
      {step.kind === "repeat" && <RepeatSettings {...props} step={step} />}
      {step.kind === "timing_click" && <TimingSettings {...props} step={step} />}
      {step.kind === "watch_pixels" && <PixelsSettings {...props} step={step} />}
      {step.kind === "spam" && <SpamSettings step={step} onChange={props.onChange} />}
      {step.kind === "unsupported" && <p className="m-0 text-sm text-muted">This step needs a newer version of Macro tool.</p>}
    </>
  );
}

function FindImageSettings(props: StepProps & { step: Extract<Step, { kind: "find_image" }> }) {
  const { step, draft } = props;
  const [capturing, setCapturing] = useState(false);
  const [library, setLibrary] = useState(false);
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
      props.onChange({
        ...step,
        template: file.name.endsWith(".png") ? file.name : `${file.name}.png`,
      });
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3.5">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={step.template}
            className="max-h-16 max-w-40 rounded-[6px] border border-border bg-ground object-contain"
          />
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
        <button
          type="button"
          onClick={() => setLibrary(true)}
          className="min-h-11 cursor-pointer rounded-[6px] border border-off bg-surface px-3.5 font-ui text-sm text-ink"
        >
          Picture library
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
        {/* Slider and Look share a column, so the area's taller picker doesn't leave a hole under the slider. */}
        <div className="flex flex-col gap-[18px]">
        <Field label="How similar it has to be">
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={50}
              max={100}
              aria-label="How similar it has to be"
              value={Math.round(step.similarity * 100)}
              onChange={(e) =>
                props.onChange({
                  ...step,
                  similarity: Number(e.target.value) / 100,
                })
              }
              className="flex-1 accent-lens"
            />
            <span className="min-w-11 font-mono text-sm">{Math.round(step.similarity * 100)}%</span>
          </div>
        </Field>
        <LookFields step={step} onChange={(p) => props.onChange({ ...step, ...p })} />
        </div>
        <Field label="Area (empty = the watched area)">
          <AreaPicker area={step.area} draft={draft} allowWatched onPick={(area) => props.onChange({ ...step, area })} />
        </Field>
      </Grid>
      <LookTest draft={props.draft} step={step} onSimilarity={(similarity) => props.onChange({ ...step, similarity })} />
      {library && (
        <PictureLibrary
          draft={draft}
          current={step.template}
          onUse={(template) => {
            props.onChange({ ...step, template });
            setLibrary(false);
          }}
          onMacro={props.onMacro}
          onRenamed={props.onRenamed}
          onClose={() => setLibrary(false)}
        />
      )}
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
        <Seg<ClickAt> value={step.at} options={CLICK_AT} onPick={(at) => set({ at })} />
        {step.at === "picture" && <Hint>The middle of the picture an earlier Find step found. If it found nothing, there's no click.</Hint>}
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
        <Seg<"left" | "right">
          value={step.button}
          options={[
            { value: "left", label: "Left" },
            { value: "right", label: "Right" },
          ]}
          onPick={(button) => set({ button })}
        />
      </Field>
      <Field label="Press">
        <Seg<"click" | "hold">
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

// Speed slider: 0–300 maps to 1–1000 a second on a log scale, so 5, 20 and 100 are all easy to hit.
const toSlider = (cps: number) => Math.round(Math.log10(Math.max(1, cps)) * 100);
const fromSlider = (v: number) => Math.round(10 ** (v / 100));
const isMouse = (target: string) => target === "left" || target === "right";

/** An autoclick step: also the whole page of an autoclicker macro (ADR 0048). */
export function SpamSettings({ step, onChange }: { step: SpamStep; onChange: (s: SpamStep) => void }) {
  const set = (p: Partial<SpamStep>) => onChange({ ...step, ...p });
  const mouse = isMouse(step.target);
  const per = mouse ? "Clicks" : "Presses";
  // Mouse clicks stop at 200 a second (Kiar), keys at 1000; the sandbox caps them too.
  const max = mouse ? 200 : 1000;
  return (
    <Grid>
      <Field label="What">
        <Seg<"left" | "right" | "key">
          value={mouse ? (step.target as "left" | "right") : "key"}
          options={[
            { value: "left", label: "Left button" },
            { value: "right", label: "Right button" },
            { value: "key", label: "A key" },
          ]}
          onPick={(v) => set(v !== "key" ? { target: v, cps: Math.min(step.cps, 200) } : { target: mouse ? "E" : step.target })}
        />
        {!mouse && <HotkeyRecorder keys={step.target} onChange={(target) => set({ target })} />}
      </Field>
      <Field label="How">
        <Seg<"spam" | "hold">
          value={step.hold ? "hold" : "spam"}
          options={[
            { value: "spam", label: mouse ? "Click fast" : "Press fast" },
            { value: "hold", label: "Hold it down" },
          ]}
          onPick={(how) => set({ hold: how === "hold" })}
        />
        <Hint>{step.hold ? "Held until it stops. It lets go while the game isn't in front." : "Over and over until it stops."}</Hint>
      </Field>
      {!step.hold && (
        <>
          <Field label={`${per} a second (1–${max})`}>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={toSlider(max)}
                aria-label={`${per} a second`}
                value={toSlider(Math.min(step.cps, max))}
                onChange={(e) => set({ cps: Math.min(max, fromSlider(Number(e.target.value))) })}
                className="min-w-0 flex-1 accent-ink"
              />
              <input
                type="text"
                inputMode="numeric"
                aria-label={`${per} a second, exact`}
                value={String(Math.min(step.cps, max))}
                onChange={(e) => set({ cps: Math.min(max, Math.max(1, num(e.target.value, 1))) })}
                className="box-border min-h-11 w-20 rounded-[6px] border-2 border-off bg-surface px-3 font-mono text-sm text-ink tabular-nums"
              />
            </div>
            <Hint>Many games only count 20–60 a second; past that, clicks get dropped.</Hint>
          </Field>
          <Field label="Speed varies by up to (%)">
            <TextInput label="Speed varies by up to" value={String(step.jitter)} onChange={(v) => set({ jitter: Math.min(90, num(v)) })} />
            <Hint>Each gap is up to this much shorter or longer, so it doesn't tick like a machine. 0 keeps it even.</Hint>
          </Field>
          <Field label={`Stop after (${per.toLowerCase()}, 0 = never)`}>
            <TextInput label="Stop after" value={String(step.stop_after)} onChange={(v) => set({ stop_after: num(v) })} />
          </Field>
        </>
      )}
    </Grid>
  );
}

function DoSettings(props: StepProps & { step: DoStep }) {
  const { step } = props;
  const plugins = usePlugins((s) => s.plugins);
  useEffect(() => void usePlugins.getState().load(), []);
  const offers = runningActions(plugins);
  // Plugin actions only show once a running plugin offers some.
  const actions = ACTIONS.filter((a) => a.name !== "plugin" || offers.length > 0 || step.action === "plugin");
  const pick = (name: ActionName) => {
    const first = offers[0];
    if (name === "plugin" && first) set({ action: "plugin", plugin: first.plugin, plugin_action: first.action.id, to: null });
    else set(DEFAULTS[name]);
  };
  const set = (a: Action) =>
    props.onChange({
      kind: "do",
      times: step.times,
      gap_ms: step.gap_ms,
      ...a,
    } as DoStep);
  return (
    <Grid>
      <Field label="Action">
        <Seg<ActionName>
          value={step.action}
          options={actions.map((a) => ({ value: a.name, label: a.label }))}
          onPick={pick}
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
              onChange={(text) =>
                set({
                  action: "type_text",
                  text,
                  as_text: step.as_text ?? false,
                })
              }
            />
          </Field>
          <Field label="Send it as">
            <Seg<"keys" | "text">
              value={step.as_text ? "text" : "keys"}
              options={[
                { value: "keys", label: "Key presses" },
                { value: "text", label: "Text" },
              ]}
              onPick={(how) =>
                set({
                  action: "type_text",
                  text: step.text,
                  as_text: how === "text",
                })
              }
            />
            <Hint>
              {step.as_text
                ? "Types any character, emoji too. Games that read keys directly, like ARK, can misread it."
                : "Presses the real keys, like your fingers. Works in games; click into the text field first."}
            </Hint>
          </Field>
        </>
      )}
      {step.action === "run_macro" && (
        <Field label="Macro to run (its name)">
          <TextInput label="Macro to run" value={step.name} onChange={(name) => set({ action: "run_macro", name })} />
        </Field>
      )}
      {step.action === "plugin" && <PluginDo step={step} offers={offers} set={set} />}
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

function PluginDo(props: {
  step: Extract<Action, { action: "plugin" }>;
  offers: ReturnType<typeof runningActions>;
  set: (a: Action) => void;
}) {
  const { step, offers, set } = props;
  const now = `${step.plugin}.${step.plugin_action}`;
  const options = offers.map((o) => ({ value: `${o.plugin}.${o.action.id}`, label: o.action.label }));
  if (!options.some((o) => o.value === now)) options.push({ value: now, label: `${pluginDo(step)} (not installed)` });
  const offer = offers.find((o) => `${o.plugin}.${o.action.id}` === now);
  const to = step.to === true ? "on" : step.to === false ? "off" : "flip";
  return (
    <>
      <Field label="Plugin action">
        <Seg
          value={now}
          options={options}
          onPick={(v) => {
            const [plugin = "", plugin_action = ""] = v.split(".");
            set({ action: "plugin", plugin, plugin_action, to: null });
          }}
        />
      </Field>
      {offer?.action.switch && (
        <Field label="Turn it">
          <Seg<"flip" | "on" | "off">
            value={to}
            options={[
              { value: "flip", label: "Flip" },
              { value: "on", label: "On" },
              { value: "off", label: "Off" },
            ]}
            onPick={(v) => set({ ...step, to: v === "flip" ? null : v === "on" })}
          />
        </Field>
      )}
      {offer?.action.choose && (
        <ChoicePicker
          key={now}
          plugin={step.plugin}
          action={step.plugin_action}
          heading={offer.action.choose}
          value={typeof step.value === "string" ? step.value : null}
          onPick={(v) => set({ ...step, value: v })}
        />
      )}
      {offer?.action.value && (
        <Field label={`Amount (${offer.action.value.min} to ${offer.action.value.max}${offer.action.value.unit})`}>
          <input
            type="number"
            aria-label="Amount"
            min={offer.action.value.min}
            max={offer.action.value.max}
            value={typeof step.value === "number" ? step.value : ""}
            onChange={(e) => {
              const n = e.target.valueAsNumber;
              set({ ...step, value: Number.isFinite(n) ? n : null });
            }}
            className="box-border min-h-11 w-28 rounded-[6px] border-2 border-off bg-surface px-3 font-mono text-sm text-ink"
          />
        </Field>
      )}
    </>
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
        <Seg value={String(from)} options={earlier} onPick={(v) => props.onChange({ ...step, go_to: Number(v) })} />
      </Field>
      <Field label="Times in all">
        <TextInput
          label="Times in all"
          value={String(step.times)}
          onChange={(v) => props.onChange({ ...step, times: Math.max(1, num(v, 1)) })}
        />
        <Hint>
          {from + 2 === self + 1 ? `Runs step ${self + 1}` : `Runs steps ${from + 2} to ${self + 1}`}, {step.times} times in all, then
          carries on.
        </Hint>
      </Field>
    </Grid>
  );
}

function TimingSettings(props: StepProps & { step: TimingStep }) {
  const { step } = props;
  const [capturing, setCapturing] = useState(false);
  const set = (p: Partial<TimingStep>) => props.onChange({ ...step, ...p });
  const cap = toleranceCap(step.marker, step.zone);
  const colour = (label: string, value: string, onChange: (v: string) => void) => (
    <Field label={label}>
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="size-8 flex-none rounded-[4px] border border-ink"
          style={{ background: /^#[0-9a-f]{6}$/i.test(value) ? value : "transparent" }}
        />
        <TextInput label={label} value={value} placeholder="#rrggbb" onChange={onChange} />
      </div>
    </Field>
  );
  return (
    <>
      <div className="flex flex-wrap items-center gap-3.5">
        <button
          type="button"
          onClick={() => setCapturing(true)}
          className="min-h-11 cursor-pointer rounded-[6px] border-2 border-lens bg-surface px-3.5 font-ui text-sm font-semibold text-lens-ink"
        >
          {step.marker && step.zone ? "Set up again" : "Set up from screen"}
        </button>
        <span className="text-[13px] text-muted">With the bar on screen: box the bar, click the marker, then the middle of the zone.</span>
      </div>
      <Grid>
        {colour("Marker colour", step.marker, (marker) => set({ marker }))}
        {colour("Zone colour", step.zone, (zone) => set({ zone }))}
        <Field label="Colour tolerance">
          <TextInput
            label="Colour tolerance"
            value={String(step.tolerance)}
            onChange={(v) => set({ tolerance: Math.min(255, num(v, 16)) })}
          />
          <Hint>How far each of red, green and blue may be off. Raise it if it misses the marker.</Hint>
        </Field>
        <Field label="Button">
          <Seg<"left" | "right">
            value={step.button}
            options={[
              { value: "left", label: "Left" },
              { value: "right", label: "Right" },
            ]}
            onPick={(button) => set({ button })}
          />
          <Hint>It measures the marker's speed, clicks just ahead of it, and learns the game's delay as it goes.</Hint>
        </Field>
      </Grid>
      {cap !== null && cap < step.tolerance && (
        <p role="status" className="m-0 text-sm font-semibold text-ink">
          The marker and zone colours are close, so it allows only {cap} either way to keep them apart. If it never clicks, set it
          up again and click the marker's solid part, a colour unlike the zone (on a needle, its knob).
        </p>
      )}
      {capturing && (
        <CaptureModal
          mode="timing"
          macroId={props.draft.id}
          hasWindow={props.draft.window !== null}
          onTiming={(t) => set(t)}
          onClose={() => setCapturing(false)}
        />
      )}
    </>
  );
}

function PixelsSettings(props: StepProps & { step: PixelsStep }) {
  const { step } = props;
  const [picking, setPicking] = useState(false);
  const set = (p: Partial<PixelsStep>) => props.onChange({ ...step, ...p });
  const giveUp = step.give_up_ms ?? 0;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3.5">
        <button
          type="button"
          onClick={() => setPicking(true)}
          className="min-h-11 cursor-pointer rounded-[6px] border-2 border-lens bg-surface px-3.5 font-ui text-sm font-semibold text-lens-ink"
        >
          {step.spots.length > 0 ? "Pick again" : "Pick on screen"}
        </button>
        {step.spots.length === 0 && <span className="text-[13px] text-muted">Click each pixel to watch, as it looks when it should fire.</span>}
        {step.spots.map((p, i) => (
          <span key={i} className="flex items-center gap-1.5 font-mono text-xs text-muted">
            <span aria-hidden="true" className="size-4 border border-ink" style={{ background: p.color }} />
            {p.color} · {Math.round(p.x * 100)}%, {Math.round(p.y * 100)}%
          </span>
        ))}
      </div>
      <Grid>
        <Field label="Wait until">
          <Seg<"color" | "change">
            value={step.change ? "change" : "color"}
            options={[
              { value: "color", label: "It turns this colour" },
              { value: "change", label: "It changes" },
            ]}
            onPick={(v) => set({ change: v === "change" })}
          />
          <Hint>
            {step.change
              ? "Fires as soon as it looks different from when this step started."
              : "Fires when it looks like the colours you picked."}
          </Hint>
        </Field>
        <Field label="With several pixels">
          <Seg<"all" | "any">
            value={step.any ? "any" : "all"}
            options={[
              { value: "all", label: "All of them" },
              { value: "any", label: "Any one" },
            ]}
            onPick={(v) => set({ any: v === "any" })}
          />
        </Field>
        <Field label="Colour tolerance">
          <TextInput label="Colour tolerance" value={String(step.tolerance)} onChange={(v) => set({ tolerance: Math.min(255, num(v, 16)) })} />
          <Hint>How far each of red, green and blue may be off.</Hint>
        </Field>
        <Field label="Give up after (ms)">
          <TextInput label="Give up after" value={giveUp > 0 ? String(giveUp) : ""} placeholder="never" onChange={(v) => set({ give_up_ms: num(v) })} />
          <Hint>It checks every frame the game draws, so it reacts within a frame. Where it goes next is on the card's exits.</Hint>
        </Field>
      </Grid>
      {picking && (
        <CaptureModal
          mode="pixels"
          macroId={props.draft.id}
          hasWindow={props.draft.window !== null}
          onPixels={(spots) => set({ spots })}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}

/** The most tolerance that keeps the two colours from matching each other; mirrors
 * timing_click.luau. null if a colour isn't `#rrggbb`. */
export function toleranceCap(a: string, b: string): number | null {
  const rgb = (h: string) => (/^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : null);
  const [x, y] = [rgb(a), rgb(b)];
  if (!x || !y) return null;
  const apart = Math.max(...x.map((v, i) => Math.abs(v - (y[i] ?? 0))));
  return Math.max(0, Math.floor((apart - 1) / 2));
}

type Looking = { keep_looking: boolean; give_up_ms?: number };

/** How it looks. What happens next is on the card's exits (ADR 0030). */
function LookFields(props: { step: Looking; onChange: (p: Partial<Looking>) => void }) {
  const { step } = props;
  const giveUp = step.give_up_ms ?? 0;
  return (
    <Field label="Look">
      <div className="flex flex-wrap items-center gap-3">
        <Seg<"once" | "wait">
          value={step.keep_looking ? "wait" : "once"}
          options={[
            { value: "once", label: "Look once" },
            { value: "wait", label: "Wait until it shows" },
          ]}
          onPick={(how) => props.onChange({ keep_looking: how === "wait" })}
        />
        {step.keep_looking && (
          <label className="flex items-center gap-2 text-[13px] text-muted">
            give up after
            <input
              inputMode="numeric"
              aria-label="Give up after"
              value={giveUp > 0 ? String(giveUp) : ""}
              placeholder="never"
              onChange={(e) => props.onChange({ give_up_ms: num(e.target.value) })}
              className="field-sizing-content box-border min-h-9 min-w-[7ch] rounded-[6px] border-[1.5px] border-border bg-surface px-2.5 font-mono text-sm text-ink"
            />
            {giveUp > 0 && "ms"}
          </label>
        )}
      </div>
      <Hint>
        {step.keep_looking && giveUp === 0
          ? "Stays on this step, however long it takes. Stop or Pause ends it."
          : "Where it goes next, found or not, is on the card: drag its exits."}
      </Hint>
    </Field>
  );
}

/** The area as a little window you click: four parts, the whole window, or a marked spot. */
function AreaPicker(props: { area: Area | null; draft: Macro; allowWatched?: boolean; onPick: (a: Area | null) => void }) {
  const [drawing, setDrawing] = useState(false);
  /** The cell clicked last: Shift-click picks the block from it. */
  const [anchor, setAnchor] = useState<number | null>(null);
  const { area } = props;
  const rect = area !== null && typeof area !== "string" ? area : null;
  const on = cellsOf(area);
  const pickCell = (i: number, shift: boolean) => {
    if (shift) {
      props.onPick(block(anchor ?? firstCell(area), i));
      return;
    }
    setAnchor(i);
    props.onPick(block(i, i));
  };
  const link = (on: boolean, label: string, pick: () => void) => (
    <button type="button" aria-pressed={on} onClick={pick} className={on ? linkBtn.replace("text-muted underline", "text-ink no-underline") : linkBtn}>
      {label}
    </button>
  );
  // A marked box that isn't whole cells is drawn as it is, over the grid.
  const exact = rect && gridName(rect) === null ? rect : null;
  return (
    <div className="flex flex-wrap items-center gap-3.5">
      <div
        role="group"
        aria-label="Part of the window (Shift-click for more)"
        className="relative grid h-[72px] w-[120px] flex-none grid-cols-3 grid-rows-3 gap-0.5 rounded-[4px] border-[1.5px] border-ink p-0.5"
      >
        {on.map((cell, i) => (
          <button
            key={i}
            type="button"
            aria-label={`${["Top", "Middle", "Bottom"][Math.floor(i / 3)]} ${["left", "middle", "right"][i % 3]}`}
            aria-pressed={cell && !exact}
            onClick={(e) => pickCell(i, e.shiftKey)}
            className={`cursor-pointer rounded-[2px] border p-0 ${cell && !exact ? "border-lens bg-lens" : "border-dashed border-off bg-transparent hover:border-ink"}`}
          />
        ))}
        {exact && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute rounded-[2px] border-2 border-lens bg-lens-soft"
            style={{ left: `${exact.x * 100}%`, top: `${exact.y * 100}%`, width: `${exact.w * 100}%`, height: `${exact.h * 100}%` }}
          />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-sm font-semibold">Looks in {props.allowWatched && area === null ? "the watched area" : placeName(area)}</span>
        <span className="flex flex-wrap gap-x-3.5">
          {link(area === "whole_screen", "Whole window", () => props.onPick("whole_screen"))}
          {props.allowWatched && link(area === null, "Watched area", () => props.onPick(null))}
          {link(exact !== null, exact ? "Mark again" : "Mark on screen", () => setDrawing(true))}
        </span>
      </div>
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
  s.kind === "repeat" ||
  ((s.kind === "find_image" || s.kind === "read_text" || s.kind === "watch_pixels") && (s.if_missing === "go_to" || s.if_found === "go_to"));

/** Quiet actions: underlined words, not boxes. */
const linkBtn =
  "min-h-9 cursor-pointer border-none bg-transparent p-0 font-ui text-[13px] font-semibold text-muted underline underline-offset-4 hover:text-ink";

const smallBtn = "min-h-11 cursor-pointer rounded-[6px] border border-off bg-surface px-3.5 font-ui text-[13px] font-semibold text-ink";

export function Heading({ kind, title, children }: { kind: StepKind | "hotkey"; title: string; children?: React.ReactNode }) {
  const look = STEP_LOOK[kind];
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span aria-hidden="true" className="size-3 flex-none border" style={{ background: look.head, borderColor: look.line }} />
      <h2 className="m-0 flex-1 font-heading text-xl font-semibold">{title}</h2>
      {children && <div className="flex flex-wrap items-center gap-x-5">{children}</div>}
    </div>
  );
}

export function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-x-7 gap-y-[18px]">{children}</div>;
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="group/f flex flex-col gap-2">
      <span className="text-[13px] font-semibold text-muted">{label}</span>
      {children}
    </div>
  );
}

/** Help for a field, shown while you're in it. */
const RECORD_MS = 15_000;

/** Click, then press the key or combo. Meanwhile hotkeys start no macro, so pressing a key
 * that's already taken doesn't run what's on it; the panic key still works. */
export function HotkeyRecorder({ keys, onChange }: { keys: string; onChange: (keys: string) => void }) {
  const [rec, setRec] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Space and Enter would click the button again on key up, right after being recorded.
  const swallowUp = useRef(false);
  useEffect(() => {
    if (!rec) return;
    void api.pauseHotkeys(RECORD_MS).catch(() => undefined);
    const stop = setTimeout(() => setRec(false), RECORD_MS);
    return () => {
      clearTimeout(stop);
      void api.pauseHotkeys(0).catch(() => undefined);
    };
  }, [rec]);
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!rec) return;
    e.preventDefault();
    e.stopPropagation(); // not Ctrl+S, Ctrl+Z… of the editor
    if (e.repeat) return;
    const mods = e.ctrlKey || e.altKey || e.shiftKey || e.metaKey;
    if (e.key === "Escape" && !mods) return setRec(false);
    if (e.key === "Pause") return setNote("Pause is the panic key: it always stops every macro.");
    const k = hotkeyOf(e);
    if (!k) {
      if (!["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(e.key)) setNote("That key can't be a hotkey. Try another.");
      return;
    }
    swallowUp.current = true;
    setNote(null);
    setRec(false);
    onChange(k);
  };
  return (
    <>
      <button
        type="button"
        aria-label="Hotkey"
        aria-pressed={rec}
        onClick={() => {
          setNote(null);
          setRec((r) => !r);
        }}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => {
          if (swallowUp.current) e.preventDefault();
          swallowUp.current = false;
        }}
        onBlur={() => setRec(false)}
        className={`box-border min-h-11 cursor-pointer rounded-[6px] border-2 bg-surface px-3 text-left font-mono text-sm ${rec ? "border-ink text-muted" : "border-off text-ink"}`}
      >
        {rec ? "Press the key or combo…" : keys.trim() ? keyLabel(keys) : "Click, then press a key"}
      </button>
      {note ? (
        <p role="alert" className="m-0 text-[13px] leading-snug text-danger">
          {note}
        </p>
      ) : (
        <Hint>{rec ? "Esc stops recording. Your hotkeys start nothing until you've pressed one." : "Click it, then press the key or combo you want."}</Hint>
      )}
    </>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="m-0 hidden text-[13px] leading-snug text-muted group-focus-within/f:block">{children}</p>;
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
