// An autoclicker key's page (ADR 0050): right-click a key → "Autoclicker…". Like a rebind,
// it lives on that key only.
import { useState } from "react";
import { Back } from "../plugins/KeyPage";
import { Field, SpamFields, WindowField } from "./editor/Settings";
import { NEW_CLICKER } from "./clicker";
import { keyLabel } from "./keyboard";
import { Page, Seg, outlineBtn, primaryBtn } from "./parts";
import { onLayerKey, useMacros } from "./store";
import type { HotkeyMode, Macro, SpamStep } from "./types";

export function ClickerPage({ keys, onBack }: { keys: string; onBack: () => void }) {
  const existing = useMacros((s) => s.macros.find((m) => m.clicker && onLayerKey(m, keys)));
  const [step, setStep] = useState<SpamStep>(existing?.steps[0]?.kind === "spam" ? existing.steps[0] : NEW_CLICKER);
  const [mode, setMode] = useState<HotkeyMode>(existing?.trigger.kind === "hotkey" && existing.trigger.mode === "hold" ? "hold" : "toggle");
  const [only, setOnly] = useState<Macro["window"]>(existing?.window ?? null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const where = keyLabel(keys);

  const act = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
      onBack();
    } catch (e) {
      setNote(String(e));
      setBusy(false);
    }
  };

  return (
    <Page
      title="Autoclicker"
      width="max-w-[1080px]"
      back={<Back onBack={onBack} />}
      actions={
        <>
          {existing && (
            <button type="button" className={outlineBtn} disabled={busy} onClick={() => void act(() => useMacros.getState().remove(existing.id))}>
              Take it off {where}
            </button>
          )}
          <button
            type="button"
            className={primaryBtn}
            disabled={busy}
            onClick={() => void act(() => useMacros.getState().addClicker(keys, step, mode, only))}
          >
            {existing ? "Save" : `Put it on ${where}`}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-x-12 gap-y-8 pt-8">
        <SpamFields
          step={step}
          onChange={setStep}
          after={
            <Field label={`${where} starts it`}>
              <Seg<"toggle" | "hold">
                value={mode === "hold" ? "hold" : "toggle"}
                options={[
                  { value: "toggle", label: "Press to start and stop" },
                  { value: "hold", label: "While held" },
                ]}
                onPick={setMode}
              />
            </Field>
          }
        />
        <WindowField value={only} onChange={setOnly} />
      </div>
      {note && (
        <p role="alert" className="m-0 pt-6 text-sm font-semibold text-danger">
          {note}
        </p>
      )}
    </Page>
  );
}
