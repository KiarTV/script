import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { supabase } from "../cloud/client";
import type { Database } from "../cloud/database.types";

export type Role = Database["public"]["Enums"]["user_role"];
export type Device = Database["public"]["Tables"]["devices"]["Row"];

interface AccountState {
  userId: string | null;
  email: string | null;
  /** null until the profile has loaded. */
  role: Role | null;
  /** May send macros to others (admins, or everyone approved when the admin allows it). */
  canShare: boolean;
  devices: Device[];
  /** This PC's id in `devices`. */
  deviceId: string | null;
  error: string | null;
  /** Follows the session (restored on start, sign-in, sign-out). Returns the unsubscribe. */
  init: () => () => void;
  sendCode: (email: string) => Promise<boolean>;
  verify: (email: string, code: string) => Promise<boolean>;
  /** Reloads the role; once approved, registers this PC and lists the devices. */
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const signedOut = { userId: null, email: null, role: null, canShare: false, devices: [], deviceId: null };

export const useAccount = create<AccountState>((set, get) => ({
  ...signedOut,
  error: null,

  init: () => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      if (!user) return set(signedOut);
      if (user.id === get().userId) return;
      set({ userId: user.id, email: user.email ?? null, role: null, devices: [] });
      // Supabase calls inside this callback can deadlock: run after it.
      setTimeout(() => void get().refresh(), 0);
    });
    return () => data.subscription.unsubscribe();
  },

  sendCode: async (email) => {
    const { error } = await supabase.auth.signInWithOtp({ email });
    set({ error: error?.message ?? null });
    return !error;
  },

  verify: async (email, code) => {
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    set({ error: error ? "That code didn't work. Check it, or send a new one." : null });
    return !error;
  },

  refresh: async () => {
    const userId = get().userId;
    if (!userId) return;
    const profile = await supabase.from("profiles").select("role").eq("id", userId).single();
    if (profile.error) return set({ error: profile.error.message });
    set({ role: profile.data.role, error: null });
    if (profile.data.role === "pending") return set({ canShare: false });
    const share = await supabase.rpc("can_share");
    set({ canShare: share.data === true });

    // One id per account on this PC, so a second account here doesn't clash with the first.
    const key = `device:${userId}`;
    const deviceId = localStorage.getItem(key) ?? crypto.randomUUID();
    localStorage.setItem(key, deviceId);
    const name = await invoke<string>("device_name");
    const up = await supabase.from("devices").upsert({ id: deviceId, name, last_seen: new Date().toISOString() });
    if (up.error) return set({ error: up.error.message });
    const list = await supabase.from("devices").select("*").order("last_seen", { ascending: false });
    set({ deviceId, devices: list.data ?? [], error: list.error?.message ?? null });
  },

  signOut: async () => {
    await supabase.auth.signOut();
    set({ ...signedOut, error: null });
  },
}));
