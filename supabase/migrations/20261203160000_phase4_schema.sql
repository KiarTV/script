-- Phase 4: accounts, sync, sharing (ADR 0012). RLS on every table; the app only holds the
-- publishable key. Helpers are security definer with an empty search_path.

create type public.user_role as enum ('pending', 'user', 'admin');

-- Profiles: one per auth user, created as 'pending' until an admin approves it.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role public.user_role not null default 'pending',
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(split_part(new.email, '@', 1), ''));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- One row: who may share (Kiar switches it on the Admin page).
create table public.app_settings (
  id boolean primary key default true check (id),
  sharing_mode text not null default 'admin_only' check (sharing_mode in ('admin_only', 'everyone'))
);
insert into public.app_settings default values;

create table public.devices (
  id uuid primary key,
  owner uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (length(name) between 1 and 100),
  last_seen timestamptz not null default now()
);
create index devices_owner_idx on public.devices (owner);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id);

-- A user's macro. `local_id` is the id in the app's files; `uid` is the server's own id,
-- so two users' local ids can never collide.
create table public.macros (
  uid uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  local_id text not null check (local_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  name text not null,
  latest_version int not null default 0,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (owner, local_id)
);

-- Versions never change once written. `body` is the macro JSON, `assets` maps picture
-- name → sha256 (files live in storage at <owner>/<sha256>.png), `hash` is the content hash.
create table public.macro_versions (
  macro_uid uuid not null references public.macros (uid) on delete cascade,
  version int not null check (version > 0),
  body jsonb not null,
  assets jsonb not null default '{}'::jsonb,
  hash text not null,
  created_at timestamptz not null default now(),
  primary key (macro_uid, version)
);

create table public.shares (
  id uuid primary key default gen_random_uuid(),
  macro_uid uuid not null,
  version int not null,
  from_user uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  to_user uuid references public.profiles (id) on delete cascade,
  to_group uuid references public.groups (id) on delete cascade,
  created_at timestamptz not null default now(),
  foreign key (macro_uid, version) references public.macro_versions (macro_uid, version) on delete cascade,
  check ((to_user is null) <> (to_group is null))
);
create index shares_to_user_idx on public.shares (to_user);
create index shares_to_group_idx on public.shares (to_group);
create index shares_from_user_idx on public.shares (from_user);
create index shares_version_idx on public.shares (macro_uid, version);

-- What a user did with a share: installed it, dismissed it, or undid the install.
create table public.installs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  share_id uuid not null references public.shares (id) on delete cascade,
  status text not null check (status in ('installed', 'dismissed', 'undone')),
  previous_version int,
  at timestamptz not null default now(),
  unique (user_id, share_id)
);
create index installs_share_idx on public.installs (share_id);

-- Helpers ------------------------------------------------------------------------------

create function public.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

create function public.is_approved() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() in ('user', 'admin'), false)
$$;

create function public.can_share() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin()
      or (public.is_approved() and (select sharing_mode from public.app_settings) = 'everyone')
$$;

create function public.in_group(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = (select auth.uid()))
$$;

