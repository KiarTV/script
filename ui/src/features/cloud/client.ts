import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// Both are public by design (ADR 0012): the publishable key can only do what RLS allows.
export const SUPABASE_URL = "https://rsudpmmmrauqkibrxaeo.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_xdrADh2s-wWiHYqy9KxyuQ_Nqidys6i";

export const supabase = createClient<Database>(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { detectSessionInUrl: false }, // sign-in is by code, never by link
});
