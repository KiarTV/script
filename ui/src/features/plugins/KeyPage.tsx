// A plugin key's page (ADR 0035): right-click a key → "Discord…". Everything the plugin can
// do, grouped as its manifest says; how the key works; its light. The key itself is the hero:
// drawn like the board's caps, lit in its colour when "Try it" turns the action on.
import { useEffect, useState } from "react";
import { ErrorNote, InfoNote, Page, Seg, outlineBtn, primaryBtn, sectionTitle } from "../macros/parts";
import { useMacros } from "../macros/store";
import { keyLabel, parseHotkey } from "../macros/keyboard";
import type { HotkeyMode } from "../macros/types";
import { pluginApi, usePlugins, type PluginAction } from "./store";
import { ChoicePicker } from "./Choices";
import { PLUGIN_LIGHT, useBoardPrefs, type PluginLight } from "../macros/boardPrefs";
import { LightEdit } from "./Plugins";

const startValue = (a: PluginAction) => (a.value ? (a.value.min < 0 ? 10 : Math.round(a.value.max / 2)) : null);

/** Takes a number or a pick from a list: what it's given is passed on. */
const takes = (a: PluginAction) => Boolean(a.value || a.choose);

/** "+10%", "80%". */
const amount = (a: PluginAction, v: number) => `${a.value && a.value.min < 0 && v > 0 ? "+" : ""}${v}${a.value?.unit ?? ""}`;

