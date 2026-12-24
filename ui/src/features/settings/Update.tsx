// App updates from GitHub Releases (ADR 0041): checked once at start, installed on a click.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { create } from "zustand";
import { Toast } from "../macros/editor/MacroEditor";
import { Row, outlineBtn } from "../macros/parts";
import { useAccount } from "../account/store";

/** Admin accounts get every build between releases, from the beta release (ADR 0049). */
const onBeta = () => useAccount.getState().role === "admin";
/** One check at a time, so a slow check from before the account loaded can't win. */
let checks = Promise.resolve();

type UpdateState = {
  /** The newer version, once a check found one. */
  next: string | null;
  checking: boolean;
  installing: boolean;
  error: string | null;
  dismissed: boolean;
  check: () => Promise<void>;
  install: () => Promise<void>;
};

export const useUpdate = create<UpdateState>((set) => ({
  next: null,
  checking: false,
  installing: false,
  error: null,
  dismissed: false,
  check: () =>
    (checks = checks.then(async () => {
      set({ checking: true, error: null });
      try {
        set({ next: await invoke<string | null>("update_check", { beta: onBeta() }) });
      } catch (e) {
        set({ error: String(e) });
      } finally {
        set({ checking: false });
      }
    })),
  install: async () => {
    set({ installing: true, error: null });
    try {
      await invoke("update_install"); // Windows closes the app here; it comes back updated.
    } catch (e) {
      set({ installing: false, error: String(e) });
    }
  },
}));

/** Bottom-right note when a new version is ready. Offline or no update: nothing shows. */
export function UpdateToast() {
  const { next, installing, dismissed, install } = useUpdate();
  // Again once the account turns out to be an admin's: then from the beta release.
  const beta = useAccount((s) => s.role === "admin");
  useEffect(() => void useUpdate.getState().check(), [beta]);
  if (!next || dismissed) return null;
  return (
    <div className="pointer-events-none fixed right-5 bottom-5 z-40">
      <Toast
        tone="notice"
        onClose={() => useUpdate.setState({ dismissed: true })}
        action={installing ? undefined : { label: "Update and restart", onClick: () => void install() }}
      >
        {installing ? `Getting version ${next}…` : `Version ${next} is ready.`}
      </Toast>
    </div>
  );
}

/** Settings → Updates: this version, and a check on demand. */
export function UpdateSettings() {
  const { next, checking, installing, error, check, install } = useUpdate();
  const beta = useAccount((s) => s.role === "admin");
  const [version, setVersion] = useState("");
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);
  const line = error
    ? `Couldn't check: ${error}`
    : next
      ? `Version ${next} is ready.`
      : checked && !checking
        ? "You have the newest version."
        : "";
  return (
    <Row label="Updates" hint={`This is version ${version}${beta ? ", and you get beta builds" : ""}. ${line || "New versions come on their own: a note shows when one is ready."}`}>
      {next ? (
        <button type="button" className={outlineBtn} disabled={installing} onClick={() => void install()}>
          {installing ? "Updating…" : "Update and restart"}
        </button>
      ) : (
        <button type="button" className={outlineBtn} disabled={checking} onClick={() => void check().then(() => setChecked(true))}>
          {checking ? "Checking…" : "Check now"}
        </button>
      )}
    </Row>
  );
}