-- A share is for me: sent to me, or to a group I'm in.
create function public.share_for_me(to_user uuid, to_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_approved()
     and (to_user = (select auth.uid()) or (to_group is not null and public.in_group(to_group)))
$$;

create function public.owns_macro(m uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.macros where uid = m and owner = (select auth.uid()))
$$;

create function public.can_read_version(m uuid, v int) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_macro(m)
      or exists (select 1 from public.shares s
                 where s.macro_uid = m and s.version = v and public.share_for_me(s.to_user, s.to_group))
$$;

-- A picture <owner>/<sha>.png: its owner, or anyone a version using it was shared with.
create function public.can_read_asset(asset_owner uuid, sha text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (asset_owner = (select auth.uid()) and public.is_approved())
      or exists (
        select 1
        from public.shares s
        join public.macro_versions v on v.macro_uid = s.macro_uid and v.version = s.version
        join public.macros m on m.uid = s.macro_uid
        where m.owner = asset_owner
          and public.share_for_me(s.to_user, s.to_group)
          and exists (select 1 from jsonb_each_text(v.assets) e where e.value = sha)
      )
$$;

-- Role changes only through this, only by admins (a user can't make themselves admin).
create function public.set_role(target uuid, new_role public.user_role) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'only admins can change roles';
  end if;
  update public.profiles set role = new_role where id = target;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.my_role(), public.is_admin(), public.is_approved(), public.can_share(),
  public.in_group(uuid), public.share_for_me(uuid, uuid), public.owns_macro(uuid),
  public.can_read_version(uuid, int), public.can_read_asset(uuid, text),
  public.set_role(uuid, public.user_role) to authenticated;

-- RLS ----------------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.app_settings enable row level security;
alter table public.devices enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.macros enable row level security;
alter table public.macro_versions enable row level security;
alter table public.shares enable row level security;
alter table public.installs enable row level security;

revoke all on all tables in schema public from anon;

-- profiles: your own always; approved users see everyone (to pick who to share with).
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_approved());
-- Only the display name is writable directly, and only your own; roles go through set_role.
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy settings_select on public.app_settings for select to authenticated using (true);
create policy settings_update on public.app_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy devices_own on public.devices for all to authenticated
  using (owner = (select auth.uid()) and public.is_approved())
  with check (owner = (select auth.uid()) and public.is_approved());

create policy groups_select on public.groups for select to authenticated using (public.is_approved());
create policy groups_admin_insert on public.groups for insert to authenticated with check (public.is_admin());
create policy groups_admin_update on public.groups for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy groups_admin_delete on public.groups for delete to authenticated using (public.is_admin());

create policy members_select on public.group_members for select to authenticated
  using (public.is_admin() or user_id = (select auth.uid()) or public.in_group(group_id));
create policy members_admin_insert on public.group_members for insert to authenticated
  with check (public.is_admin());
create policy members_admin_delete on public.group_members for delete to authenticated
  using (public.is_admin());

create policy macros_select_own on public.macros for select to authenticated
  using (owner = (select auth.uid()) and public.is_approved());
create policy macros_insert_own on public.macros for insert to authenticated
  with check (owner = (select auth.uid()) and public.is_approved());
create policy macros_update_own on public.macros for update to authenticated
  using (owner = (select auth.uid()) and public.is_approved())
  with check (owner = (select auth.uid()) and public.is_approved());
revoke delete on public.macros from authenticated; -- deleting sets `deleted`

create policy versions_select on public.macro_versions for select to authenticated
  using (public.can_read_version(macro_uid, version));
create policy versions_insert_own on public.macro_versions for insert to authenticated
  with check (public.owns_macro(macro_uid) and public.is_approved());
revoke update, delete on public.macro_versions from authenticated; -- versions never change

create policy shares_select on public.shares for select to authenticated
  using (from_user = (select auth.uid()) or public.share_for_me(to_user, to_group));
create policy shares_insert on public.shares for insert to authenticated
  with check (from_user = (select auth.uid()) and public.can_share() and public.owns_macro(macro_uid));
revoke update, delete on public.shares from authenticated;

create policy installs_own on public.installs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.shares s where s.id = share_id and public.share_for_me(s.to_user, s.to_group))
  );

-- Storage: private bucket, pictures at <owner>/<sha256>.png -------------------------------

insert into storage.buckets (id, name, public) values ('macro-assets', 'macro-assets', false);

create policy assets_upload_own on storage.objects for insert to authenticated
  with check (
    bucket_id = 'macro-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_approved()
  );
create policy assets_read on storage.objects for select to authenticated
  using (
    bucket_id = 'macro-assets'
    and public.can_read_asset(((storage.foldername(name))[1])::uuid, split_part(storage.filename(name), '.', 1))
  );

-- Realtime: new shares reach the Inbox right away (RLS decides who gets them).
alter publication supabase_realtime add table public.shares;
