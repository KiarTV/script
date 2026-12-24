// Keeps your own macros the same on all your PCs (ADR 0012). Each macro's content hash is
// compared three ways: here now, here at the last sync (the base), and the newest version
// in the cloud. Nothing is ever lost: versions are never changed, so a push on top of
// someone else's push leaves theirs as the previous version.
import { create } from "zustand";
import { errText, supabase } from "./client";
import type { Database, Json } from "./database.types";
import { api } from "../macros/api";
import { useMacros } from "../macros/store";
import { useAccount, type Role } from "../account/store";
import type { Macro } from "../macros/types";

export type SyncAction = "none" | "push" | "pull" | "delete_local" | "delete_remote";
type RemoteRow = Pick<
  Database["public"]["Tables"]["macros"]["Row"],
  "uid" | "local_id" | "latest_version" | "latest_hash" | "deleted"
>;

/** null = not there (no local macro / never synced here / not in the cloud). */
export function decide(
  local: string | null,
  base: string | null,
  remote: { hash: string | null; deleted: boolean } | null,
): SyncAction {
  if (!remote) return local ? "push" : "none";
  if (remote.deleted) {
    if (!local) return "none";
    return local === base ? "delete_local" : "push"; // changed here since: keep it
  }
  if (remote.hash === null) return local ? "push" : "none"; // an earlier push didn't finish
  if (!local) return base === remote.hash ? "delete_remote" : "pull"; // an edit elsewhere beats a delete here
  if (local === remote.hash) return "none";
  return local === base ? "pull" : "push";
}

/** The same JSON whatever the key order (the cloud's jsonb reorders keys). */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

