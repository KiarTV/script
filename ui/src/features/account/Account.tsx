import { useEffect, useState } from "react";
import { ErrorNote, InfoNote, Page, Section, field, outlineBtn, primaryBtn } from "../macros/parts";
import { useAccount } from "./store";
import { syncNow, useSync } from "../cloud/sync";

export function Account() {
  const { email, role, refresh } = useAccount();

  // The role may have changed since (an admin approved this account).
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <Page title="Account">
      {email ? <SignedIn email={email} pending={role === "pending"} /> : <SignIn />}
    </Page>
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
    <Section
      title="Sign in"
      hint="Keep your macros on all your PCs and get macros friends send you. No password: we email you a 6-digit code."
    >
      {sentTo === null ? (
        <form onSubmit={(e) => void send(e)} className="flex w-full max-w-[400px] flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
          </label>
          <button type="submit" disabled={busy || !email.trim()} className={primaryBtn}>
            Send code
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => void check(e)} className="flex w-full max-w-[400px] flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Code sent to {sentTo}
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${field} font-pixel text-[16px] tracking-[0.25em]`}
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
      {error && <ErrorNote>{error}</ErrorNote>}
    </Section>
  );
}

function SignedIn({ email, pending }: { email: string; pending: boolean }) {
  const { devices, deviceId, signOut, error } = useAccount();
  return (
    <>
      <Section title="Signed in" hint={email}>
        {pending && (
          <InfoNote>
            Waiting for approval. An admin has to let your account in before you can sync or get shared macros.
          </InfoNote>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
        {!pending && <SyncStatus />}
        <button type="button" onClick={() => void signOut()} className={outlineBtn}>
          Sign out
        </button>
      </Section>
      {!pending && devices.length > 0 && (
        <Section title="Your PCs" hint="Every PC signed in to this account. Your macros sync between them.">
          <ul className="m-0 flex w-full list-none flex-col divide-y divide-border border-y border-border p-0">
            {devices.map((d) => (
              <li key={d.id} className="flex min-h-12 items-center justify-between gap-3 text-[15px]">
                <span className="font-semibold">
                  {d.name}
                  {d.id === deviceId && <span className="ml-2 text-sm font-normal text-muted">this PC</span>}
                </span>
                <span className="text-sm text-muted tabular-nums">
                  Last seen {new Date(d.last_seen).toLocaleDateString()}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function SyncStatus() {
  const { syncing, at, error } = useSync();
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 flex-1 text-[15px] text-muted">
          Your macros sync to all your PCs.{" "}
          {syncing ? "Syncing…" : at ? `Last synced ${new Date(at).toLocaleTimeString()}.` : ""}
        </p>
        <button type="button" disabled={syncing} onClick={() => void syncNow()} className={outlineBtn}>
          Sync now
        </button>
      </div>
      {error && <ErrorNote>Some macros didn't sync: {error}</ErrorNote>}
    </div>
  );
}
