import { useEffect, useState } from "react";
import { outlineBtn } from "../macros/parts";
import { useMacros } from "../macros/store";
import { useAccount } from "../account/store";
import { useAdmin, type SharingMode } from "./store";

const card = "box-border flex w-full flex-col gap-4 rounded-2xl border border-border bg-surface p-6";
const h2 = "m-0 font-heading text-lg font-extrabold";
const primaryBtn =
  "min-h-11 cursor-pointer rounded-[10px] border-none bg-lens px-[18px] font-ui text-[15px] font-bold whitespace-nowrap text-surface disabled:cursor-default disabled:bg-off";
const alert = "m-0 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold text-lens-ink";

/** Admins: send macros, approve people, choose who can send. Others who may send: only the first. */
export function Admin() {
  const { userId, role } = useAccount();
  const { load, error } = useAdmin();
  const admin = role === "admin";

  useEffect(() => {
    if (userId) void load(userId, admin);
  }, [userId, admin, load]);

  return (
    <main className="mx-auto box-border flex w-full max-w-[720px] flex-col gap-6 px-8 pt-6 pb-8">
      <h1 className="m-0 font-heading text-[28px] leading-none font-extrabold tracking-[-0.02em]">
        {admin ? "Admin" : "Send"}
      </h1>
      {error && (
        <p role="alert" className={alert}>
          {error}
        </p>
      )}
      <Send />
      {admin && <People me={userId} />}
      {admin && <WhoCanSend />}
    </main>
  );
}

function Send() {
  const macros = useMacros((s) => s.macros);
  const { recipients, send } = useAdmin();
  const [macroId, setMacroId] = useState("");
  const [to, setTo] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const picked = macros.find((m) => m.id === macroId);

  const go = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      const v = await send(picked.id, to);
      const n = to.length === 1 ? "1 person" : `${to.length} people`;
      setResult(`Sent ${picked.name} (version ${v}) to ${n}. It waits in their Inbox until they install it.`);
      setTo([]);
    } catch (e) {
      setResult(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  return (
    <section aria-label="Send a macro" className={card}>
      <h2 className={h2}>Send a macro</h2>
      <label className="flex flex-col gap-1.5 text-sm font-bold">
        Macro
        <select
          value={macroId}
          onChange={(e) => {
            setMacroId(e.target.value);
            setResult(null);
          }}
          className="min-h-11 rounded-[10px] border-2 border-border bg-surface px-3 font-ui text-[15px] text-ink outline-none focus:border-lens"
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
        <legend className="mb-1.5 p-0 text-sm font-bold">To</legend>
        {recipients.length === 0 ? (
          <p className="m-0 text-[15px] text-muted">No one to send to yet. Approved friends show up here.</p>
        ) : (
          recipients.map((p) => (
            <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
              <input
                type="checkbox"
                checked={to.includes(p.id)}
                onChange={(e) => setTo(e.target.checked ? [...to, p.id] : to.filter((x) => x !== p.id))}
                className="size-5 accent-lens"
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
        className={`${primaryBtn} self-start`}
      >
        {busy ? "Sending…" : "Send to their Inbox"}
      </button>
      {result && (
        <p role="status" className={alert}>
          {result}
        </p>
      )}
    </section>
  );
}

function People({ me }: { me: string | null }) {
  const { people, setRole } = useAdmin();
  return (
    <section aria-label="People" className={card}>
      <h2 className={h2}>People</h2>
      <p className="m-0 text-[15px] text-muted">
        New sign-ups wait here until you approve them. Only approved people can sync or get macros.
      </p>
      <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
        {people.map((p) => (
          <li key={p.id} className="flex min-h-12 flex-wrap items-center justify-between gap-3 py-1 text-[15px]">
            <span className="font-bold">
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
    </section>
  );
}

const MODES: [SharingMode, string, string][] = [
  ["admin_only", "Only admins", "Only you can send macros to others."],
  ["everyone", "Everyone approved", "Approved people can send their own macros to each other too."],
];

function WhoCanSend() {
  const { mode, setMode } = useAdmin();
  return (
    <section aria-label="Who can send macros" className={card}>
      <h2 className={h2}>Who can send macros</h2>
      {MODES.map(([value, label, hint]) => (
        <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px]">
          <input
            type="radio"
            name="sharing-mode"
            checked={mode === value}
            onChange={() => void setMode(value)}
            className="mt-1 size-5 accent-lens"
          />
          <span>
            <b>{label}</b>
            <span className="block text-sm text-muted">{hint}</span>
          </span>
        </label>
      ))}
    </section>
  );
}
