import { useEffect, useState } from "react";
import { ErrorNote, InfoNote, Page, Section, card, outlineBtn, primaryBtn, sectionTitle } from "../macros/parts";
import { useAccount } from "../account/store";
import { useAdmin } from "./store";
import { adds, newerVersion, pluginApi, publish, usePlugins, type Manifest } from "../plugins/store";

/** Admins: approve people, publish plugins. Sending macros waits for an Inbox to land in (ADR 0051). */
export function Admin() {
  const userId = useAccount((s) => s.userId);
  const { load, error } = useAdmin();

  useEffect(() => {
    if (userId) void load();
  }, [userId, load]);

  return (
    <Page title="Admin">
      {error && (
        <div className="pt-6">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
      <People me={userId} />
      <PublishPlugin />
    </Page>
  );
}

function People({ me }: { me: string | null }) {
  const { people, setRole } = useAdmin();
  return (
    <Section title="People">
      {people.length === 0 && <p className="m-0 text-[15px] text-muted">No one has signed up yet.</p>}
      <ul className="m-0 flex w-full list-none flex-col divide-y divide-border border-y border-border p-0 empty:hidden">
        {people.map((p) => (
          <li key={p.id} className="flex min-h-12 flex-wrap items-center justify-between gap-3 py-1 text-[15px]">
            <span className="font-semibold">
              {p.label}
              <span className="ml-2 text-sm font-normal text-muted">
                {p.id === me ? "you" : p.role === "pending" ? "waiting for approval" : p.role}
              </span>
            </span>
            {p.id !== me &&
              (p.role === "pending" ? (
                <button type="button" onClick={() => void setRole(p.id, "user")} className={primaryBtn}>
                  Approve
                </button>
              ) : (
                <button type="button" onClick={() => void setRole(p.id, "pending")} className={outlineBtn}>
                  Remove access
                </button>
              ))}
          </li>
        ))}
      </ul>
    </Section>
  );
}

type Picked = { manifest: Uint8Array; sig: Uint8Array; exe: Uint8Array; m: Manifest };

/** Kiar's store (ADR 0034): pick the folder `pnpm plugin pack` made, see what goes up, publish.
 * The package is checked like the app checks a download before the preview shows. */
function PublishPlugin() {
  const { store, loadStore } = usePlugins();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadStore();
  }, [loadStore]);

  const pick = async (files: FileList | null) => {
    const byName = new Map(Array.from(files ?? [], (f) => [f.name, f]));
    const [manifest, sig, exe] = ["manifest.json", "manifest.sig", "plugin.exe"].map((n) => byName.get(n));
    setNote(null);
    setPicked(null);
    if (!manifest || !sig || !exe) {
      setNote({ ok: false, text: "That folder isn't a packed plugin: pick packed\\<id> from pnpm plugin pack <id>." });
      return;
    }
    try {
      const bytes = async (f: File) => new Uint8Array(await f.arrayBuffer());
      const p = { manifest: await bytes(manifest), sig: await bytes(sig), exe: await bytes(exe) };
      setPicked({ ...p, m: await pluginApi.check(p.manifest, p.sig, p.exe) });
    } catch (e) {
      setNote({ ok: false, text: String(e) });
    }
  };
  const send = async (p: Picked) => {
    setBusy(true);
    try {
      const m = await publish(p.manifest, p.sig, p.exe);
      setPicked(null);
      setNote({ ok: true, text: `${m.name} ${m.version} is in the store. Installed copies update the next time the app starts.` });
      void loadStore();
    } catch (e) {
      setNote({ ok: false, text: String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Publish a plugin" hint="Pick packed\<id>.">
      {picked ? (
        <PublishPreview
          picked={picked}
          live={store.find((r) => r.id === picked.m.id)?.version ?? null}
          busy={busy}
          onPublish={() => void send(picked)}
          onCancel={() => setPicked(null)}
        />
      ) : (
        <label className={`${outlineBtn} inline-flex items-center`}>
          Choose folder
          <input
            type="file"
            className="sr-only"
            {...{ webkitdirectory: "" }}
            onChange={(e) => {
              void pick(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {note && (note.ok ? <InfoNote>{note.text}</InfoNote> : <ErrorNote>{note.text}</ErrorNote>)}
    </Section>
  );
}

/** What goes up: the version against the store's, what it adds, how big. */
export function PublishPreview(props: {
  picked: { m: Manifest; exe: Uint8Array };
  /** The store's version now; null = new in the store. */
  live: string | null;
  busy: boolean;
  onPublish: () => void;
  onCancel: () => void;
}) {
  const { m, exe } = props.picked;
  const ok = props.live === null || newerVersion(m.version, props.live);
  return (
    <section aria-label={`Publish ${m.name}`} className={card}>
      <div className="flex flex-col gap-1">
        <h3 className={sectionTitle}>
          {m.name}{" "}
          <span className="font-ui text-sm font-semibold text-muted">
            {props.live ? `${props.live} → ${m.version}` : `${m.version}, new in the store`}
          </span>
        </h3>
        {m.description && <p className="m-0 text-sm leading-snug text-muted">{m.description}</p>}
      </div>
      <p className="m-0 text-sm leading-relaxed">
        <span className="font-semibold">Adds:</span> {adds(m).join(", ") || "nothing on keys"}
        {m.settings.length > 0 && (
          <span className="text-muted"> · Settings: {m.settings.map((s) => s.label).join(", ")}</span>
        )}
      </p>
      <p className="m-0 font-mono text-sm text-muted">plugin.exe · {(exe.length / 1_048_576).toFixed(1)} MB · signed by your key</p>
      {!ok && (
        <ErrorNote>
          The store already has {props.live}. Installed copies only move to a newer version: pnpm plugin pack {m.id}{" "}
          &lt;version&gt;.
        </ErrorNote>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={primaryBtn} disabled={!ok || props.busy} onClick={props.onPublish}>
          {props.busy ? "Publishing…" : `Publish ${m.version}`}
        </button>
        <button type="button" className={outlineBtn} disabled={props.busy} onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}