export function KeyPage({ plugin, keys, onBack }: { plugin: string; keys: string; onBack: () => void }) {
  const info = usePlugins((s) => s.plugins.find((p) => p.id === plugin));
  const existing = useMacros((s) =>
    s.macros.find(
      (m) =>
        m.plugin_key?.plugin === plugin &&
        m.trigger.kind === "hotkey" &&
        m.trigger.keys.toLowerCase() === keys.toLowerCase(),
    ),
  );
  useEffect(() => void usePlugins.getState().load(), []);
  const manifest = info?.manifest;
  const actions = manifest?.actions ?? [];
  const running = info?.status.kind === "running";

  const [actionId, setActionId] = useState(existing?.plugin_key?.action ?? actions[0]?.id ?? "");
  const action = actions.find((a) => a.id === actionId) ?? actions[0];
  const [mode, setMode] = useState<HotkeyMode>(
    existing?.trigger.kind === "hotkey" && existing.trigger.mode !== "once" ? existing.trigger.mode : "toggle",
  );
  const [value, setValue] = useState<number | string | null>(existing?.plugin_key?.value ?? (action ? startValue(action) : null));
  /** The picked entry's name, for the key's name ("Discord: Join a channel · Gaming"). */
  const [picked, setPicked] = useState<string | null>(null);
  // Lit while on: this key's own light, else its plugin's (Settings → Plugins).
  const def = useBoardPrefs((st) => st.pluginLight[plugin] ?? PLUGIN_LIGHT);
  const [light, setLight] = useState<PluginLight>({
    color: existing?.light?.color ?? def.color,
    pulse: existing?.light?.pulse ?? def.pulse,
  });
  const [lit, setLit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const cap = parseHotkey(keys)?.main ?? keys;
  const where = keyLabel(keys);
  if (!manifest || !action)
    return (
      <Page title={manifest?.name ?? plugin} back={<Back onBack={onBack} />}>
        <div className="mt-7">
          <ErrorNote>This plugin isn't installed any more. Get it back in Settings → Plugins.</ErrorNote>
        </div>
      </Page>
    );

  const pick = (a: PluginAction) => {
    setActionId(a.id);
    setLit(false);
    setNote(null);
    if (takes(a)) setValue(startValue(a));
    setPicked(null);
  };
  const valueOk = action.choose
    ? typeof value === "string" && value !== ""
    : !action.value || (typeof value === "number" && value >= action.value.min && value <= action.value.max);
  const keyMode: HotkeyMode = action.switch ? mode : "once";

  const run = async (what: () => Promise<string>) => {
    setBusy(true);
    setNote(null);
    try {
      setNote({ ok: true, text: await what() });
    } catch (e) {
      setNote({ ok: false, text: String(e) });
    } finally {
      setBusy(false);
    }
  };

  const tryIt = () =>
    run(async () => {
      const on = await pluginApi.action(plugin, action.id, null, takes(action) ? value : null);
      if (on === null) return `Done in ${manifest.name}.`;
      setLit(on);
      return `${action.label} is ${on ? "on" : "off"} in ${manifest.name}.`;
    });

  const save = async () => {
    setBusy(true);
    try {
      const v = takes(action) ? value : null;
      const label = action.label.startsWith(`${manifest.name}:`) ? action.label : `${manifest.name}: ${action.label}`;
      const name = action.choose
        ? picked
          ? `${label} · ${picked}`
          : (existing?.name ?? label)
        : `${label}${typeof v === "number" ? ` ${amount(action, v)}` : ""}`;
      const key = { plugin, action: action.id, ...(v !== null ? { value: v } : {}) };
      // Only what differs from the plugin's light is saved, so changing that changes this key too.
      const ownPulse = light.pulse !== def.pulse;
      const own = action.switch && (ownPulse || light.color.toLowerCase() !== def.color.toLowerCase());
      await useMacros
        .getState()
        .addPluginKey(keys, keyMode, key, name, own ? { color: light.color, ...(ownPulse ? { pulse: light.pulse } : {}) } : null);
      onBack();
    } catch (e) {
      setNote({ ok: false, text: String(e) });
      setBusy(false);
    }
  };

  const takeOff = async () => {
    if (!existing) return;
    setBusy(true);
    try {
      await useMacros.getState().remove(existing.id);
      onBack();
    } catch (e) {
      setNote({ ok: false, text: String(e) });
      setBusy(false);
    }
  };

  const groups = [...new Set(actions.map((a) => a.group || "More"))];
  const K = <b className="font-pixel text-[16px] font-normal">{cap}</b>;

  return (
    <Page
      title={manifest.name}
      width="max-w-[1060px]"
      back={<Back onBack={onBack} />}
      actions={
        <>
          {existing && (
            <button type="button" className={outlineBtn} disabled={busy} onClick={() => void takeOff()}>
              Take it off {where}
            </button>
          )}
          <button type="button" className={primaryBtn} disabled={busy || !running || !valueOk} onClick={() => void save()}>
            {existing ? "Save" : `Put it on ${where}`}
          </button>
        </>
      }
    >
      <div className="mt-7 grid grid-cols-1 gap-x-12 gap-y-8 md:grid-cols-[240px_1fr]">
        <aside className="flex flex-col gap-5 md:sticky md:top-7 md:self-start">
          <div className="flex flex-col gap-3">
            <KeyCap label={cap} color={action.switch ? light.color : null} lit={lit} />
            {action.switch && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold text-muted">Light while it's on</span>
                <LightEdit light={light} onChange={setLight} label="Light while it's on" />
              </div>
            )}
          </div>
          <div className="flex flex-col items-start gap-3">
            <p className="m-0 font-heading text-[22px] leading-tight font-bold tracking-[-0.01em]">{action.label}</p>
            {action.value ? (
              <label className="flex items-center gap-2.5">
                <input
                  type="number"
                  aria-label={`${action.label}, ${action.value.min} to ${action.value.max}`}
                  min={action.value.min}
                  max={action.value.max}
                  value={typeof value === "number" ? value : ""}
                  onChange={(e) => setValue(Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : null)}
                  className="box-border min-h-11 w-24 rounded-[6px] border-[1.5px] border-border bg-surface px-3 font-mono text-[15px] text-ink outline-none hover:border-off focus:border-ink"
                />
                <span className="font-mono text-[15px]">{action.value.unit}</span>
              </label>
            ) : action.choose ? (
              <ChoicePicker
                key={action.id}
                plugin={plugin}
                action={action.id}
                heading={action.choose}
                value={typeof value === "string" ? value : null}
                onPick={(v, name) => {
                  setValue(v);
                  setPicked(name);
                }}
              />
            ) : (
              action.switch && (
                <Seg<HotkeyMode>
                  label="How the key works"
                  value={mode}
                  options={[
                    { value: "toggle", label: "Press to switch" },
                    { value: "hold", label: "Hold" },
                  ]}
                  onPick={setMode}
                />
              )
            )}
            <p className={`m-0 text-sm leading-snug ${valueOk || action.choose ? "text-muted" : "font-semibold text-danger"}`}>
              {action.choose ? (
                <>Each press of {K} goes to the one picked here.</>
              ) : !valueOk && action.value ? (
                `Pick a number from ${action.value.min} to ${action.value.max}.`
              ) : action.value && action.value.min < 0 ? (
                <>Each press of {K} changes it by this much. Use a minus to turn it down, like -10.</>
              ) : action.value ? (
                <>Each press of {K} sets it to this, from {action.value.min} to {action.value.max}{action.value.unit}.</>
              ) : !action.switch ? (
                <>Each press of {K} does it once.</>
              ) : keyMode === "hold" ? (
                <>On while you hold {K}, off when you let go. The key is lit while it's on.</>
              ) : (
                <>Press {K} to turn it on, again to turn it off. The key is lit while it's on.</>
              )}
            </p>
          </div>
          <div className="flex flex-col items-start gap-2">
            <button type="button" className={outlineBtn} disabled={busy || !running || !valueOk} onClick={() => void tryIt()}>
              Try it now
            </button>
            {note && (note.ok ? <InfoNote>{note.text}</InfoNote> : <ErrorNote>{note.text}</ErrorNote>)}
          </div>
          <div className="flex flex-col items-start gap-2.5 border-t border-border pt-5">
            {running ? (
              <p className="m-0 text-sm leading-snug text-muted">
                {manifest.name} has to be open on this PC. Connect once, then allow Macro tool in {manifest.name}.
              </p>
            ) : (
              <ErrorNote>The {manifest.name} plugin isn't running. Turn it on in Settings → Plugins.</ErrorNote>
            )}
            {running &&
              manifest.settings.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={outlineBtn}
                  disabled={busy}
                  onClick={() => void run(async () => (await pluginApi.setting(plugin, s.id))[0])}
                >
                  {s.label}
                </button>
              ))}
          </div>
        </aside>

        <div className="flex min-w-0 flex-col">
          <section aria-label={`What ${cap} does`} className="flex flex-col gap-6">
            <h2 className={sectionTitle}>What {K} does</h2>
            {groups.map((g) => (
              <fieldset key={g} className="m-0 flex min-w-0 flex-col gap-2.5 border-none p-0">
                <legend className="mb-2.5 p-0 text-[13px] font-semibold text-muted">{g}</legend>
                <div className="grid grid-cols-1 gap-px overflow-hidden rounded-[6px] border border-border bg-border sm:grid-cols-2">
                  {actions
                    .filter((a) => (a.group || "More") === g)
                    .map((a) => {
                      const on = a.id === action.id;
                      return (
                        <label
                          key={a.id}
                          className={`flex min-h-16 cursor-pointer flex-col justify-center gap-0.5 px-4 py-3 has-[input:focus-visible]:outline-3 has-[input:focus-visible]:-outline-offset-3 has-[input:focus-visible]:outline-hot ${
                            on ? "bg-ink text-surface" : "bg-surface text-ink hover:bg-ground"
                          }`}
                        >
                          <input type="radio" name="plugin-action" className="sr-only" checked={on} onChange={() => pick(a)} />
                          <span className="font-ui text-[15px] font-semibold">{a.label}</span>
                          {a.hint && <span className={`text-[13px] leading-snug ${on ? "text-off" : "text-muted"}`}>{a.hint}</span>}
                        </label>
                      );
                    })}
                  {/* An odd last row keeps the hairline grid whole. */}
                  {actions.filter((a) => (a.group || "More") === g).length % 2 === 1 && (
                    <span aria-hidden="true" className="hidden bg-surface sm:block" />
                  )}
                </div>
              </fieldset>
            ))}
          </section>

        </div>
      </div>
    </Page>
  );
}