async function sha256(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface Snapshot {
  hash: string;
  /** picture name → sha256 */
  shas: Record<string, string>;
  bytes: Record<string, Uint8Array<ArrayBuffer>>;
}

/** On/off is per PC, so it isn't part of the content. */
async function snapshot(m: Macro): Promise<Snapshot> {
  const shas: Record<string, string> = {};
  const bytes: Record<string, Uint8Array<ArrayBuffer>> = {};
  for (const name of m.assets) {
    const b = new Uint8Array(await api.templateBytes(m.id, name)); // the file as is: no decode/encode
    bytes[name] = b;
    shas[name] = await sha256(b);
  }
  const hash = await sha256(new TextEncoder().encode(stable({ macro: { ...m, enabled: false }, pictures: shas })));
  return { hash, shas, bytes };
}

const bucket = () => supabase.storage.from("macro-assets");

async function push(userId: string, m: Macro, s: Snapshot, r: RemoteRow | null) {
  for (const name of Object.keys(s.bytes)) {
    // Pictures are named by content, so one that's already there is the same picture.
    const up = await bucket().upload(`${userId}/${s.shas[name]}.png`, new Blob([s.bytes[name]], { type: "image/png" }));
    if (up.error && !/exist|duplicate/i.test(up.error.message)) throw up.error;
  }
  let uid = r?.uid;
  if (!uid) {
    const ins = await supabase.from("macros").insert({ local_id: m.id, name: m.name }).select("uid").single();
    if (ins.error) throw ins.error;
    uid = ins.data.uid;
  }
  const version = (r?.latest_version ?? 0) + 1;
  const v = await supabase
    .from("macro_versions")
    .insert({ macro_uid: uid, version, body: m as unknown as NonNullable<Json>, assets: s.shas, hash: s.hash });
  if (v.error) throw v.error;
  const u = await supabase
    .from("macros")
    .update({ name: m.name, latest_version: version, latest_hash: s.hash, deleted: false, updated_at: new Date().toISOString() })
    .eq("uid", uid);
  if (u.error) throw u.error;
}

async function pull(userId: string, r: RemoteRow, here: Macro | null) {
  const v = await supabase
    .from("macro_versions")
    .select("body, assets")
    .eq("macro_uid", r.uid)
    .eq("version", r.latest_version)
    .single();
  if (v.error) throw v.error;
  const body = v.data.body as unknown as Macro;
  const assets: [string, number[]][] = [];
  for (const [name, sha] of Object.entries(v.data.assets as Record<string, string>)) {
    const d = await bucket().download(`${userId}/${sha}.png`);
    if (d.error) throw d.error;
    assets.push([name, [...new Uint8Array(await d.data.arrayBuffer())]]);
  }
  await api.putMacro({ ...body, enabled: here?.enabled ?? body.enabled }, assets);
}

export const useSync = create<{ syncing: boolean; at: number | null; error: string | null }>(() => ({
  syncing: false,
  at: null,
  error: null,
}));

async function run(userId: string) {
  useSync.setState({ syncing: true });
  const errors: string[] = [];
  try {
    const remote = await supabase.from("macros").select("uid, local_id, latest_version, latest_hash, deleted");
    if (remote.error) throw remote.error;
    const rows = new Map(remote.data.map((r) => [r.local_id, r]));
    // Straight from the files, never a half-loaded list: an empty list here would read as
    // "deleted on this PC".
    const locals = await api.listMacros();
    const baseKey = `sync-base:${userId}`;
    const base = new Map(Object.entries(JSON.parse(localStorage.getItem(baseKey) ?? "{}") as Record<string, string>));
    let changedHere = false;

    for (const id of new Set([...locals.map((m) => m.id), ...rows.keys()])) {
      const m = locals.find((x) => x.id === id) ?? null;
      const r = rows.get(id) ?? null;
      try {
        const s = m ? await snapshot(m) : null;
        const act = decide(s?.hash ?? null, base.get(id) ?? null, r && { hash: r.latest_hash, deleted: r.deleted });
        if (act === "push" && m && s) await push(userId, m, s, r);
        if (act === "pull" && r) await pull(userId, r, m);
        if (act === "delete_local") await api.deleteMacro(id);
        if (act === "delete_remote" && r) {
          const d = await supabase.from("macros").update({ deleted: true }).eq("uid", r.uid);
          if (d.error) throw d.error;
        }
        changedHere ||= act === "pull" || act === "delete_local";
        const now = act === "pull" ? r?.latest_hash : act === "push" || act === "none" ? s?.hash : null;
        if (now) base.set(id, now);
        else base.delete(id);
      } catch (e) {
        errors.push(`${m?.name ?? id}: ${errText(e)}`);
      }
    }
    localStorage.setItem(baseKey, JSON.stringify(Object.fromEntries(base)));
    if (changedHere) {
      reloading = true;
      await useMacros.getState().load().finally(() => (reloading = false));
    }
  } catch (e) {
    errors.push(errText(e));
  }
  useSync.setState({ syncing: false, at: Date.now(), error: errors.length ? errors.join("\n") : null });
}

let running: Promise<void> | null = null;
/** The list is reloading after a pull: that isn't an edit to sync. */
let reloading = false;
let again = false;

/** Syncs now if signed in and approved; a request during a sync runs once more after it. */
export async function syncNow(): Promise<void> {
  const { userId, role } = useAccount.getState();
  if (!userId || !approved(role)) return;
  if (running) {
    again = true;
    return running;
  }
  running = run(userId).finally(() => {
    running = null;
    if (again) {
      again = false;
      void syncNow();
    }
  });
  return running;
}

const approved = (role: Role | null) => role === "user" || role === "admin";

/** Syncs once the account is approved, and a moment after any macro changes. */
export function startSync(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const offAccount = useAccount.subscribe((s, p) => {
    if (approved(s.role) && !approved(p.role)) void syncNow();
  });
  const offMacros = useMacros.subscribe((s, p) => {
    if (s.macros === p.macros || reloading) return;
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), 2000);
  });
  return () => {
    clearTimeout(timer);
    offAccount();
    offMacros();
  };
}
