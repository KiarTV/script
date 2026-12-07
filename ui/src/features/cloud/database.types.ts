// Generated from the Supabase schema (supabase/migrations), helper generics dropped.
// Regenerate after a migration changes public tables.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Rel = { foreignKeyName: string; columns: string[]; isOneToOne: boolean; referencedRelation: string; referencedColumns: string[] };

export type Database = {
  __InternalSupabase: { PostgrestVersion: "17.1" };
  public: {
    Tables: {
      app_settings: {
        Row: { id: boolean; sharing_mode: string };
        ComputedFields: never;
        Insert: { id?: boolean; sharing_mode?: string };
        Update: { id?: boolean; sharing_mode?: string };
        Relationships: [];
      };
      devices: {
        Row: { id: string; last_seen: string; name: string; owner: string };
        ComputedFields: never;
        Insert: { id: string; last_seen?: string; name: string; owner?: string };
        Update: { id?: string; last_seen?: string; name?: string; owner?: string };
        Relationships: Rel[];
      };
      group_members: {
        Row: { group_id: string; user_id: string };
        ComputedFields: never;
        Insert: { group_id: string; user_id: string };
        Update: { group_id?: string; user_id?: string };
        Relationships: Rel[];
      };
      groups: {
        Row: { created_at: string; id: string; name: string };
        ComputedFields: never;
        Insert: { created_at?: string; id?: string; name: string };
        Update: { created_at?: string; id?: string; name?: string };
        Relationships: [];
      };
      installs: {
        Row: { at: string; id: string; previous_version: number | null; share_id: string; status: string; user_id: string };
        ComputedFields: never;
        Insert: { at?: string; id?: string; previous_version?: number | null; share_id: string; status: string; user_id?: string };
        Update: { at?: string; id?: string; previous_version?: number | null; share_id?: string; status?: string; user_id?: string };
        Relationships: Rel[];
      };
      macro_versions: {
        Row: { assets: NonNullable<Json>; body: NonNullable<Json>; created_at: string; hash: string; macro_uid: string; version: number };
        ComputedFields: never;
        Insert: { assets?: NonNullable<Json>; body: NonNullable<Json>; created_at?: string; hash: string; macro_uid: string; version: number };
        Update: { assets?: NonNullable<Json>; body?: NonNullable<Json>; created_at?: string; hash?: string; macro_uid?: string; version?: number };
        Relationships: Rel[];
      };
      macros: {
        Row: { deleted: boolean; latest_hash: string | null; latest_version: number; local_id: string; name: string; owner: string; uid: string; updated_at: string };
        ComputedFields: never;
        Insert: { deleted?: boolean; latest_hash?: string | null; latest_version?: number; local_id: string; name: string; owner?: string; uid?: string; updated_at?: string };
        Update: { deleted?: boolean; latest_hash?: string | null; latest_version?: number; local_id?: string; name?: string; owner?: string; uid?: string; updated_at?: string };
        Relationships: Rel[];
      };
      plugins: {
        Row: {
          description: string;
          id: string;
          manifest: string;
          name: string;
          published_at: string;
          signature: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          description?: string;
          id: string;
          manifest: string;
          name: string;
          published_at?: string;
          signature: string;
          version: string;
        };
        Update: Partial<Database["public"]["Tables"]["plugins"]["Insert"]>;
        Relationships: Rel[];
      };
      profiles: {
        Row: { created_at: string; display_name: string; id: string; role: Database["public"]["Enums"]["user_role"] };
        ComputedFields: never;
        Insert: { created_at?: string; display_name?: string; id: string; role?: Database["public"]["Enums"]["user_role"] };
        Update: { created_at?: string; display_name?: string; id?: string; role?: Database["public"]["Enums"]["user_role"] };
        Relationships: [];
      };
      shares: {
        Row: { created_at: string; from_user: string; id: string; macro_uid: string; to_group: string | null; to_user: string | null; version: number };
        ComputedFields: never;
        Insert: { created_at?: string; from_user?: string; id?: string; macro_uid: string; to_group?: string | null; to_user?: string | null; version: number };
        Update: { created_at?: string; from_user?: string; id?: string; macro_uid?: string; to_group?: string | null; to_user?: string | null; version?: number };
        Relationships: Rel[];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      admin_users: {
        Args: Record<PropertyKey, never>;
        Returns: { id: string; email: string; display_name: string; role: Database["public"]["Enums"]["user_role"]; created_at: string }[];
      };
      can_share: { Args: Record<PropertyKey, never>; Returns: boolean };
      set_role: { Args: { new_role: Database["public"]["Enums"]["user_role"]; target: string }; Returns: undefined };
    };
    Enums: { user_role: "pending" | "user" | "admin" };
    CompositeTypes: { [_ in never]: never };
  };
};
