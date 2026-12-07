import { useEffect, useState } from "react";
import { ErrorNote, InfoNote, Page, Section, field, outlineBtn, primaryBtn } from "../macros/parts";
import { useMacros } from "../macros/store";
import { useAccount } from "../account/store";
import { useAdmin, type SharingMode } from "./store";
import { errText } from "../cloud/client";
import { publish } from "../plugins/store";

/** Admins: send macros, approve people, choose who can send. Others who may send: only the first. */
export function Admin() {
  const { userId, role } = useAccount();
  const { load, error } = useAdmin();
  const admin = role === "admin";

  useEffect(() => {
    if (userId) void load(userId, admin);
  }, [userId, admin, load]);

  return (
    <Page title={admin ? "Admin" : "Send"}>
      {error && (
        <div className="pt-6">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
      <Send />
      {admin && <People me={userId} />}
      {admin && <WhoCanSend />}
      {admin && <PublishPlugin />}
    </Page>
  );
}

function Send() {
  const macros = useMacros((s) => s.macros);
  const { recipients, send } = useAdmin();
  const [macroId, setMacroId] = useState("");
  const [to, setTo] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const picked = macros.find((m) => m.id === macroId);

  const go = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      const v = await send(picked.id, to);
      const n = to.length === 1 ? "1 person" : `${to.length} people`;
      setResult({ ok: true, text: `Sent ${picked.name} (version ${v}) to ${n}. It waits in their Inbox until they install it.` });
      setTo([]);
    } catch (e) {
      setResult({ ok: false, text: errText(e) });
    }
    setBusy(false);
  };

  return (
    <Section title="Send a macro" hint="It waits in their Inbox. Nothing runs until they look at it and install it.">
      <label className="flex w-full max-w-[400px] flex-col gap-1.5 text-sm font-semibold">
        Macro
        <select
          value={macroId}
          onChange={(e) => {
            setMacroId(e.target.value);
            setResult(null);
          }}
          className={field}
        >
          <option value="">Pick one of your macros</option>
          {macros.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="m-0 flex flex-col gap-1 border-none p-0">
        <legend className="mb-1.5 p-0 text-sm font-semibold">To</legend>
        {recipients.length === 0 ? (
          <p className="m-0 text-[15px] text-muted">No one to send to yet. Approved friends show up here.</p>
        ) : (
          recipients.map((p) => (
            <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
              <input
                type="checkbox"
                checked={to.includes(p.id)}
                onChange={(e) => setTo(e.target.checked ? [...to, p.id] : to.filter((x) => x !== p.id))}
                className="size-5 accent-ink"
              />
              {p.label}
            </label>
          ))
        )}
      </fieldset>
      <button
        type="button"
        disabled={busy || !picked || to.length === 0}
        onClick={() => void go()}
        className={primaryBtn}
      >
        {busy ? "Sending…" : "Send to their Inbox"}
      </button>
      {result && (result.ok ? <InfoNote>{result.text}</InfoNote> : <ErrorNote>{result.text}</ErrorNote>)}
    </Section>
  );
}

function People({ me }: { me: string | null }) {
  const { people, setRole } = useAdmin();
  return (
    <Section title="People" hint="New sign-ups wait here until you approve them. Only approved people can sync or get macros.">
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

const MODES: [SharingMode, string, string][] = [
  ["admin_only", "Only admins", "Only you can send macros to others."],
  ["everyone", "Everyone approved", "Approved people can send their own macros to each other too."],
];

function WhoCanSend() {
  const { mode, setMode } = useAdmin();
  return (
    <Section title="Who can send macros">
      {MODES.map(([value, label, hint]) => (
        <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px]">
          <input
            type="radio"
            name="sharing-mode"
            checked={mode === value}
            onChange={() => void setMode(value)}
            className="mt-0.5 size-5 accent-ink"
          />
          <span>
            <b className="font-semibold">{label}</b>
            <span className="block text-sm text-muted">{hint}</span>
          </span>
        </label>
      ))}
    </Section>
  );
}

/** Kiar's store (ADR 0034): a folder from `node scripts/plugin.mjs pack`, checked like the app
 * checks a download, then uploaded. Everyone signed in gets it; installed copies update. */
function PublishPlugin() {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (files: FileList | null) => {
    const byName = new Map(Array.from(files ?? [], (f) => [f.name, f]));
    const [manifest, sig, exe] = ["manifest.json", "manifest.sig", "plugin.exe"].map((n) => byName.get(n));
    if (!manifest || !sig || !exe) {
      setNote({ ok: false, text: "Pick all three files of the packed folder: plugin.exe, manifest.json and manifest.sig." });
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const bytes = async (f: File) => new Uint8Array(await f.arrayBuffer());
      const m = await publish(await bytes(manifest), await bytes(sig), await bytes(exe));
      setNote({ ok: true, text: `${m.name} ${m.version} is in the store. Installed copies update the next time the app starts.` });
    } catch (e) {
      setNote({ ok: false, text: String(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      title="Publish a plugin"
      hint="Pick the three files node scripts/plugin.mjs pack made. Only packages your key signed go up."
    >
      <label className={`${outlineBtn} inline-flex items-center ${busy ? "pointer-events-none text-muted" : ""}`}>
        {busy ? "Publishing…" : "Choose files"}
        <input
          type="file"
          multiple
          className="sr-only"
          accept=".exe,.json,.sig"
          disabled={busy}
          onChange={(e) => {
            void pick(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {note && (note.ok ? <InfoNote>{note.text}</InfoNote> : <ErrorNote>{note.text}</ErrorNote>)}
    </Section>
  );
}
