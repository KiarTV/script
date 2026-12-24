import { create } from "zustand";
import { errText, supabase } from "../cloud/client";
import type { Role } from "../account/store";

export interface Person {
  id: string;
  label: string;
  role: Role;
}

interface AdminState {
  /** Everyone, for approving. */
  people: Person[];
  error: string | null;
  load: () => Promise<void>;
  setRole: (id: string, role: Role) => Promise<void>;
}

export const useAdmin = create<AdminState>((set) => ({
  people: [],
  error: null,

  load: async () => {
    const { data, error } = await supabase.rpc("admin_users");
    if (error) return set({ error: errText(error) });
    set({ people: data.map((u) => ({ id: u.id, label: u.email, role: u.role })), error: null });
  },

  setRole: async (id, role) => {
    const { error } = await supabase.rpc("set_role", { target: id, new_role: role });
    if (error) return set({ error: error.message });
    set((s) => ({ people: s.people.map((p) => (p.id === id ? { ...p, role } : p)), error: null }));
  },
}));