export function Back({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="flex min-h-11 flex-none cursor-pointer items-center gap-2 rounded-[6px] border border-border bg-surface px-2.5 font-ui text-sm font-semibold text-ink"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Macros
    </button>
  );
}

/** The key, drawn like a bound cap on the board (`--kb-*`); its light shows under the edge. */
function KeyCap({ label, color, lit }: { label: string; color: string | null; lit: boolean }) {
  const glow = color && (lit ? `0 10px 30px 2px ${color}, 0 0 0 2px ${color}` : `0 8px 20px -6px color-mix(in srgb, ${color} 55%, transparent)`);
  return (
    <div
      aria-hidden="true"
      className="relative size-[120px] rounded-[12px] transition-shadow duration-300 motion-reduce:transition-none"
      style={{
        background: "var(--kb-skirt-bound)",
        boxShadow: ["0 3px 0 var(--kb-shadow)", glow].filter(Boolean).join(", "),
      }}
    >
      <span
        className="absolute flex items-start justify-start font-pixel text-[32px] leading-none"
        style={{
          inset: "6px 11px 20px 11px",
          borderRadius: 9,
          padding: "10px 11px",
          background: "var(--kb-face-bound)",
          boxShadow: "inset 0 1px 0 var(--kb-rim-bound)",
          color: "var(--kb-legend-bound)",
        }}
      >
        {label}
      </span>
    </div>
  );
}
