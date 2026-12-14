// Settings → Plugins (ADR 0034): what's installed, on/off, each plugin's own buttons.
import { useEffect, useState } from "react";
import { ErrorNote, InfoNote, Page, Seg, Switch, card, field, outlineBtn, primaryBtn, sectionTitle } from "../macros/parts";
import { PLUGIN_LIGHT, useBoardPrefs, type PluginLight } from "../macros/boardPrefs";
import { useMacros } from "../macros/store";
import { useAccount } from "../account/store";
import { adds, pluginApi, usePlugins, watchPlugins, type PluginInfo, type Status, type StorePlugin } from "./store";

function statusText(s: Status): string {
  switch (s.kind) {
    case "running":
    case "off":
      return "";
    case "stopped":
      return `Stopped: ${s.why}`;
    case "refused":
      return `Blocked: ${s.why}`;
  }
}

export function Plugins({ onBack }: { onBack: () => void }) {
  const { plugins, store, error, load, loadStore } = usePlugins();
  const admin = useAccount((s) => s.role === "admin");
  const signedIn = useAccount((s) => s.role === "user" || s.role === "admin");
  useEffect(() => watchPlugins(), []);
  useEffect(() => {
    if (signedIn) void loadStore();
  }, [signedIn, loadStore]);
  const notInstalled = store.filter((r) => !plugins.some((p) => p.id === r.id));

  return (
    <Page
      title="Plugins"
      back={
        <button
          type="button"
          onClick={onBack}
          className="flex min-h-11 flex-none cursor-pointer items-center gap-2 rounded-[6px] border border-border bg-surface px-2.5 font-ui text-sm font-semibold text-ink"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Settings
        </button>
      }
    >
      <p className="mt-6 mb-6 max-w-[620px] text-[15px] leading-snug text-muted">
        Extras from Kiar's store, like Discord or the lights of your keyboard. Each runs as its own small program, and
        Macro tool only starts ones Kiar signed.
      </p>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-col gap-4">
        {plugins.length === 0 && <InfoNote>No plugins installed yet.</InfoNote>}
        {plugins.map((p) => (
          <PluginCard key={p.id} p={p} onChange={load} />
        ))}
      </div>
      <section aria-label="From the store" className="mt-8 flex flex-col gap-4 border-t border-border pt-7">
        <h2 className={sectionTitle}>From the store</h2>
        {!signedIn ? (
          <p className="m-0 text-sm text-muted">Sign in on the Account page to see Kiar's plugins.</p>
        ) : notInstalled.length === 0 ? (
          <p className="m-0 text-sm text-muted">You have every plugin in the store.</p>
        ) : (
          notInstalled.map((r) => <StoreCard key={r.id} row={r} />)
        )}
      </section>
      {admin && <InstallFolder onDone={load} />}
    </Page>
  );
}

function PluginCard({ p, onChange }: { p: PluginInfo; onChange: () => Promise<void> }) {
  const reload = useMacros((s) => s.load);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const m = p.manifest;
  const on = p.status.kind !== "off";

  const run = async (label: string, f: () => Promise<string | null>) => {
    setBusy(label);
    setNote(null);
    try {
      const text = await f();
      if (text) setNote({ ok: true, text });
    } catch (e) {
      setNote({ ok: false, text: String(e) });
    } finally {
      setBusy(null);
      await onChange();
    }
  };

  return (
    <section aria-label={m?.name ?? p.id} className={card}>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className={sectionTitle}>
            {m?.name ?? p.id} {m && <span className="font-ui text-sm font-semibold text-muted">{m.version}</span>}
            {p.dev && <span className="ml-2 rounded-[4px] bg-highlight px-1.5 py-0.5 align-[2px] font-ui text-xs font-semibold text-ink stay-light">Dev build</span>}
          </h2>
          {m?.description && <p className="m-0 text-sm leading-snug text-muted">{m.description}</p>}
          {(p.status.kind === "stopped" || p.status.kind === "refused") && (
            <p className="m-0 text-sm font-semibold text-danger">{statusText(p.status)}</p>
          )}
        </div>
        {p.status.kind !== "refused" && (
          <Switch
            on={on}
            label={m?.name ?? p.id}
            onToggle={() => void run("switch", async () => (await pluginApi.setOn(p.id, !on), null))}
          />
        )}
      </div>
      {m && adds(m).length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {adds(m).map((a) => (
            <li key={a} className="rounded-[6px] bg-chip px-2.5 py-1 text-[13px] font-semibold">
              {a}
            </li>
          ))}
        </ul>
      )}
      {m?.actions.some((a) => a.switch) && <LightPick plugin={p.id} />}
      <div className="flex flex-wrap gap-2">
        {p.status.kind === "running" &&
          m?.settings.map((s) => (
            <button
              key={s.id}
              type="button"
              className={outlineBtn}
              disabled={busy !== null}
              onClick={() =>
                void run(s.id, async () => {
                  const [message, added] = await pluginApi.setting(p.id, s.id);
                  if (added > 0) await reload();
                  return message;
                })
              }
            >
              {busy === s.id ? "Working…" : s.label}
            </button>
          ))}
        <button
          type="button"
          className={`${outlineBtn} ml-auto`}
          disabled={busy !== null}
          onClick={() => void run("remove", async () => (await pluginApi.remove(p.id), null))}
        >
          Remove
        </button>
      </div>
      {note && (note.ok ? <InfoNote>{note.text}</InfoNote> : <ErrorNote>{note.text}</ErrorNote>)}
    </section>
  );
}

