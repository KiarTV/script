import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// Both are public by design (ADR 0012): the publishable key can only do what RLS allows.
export const SUPABASE_URL = "https://rsudpmmmrauqkibrxaeo.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_xdrADh2s-wWiHYqy9KxyuQ_Nqidys6i";

export const supabase = createClient<Database>(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { detectSessionInUrl: false }, // sign-in is by code, never by link
});

/** Readable text for a failure: Supabase throws plain `{ message }` objects, not `Error`s. */
export function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "object" && e && "message" in e && typeof e.message === "string") return e.message;
  return String(e);
}
