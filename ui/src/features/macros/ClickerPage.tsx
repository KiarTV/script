// An autoclicker's own page (ADR 0048): what it clicks and how fast, its key, its window.
// Edits save as you make them; "Open in editor" shows it as steps like any macro.
import { useEffect, useRef, useState } from "react";
import { Back } from "../plugins/KeyPage";
import { Field, Grid, HotkeyRecorder, SpamSettings, WindowField } from "./editor/Settings";
import { keyLabel } from "./keyboard";
import { Page, Section, Seg, field, outlineBtn } from "./parts";
import { sentence } from "./sentence";
import { useMacros } from "./store";
import type { HotkeyMode, Macro, SpamStep } from "./types";

const SAVE_AFTER_MS = 300;

export function ClickerPage({ saved }: { saved: Macro }) {
  const [draft, setDraft] = useState(saved);
  const [note, setNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const macros = useMacros((s) => s.macros);
  const pending = useRef<Macro | null>(null);
  const timer = useRef(0);

  const flush = () => {
    window.clearTimeout(timer.current);
    const m = pending.current;
    pending.current = null;
    return m ? useMacros.getState().save(m).then(() => setNote(null)) : Promise.resolve();
  };
  // Leaving the page saves what's still waiting.
  useEffect(() => {
    const p = pending;
    return () => {
      const m = p.current;
      if (m) void useMacros.getState().save(m).catch(() => undefined);
    };
  }, []);

  const update = (patch: Partial<Macro>) => {
    const m = { ...draft, ...patch };
    setDraft(m);
    pending.current = m;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush().catch((e: unknown) => setNote(String(e))), SAVE_AFTER_MS);
  };

  if (draft.trigger.kind !== "hotkey" || draft.steps[0]?.kind !== "spam") return null;
  const t = draft.trigger;
  const step = draft.steps[0];
  // On a key it's on (ADR 0008); off its key it can't start.
  const setKeys = (keys: string) => update({ trigger: { ...t, keys }, enabled: keys.trim() !== "" });
  const taken = t.keys.trim()
    ? macros.find((m) => m.id !== saved.id && m.trigger.kind === "hotkey" && m.trigger.keys.toLowerCase() === t.keys.toLowerCase())
    : undefined;
  const { open, openFull, remove } = useMacros.getState();
  const leave = (then: () => void) => void flush().then(then, (e: unknown) => setNote(String(e)));

  return (
    <Page
      title={draft.name || "Autoclicker"}
      back={<Back onBack={() => leave(() => open(null))} />}
      actions={
        <>
          <button
            type="button"
            onClick={() => (confirmDelete ? void remove(saved.id) : setConfirmDelete(true))}
            onBlur={() => setConfirmDelete(false)}
            className={`min-h-11 cursor-pointer border-none bg-transparent px-1 font-ui text-sm font-semibold underline underline-offset-4 ${confirmDelete ? "text-danger" : "text-muted hover:text-ink"}`}
          >
            {confirmDelete ? "Click again to delete" : "Delete"}
          </button>
          <button type="button" className={outlineBtn} onClick={() => leave(() => openFull(saved.id))}>
            Open in editor
          </button>
        </>
      }
    >
      <Section title="What it does" hint={sentence(draft).map((p) => p.t).join("")}>
        <div className="w-full">
          <SpamSettings step={step} onChange={(s: SpamStep) => update({ steps: [s] })} />
        </div>
      </Section>
      <Section title="When it runs" hint="Pause stops it right away, whatever key it's on.">
        <div className="w-full">
          <Grid>
            <Field label="Key">
              <HotkeyRecorder keys={t.keys} onChange={setKeys} />
              {taken && <p className="m-0 text-[13px] text-muted">{keyLabel(t.keys)} also starts “{taken.name}”.</p>}
            </Field>
            <Field label="Mode">
              <Seg<Exclude<HotkeyMode, "once">>
                value={t.mode === "hold" ? "hold" : "toggle"}
                options={[
                  { value: "toggle", label: "Press to start and stop" },
                  { value: "hold", label: "Only while held" },
                ]}
                onPick={(mode) => update({ trigger: { ...t, mode } })}
              />
            </Field>
            <WindowField draft={draft} update={update} />
            <Field label="Name">
              <input type="text" aria-label="Name" value={draft.name} onChange={(e) => update({ name: e.target.value })} className={field} />
            </Field>
          </Grid>
        </div>
        {note && (
          <p role="alert" className="m-0 text-sm font-semibold text-danger">
            {note}
          </p>
        )}
      </Section>
    </Page>
  );
}
