// App updates from GitHub Releases (ADR 0041): checked once at start, installed on a click.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { create } from "zustand";
import { Toast } from "../macros/editor/MacroEditor";
import { outlineBtn } from "../macros/parts";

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
  check: async () => {
    set({ checking: true, error: null });
    try {
      set({ next: await invoke<string | null>("update_check") });
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ checking: false });
    }
  },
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
  useEffect(() => void useUpdate.getState().check(), []);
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
    <div className="flex flex-col gap-3">
      <span className="text-[13px] font-semibold">This is version {version}</span>
      {line && <span className="text-[13px] text-muted">{line}</span>}
      <div>
        {next ? (
          <button type="button" className={outlineBtn} disabled={installing} onClick={() => void install()}>
            {installing ? "Updating…" : "Update and restart"}
          </button>
        ) : (
          <button
            type="button"
            className={outlineBtn}
            disabled={checking}
            onClick={() => void check().then(() => setChecked(true))}
          >
            {checking ? "Checking…" : "Check now"}
          </button>
        )}
      </div>
    </div>
  );
}
