import { create } from "zustand";
import { supabase } from "../cloud/client";
import { syncNow } from "../cloud/sync";
import type { Role } from "../account/store";

export interface Person {
  id: string;
  /** Only admins see emails; others see the name part. */
  label: string;
  role: Role;
}

export type SharingMode = "admin_only" | "everyone";

interface AdminState {
  /** Approved people a macro can be sent to (you excluded). */
  recipients: Person[];
  /** Everyone, for approving (admins only). */
  people: Person[];
  mode: SharingMode;
  error: string | null;
  load: (me: string, admin: boolean) => Promise<void>;
  setRole: (id: string, role: Role) => Promise<void>;
  setMode: (mode: SharingMode) => Promise<void>;
  /** Drops the macro's newest synced version into each person's Inbox; returns that version. */
  send: (localId: string, to: string[]) => Promise<number>;
}

const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};

export const useAdmin = create<AdminState>((set) => ({
  recipients: [],
  people: [],
  mode: "admin_only",
  error: null,

  load: async (me, admin) => {
    try {
      const [profiles, settings, users] = await Promise.all([
        supabase.from("profiles").select("id, display_name, role").neq("role", "pending").neq("id", me),
        supabase.from("app_settings").select("sharing_mode").single(),
        admin ? supabase.rpc("admin_users") : Promise.resolve({ data: [], error: null }),
      ]);
      fail(profiles.error ?? settings.error ?? users.error);
      const emails = new Map((users.data ?? []).map((u) => [u.id, u.email]));
      set({
        recipients: (profiles.data ?? [])
          .map((p) => ({ id: p.id, label: emails.get(p.id) ?? p.display_name, role: p.role }))
          .sort((a, b) => a.label.localeCompare(b.label)),
        people: (users.data ?? []).map((u) => ({ id: u.id, label: u.email, role: u.role })),
        mode: settings.data?.sharing_mode === "everyone" ? "everyone" : "admin_only",
        error: null,
      });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  setRole: async (id, role) => {
    const { error } = await supabase.rpc("set_role", { target: id, new_role: role });
    if (error) return set({ error: error.message });
    set((s) => ({ people: s.people.map((p) => (p.id === id ? { ...p, role } : p)), error: null }));
  },

  setMode: async (mode) => {
    const { error } = await supabase.from("app_settings").update({ sharing_mode: mode }).eq("id", true);
    set(error ? { error: error.message } : { mode, error: null });
  },

  send: async (localId, to) => {
    await syncNow(); // what's sent is what's synced, so the latest edit goes along
    const r = await supabase.from("macros").select("uid, latest_version").eq("local_id", localId).maybeSingle();
    fail(r.error);
    if (!r.data || r.data.latest_version === 0)
      throw new Error("This macro isn't synced yet. Check Account for sync problems, then try again.");
    const { uid, latest_version } = r.data;
    const ins = await supabase
      .from("shares")
      .insert(to.map((id) => ({ macro_uid: uid, version: latest_version, to_user: id })));
    fail(ins.error);
    return latest_version;
  },
}));
