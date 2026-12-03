import { useEffect, useState } from "react";
import { outlineBtn } from "../macros/parts";
import { useAccount } from "./store";
import { syncNow, useSync } from "../cloud/sync";

const card = "box-border flex w-full flex-col gap-4 rounded-2xl border border-border bg-surface p-6";
const field =
  "min-h-11 rounded-[10px] border-2 border-border bg-surface px-3 font-ui text-[15px] text-ink outline-none focus:border-lens";
const primaryBtn =
  "min-h-11 cursor-pointer rounded-[10px] border-none bg-lens px-[18px] font-ui text-[15px] font-bold whitespace-nowrap text-surface disabled:cursor-default disabled:bg-off";

export function Account() {
  const { email, role, refresh } = useAccount();

  // The role may have changed since (an admin approved this account).
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <main className="mx-auto box-border flex w-full max-w-[560px] flex-col gap-6 px-8 pt-6 pb-8">
      <h1 className="m-0 font-heading text-[28px] leading-none font-extrabold tracking-[-0.02em]">Account</h1>
      {email ? <SignedIn email={email} pending={role === "pending"} /> : <SignIn />}
    </main>
  );
}

function SignIn() {
  const { sendCode, verify, error } = useAccount();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = (work: () => Promise<unknown>) => async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    setBusy(true);
    await work();
    setBusy(false);
  };

  const send = submit(async () => {
    if (await sendCode(email.trim())) setSentTo(email.trim());
  });
  const check = submit(() => verify(sentTo ?? "", code.trim()));

  return (
    <section aria-label="Sign in" className={card}>
      <p className="m-0 text-[15px] text-muted">
        Sign in to keep your macros on all your PCs and to get macros friends share with you. No password: we email
        you a 6-digit code.
      </p>
      {sentTo === null ? (
        <form onSubmit={(e) => void send(e)} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
          </label>
          <button type="submit" disabled={busy || !email.trim()} className={primaryBtn}>
            Send code
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => void check(e)} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            Code sent to {sentTo}
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${field} font-mono tracking-[0.3em]`}
            />
          </label>
          <button type="submit" disabled={busy || code.trim().length < 6} className={primaryBtn}>
            Sign in
          </button>
          <button type="button" onClick={() => setSentTo(null)} className={outlineBtn}>
            Use another email
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="m-0 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold text-lens-ink">
          {error}
        </p>
      )}
    </section>
  );
}

function SignedIn({ email, pending }: { email: string; pending: boolean }) {
  const { devices, deviceId, signOut, error } = useAccount();
  return (
    <>
      <section aria-label="Signed in" className={card}>
        <p className="m-0 text-[15px]">
          Signed in as <b>{email}</b>
        </p>
        {pending && (
          <p className="m-0 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold text-lens-ink">
            Waiting for approval. An admin has to let your account in before you can sync or get shared macros.
          </p>
        )}
        {error && (
          <p role="alert" className="m-0 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold text-lens-ink">
            {error}
          </p>
        )}
        {!pending && <SyncStatus />}
        <button type="button" onClick={() => void signOut()} className={`${outlineBtn} self-start`}>
          Sign out
        </button>
      </section>
      {!pending && devices.length > 0 && (
        <section aria-label="Your PCs" className={card}>
          <h2 className="m-0 font-heading text-lg font-extrabold">Your PCs</h2>
          <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
            {devices.map((d) => (
              <li key={d.id} className="flex min-h-11 items-center justify-between gap-3 text-[15px]">
                <span className="font-bold">
                  {d.name}
                  {d.id === deviceId && <span className="ml-2 text-sm font-normal text-muted">this PC</span>}
                </span>
                <span className="text-sm text-muted">{new Date(d.last_seen).toLocaleDateString()}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function SyncStatus() {
  const { syncing, at, error } = useSync();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 flex-1 text-[15px] text-muted">
          Your macros sync to all your PCs.{" "}
          {syncing ? "Syncing…" : at ? `Last synced ${new Date(at).toLocaleTimeString()}.` : ""}
        </p>
        <button type="button" disabled={syncing} onClick={() => void syncNow()} className={outlineBtn}>
          Sync now
        </button>
      </div>
      {error && (
        <p role="alert" className="m-0 rounded-xl bg-lens-soft px-4 py-3 text-sm font-bold whitespace-pre-line text-lens-ink">
          Some macros didn't sync: {error}
        </p>
      )}
    </div>
  );
}