function StoreCard({ row }: { row: StorePlugin }) {
  const install = usePlugins((s) => s.install);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section aria-label={row.name} className={card}>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className={sectionTitle}>
            {row.name} <span className="font-ui text-sm font-semibold text-muted">{row.version}</span>
          </h3>
          {row.description && <p className="m-0 text-sm leading-snug text-muted">{row.description}</p>}
        </div>
        <button
          type="button"
          className={primaryBtn}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            install(row)
              .catch((e: unknown) => setError(String(e)))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? "Installing…" : "Install"}
        </button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </section>
  );
}

/** Kiar only: try a signed package before it goes to the store. */
function InstallFolder({ onDone }: { onDone: () => Promise<void> }) {
  const [path, setPath] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const install = async () => {
    try {
      const m = await pluginApi.installFolder(path.trim());
      setNote({ ok: true, text: `${m.name} ${m.version} installed.` });
      setPath("");
    } catch (e) {
      setNote({ ok: false, text: String(e) });
    }
    await onDone();
  };
  return (
    <section aria-label="Install from a folder" className="mt-8 flex flex-col gap-3 border-t border-border pt-7">
      <h2 className={sectionTitle}>Install from a folder</h2>
      <p className="m-0 text-sm leading-snug text-muted">
        Only you see this. A folder made by <code>node scripts/plugin.mjs pack</code>, to try a plugin before you publish
        it. It's checked like any download.
      </p>
      <div className="flex w-full flex-wrap gap-2">
        <input
          className={`${field} min-w-0 flex-1`}
          aria-label="Plugin folder"
          placeholder="D:\Coding\script-tool\packed\logitech"
          value={path}
          onChange={(e) => setPath(e.target.value)}
        />
        <button type="button" className={primaryBtn} disabled={!path.trim()} onClick={() => void install()}>
          Install
        </button>
      </div>
      {note && (note.ok ? <InfoNote>{note.text}</InfoNote> : <ErrorNote>{note.text}</ErrorNote>)}
    </section>
  );
}

/** How a key lights while it's on: a colour, steady or pulsing. */
export function LightEdit({ light, onChange, label }: { light: PluginLight; onChange: (l: PluginLight) => void; label: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <input
        type="color"
        aria-label={`${label}: colour`}
        value={light.color}
        onChange={(e) => onChange({ ...light, color: e.target.value })}
        className="box-border min-h-11 w-14 cursor-pointer rounded-[6px] border-[1.5px] border-border bg-surface p-1"
      />
      <Seg<"steady" | "pulse">
        label={`${label}: animation`}
        value={light.pulse ? "pulse" : "steady"}
        options={[
          { value: "steady", label: "Steady" },
          { value: "pulse", label: "Pulse" },
        ]}
        onPick={(v) => onChange({ ...light, pulse: v === "pulse" })}
      />
    </div>
  );
}

/** A plugin's default light for its keys that are on (Discord muted): steady red unless changed. */
function LightPick({ plugin }: { plugin: string }) {
  const light = useBoardPrefs((s) => s.pluginLight[plugin] ?? PLUGIN_LIGHT);
  const put = (l: PluginLight) => useBoardPrefs.getState().set({ pluginLight: { ...useBoardPrefs.getState().pluginLight, [plugin]: l } });
  const changed = light.color.toLowerCase() !== PLUGIN_LIGHT.color || light.pulse !== PLUGIN_LIGHT.pulse;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-muted">Keys that are on light up like this, unless a key has its own</span>
      <div className="flex flex-wrap items-center gap-2.5">
        <LightEdit light={light} onChange={put} label="Keys that are on" />
        {changed && (
          <button type="button" className={outlineBtn} onClick={() => put(PLUGIN_LIGHT)}>
            Back to steady red
          </button>
        )}
      </div>
    </div>
  );
}
