// A rebound key's page: right-click a key → "Send another key…". The key presses another key
// or combo instead, held while held, e.g. F22 for Medal's clip, so every key is set here.
// The key itself still goes through (Raw Input only listens).
import { useEffect, useState } from "react";
import { Back } from "../plugins/KeyPage";
import { HotkeyRecorder } from "./editor/Settings";
import { api } from "./api";
import { freeKey, keyLabel } from "./keyboard";
import { Page, Row, Section, outlineBtn, primaryBtn } from "./parts";
import { onLayerKey, useMacros } from "./store";
import type { Macro } from "./types";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const onKey = (m: Macro) => (m.trigger.kind === "hotkey" ? m.trigger.keys : "");

export function RebindPage({ keys, onBack }: { keys: string; onBack: () => void }) {
  const macros = useMacros((s) => s.macros);
  const existing = macros.find((m) => m.sends && onLayerKey(m, keys));
  const [sends, setSends] = useState(existing?.sends ?? "");
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const where = keyLabel(keys);
  const taken = sends ? macros.find((m) => m.id !== existing?.id && same(onKey(m), sends)) : undefined;

  // "Send it in 3 seconds": 3, 2, 1, then the key once.
  useEffect(() => {
    if (count <= 0) return;
    const t = setTimeout(() => {
      if (count === 1) void api.sendKeys(sends).catch((e: unknown) => setNote(String(e)));
      setCount(count - 1);
    }, 1000);
    return () => clearTimeout(t);
  }, [count, sends]);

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
  const pick = (k: string) => {
    setNote(same(k, keys) ? "That's the key itself: pick another." : null);
    if (!same(k, keys)) setSends(k);
  };

  return (
    <Page
      title="Rebind"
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
            disabled={busy || !sends}
            onClick={() => void act(() => useMacros.getState().addRebind(keys, sends, `Sends ${keyLabel(sends)}`))}
          >
            {existing ? "Save" : `Put it on ${where}`}
          </button>
        </>
      }
    >
      <Section
        title={`What ${where} sends`}
        hint={`Press ${where} and Macro tool presses this key instead, held as long as you hold ${where}. ${where} itself still reaches the game.`}
      >
        <Row label="Key it sends" hint="Click, then press a key. Or take one no keyboard has, so nothing else reacts to it.">
          <div className="flex flex-wrap items-start gap-2.5">
            <div className="flex flex-col gap-1.5">
              <HotkeyRecorder keys={sends} onChange={pick} />
            </div>
            <button
              type="button"
              className={outlineBtn}
              onClick={() => {
                const k = freeKey(macros.flatMap((m) => [onKey(m), m.sends]));
                if (k) pick(k);
              }}
            >
              Pick a free key
            </button>
          </div>
        </Row>
        {taken && <p className="m-0 text-sm text-muted">{keyLabel(sends)} also starts “{taken.name}”.</p>}
        {note && (
          <p role="alert" className="m-0 text-sm font-semibold text-danger">
            {note}
          </p>
        )}
      </Section>
      <Section title="Set it in another app" hint="Like Medal's hotkeys: the app's hotkey field has to see the key itself.">
        <Row label="Send it in 3 seconds" hint="Click, then click the other app's hotkey field before the count runs out.">
          <button type="button" className={outlineBtn} disabled={!sends || count > 0} onClick={() => setCount(3)}>
            {count > 0 ? `Sending in ${count}…` : sends ? `Send ${keyLabel(sends)} in 3 s` : "Pick a key first"}
          </button>
        </Row>
      </Section>
    </Page>
  );
}
