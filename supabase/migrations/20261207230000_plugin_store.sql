-- Kiar's plugin store (ADR 0034). One row per plugin: its latest version, with the signed
-- manifest kept byte for byte and its signature, so the app can check both before it runs
-- anything. The program itself is in the private bucket at <id>/<version>/plugin.exe.
-- Approved users read; only the admin writes. The app checks Kiar's signature anyway, so
-- even a bad row or file can't run.

create table public.plugins (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{0,31}$'),
  name text not null,
  description text not null default '',
  version text not null check (version <> ''),
  manifest text not null,
  signature text not null,
  published_at timestamptz not null default now()
);

alter table public.plugins enable row level security;

create policy plugins_read on public.plugins for select to authenticated
  using ((select private.is_approved()));
create policy plugins_insert on public.plugins for insert to authenticated
  with check ((select private.is_admin()));
create policy plugins_update on public.plugins for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy plugins_delete on public.plugins for delete to authenticated
  using ((select private.is_admin()));

insert into storage.buckets (id, name, public, file_size_limit)
  values ('plugins', 'plugins', false, 52428800);

create policy plugin_files_read on storage.objects for select to authenticated
  using (bucket_id = 'plugins' and (select private.is_approved()));
create policy plugin_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'plugins' and (select private.is_admin()));
create policy plugin_files_update on storage.objects for update to authenticated
  using (bucket_id = 'plugins' and (select private.is_admin()))
  with check (bucket_id = 'plugins' and (select private.is_admin()));
create policy plugin_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'plugins' and (select private.is_admin()));
