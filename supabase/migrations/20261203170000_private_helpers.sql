-- The RLS helpers are security definer, so they must not be callable over /rest/v1/rpc.
-- Move them to `private` (not exposed by the API); policies follow them by oid. Bodies are
-- replaced because they name each other by schema. Only can_share (invoker) and set_role
-- (checks admin inside) stay in public for the app to call.

create schema private;
grant usage on schema private to authenticated;

alter function public.handle_new_user() set schema private;
alter function public.my_role() set schema private;
alter function public.is_admin() set schema private;
alter function public.is_approved() set schema private;
alter function public.in_group(uuid) set schema private;
alter function public.share_for_me(uuid, uuid) set schema private;
alter function public.owns_macro(uuid) set schema private;
alter function public.can_read_version(uuid, int) set schema private;
alter function public.can_read_asset(uuid, text) set schema private;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_role() = 'admin', false)
$$;

create or replace function private.is_approved() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_role() in ('user', 'admin'), false)
$$;

create or replace function private.share_for_me(to_user uuid, to_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_approved()
     and (to_user = (select auth.uid()) or (to_group is not null and private.in_group(to_group)))
$$;

create or replace function private.can_read_version(m uuid, v int) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.owns_macro(m)
      or exists (select 1 from public.shares s
                 where s.macro_uid = m and s.version = v and private.share_for_me(s.to_user, s.to_group))
$$;

create or replace function private.can_read_asset(asset_owner uuid, sha text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (asset_owner = (select auth.uid()) and private.is_approved())
      or exists (
        select 1
        from public.shares s
        join public.macro_versions v on v.macro_uid = s.macro_uid and v.version = s.version
        join public.macros m on m.uid = s.macro_uid
        where m.owner = asset_owner
          and private.share_for_me(s.to_user, s.to_group)
          and exists (select 1 from jsonb_each_text(v.assets) e where e.value = sha)
      )
$$;

-- Only reads what the caller may see anyway, so it runs as the caller.
create or replace function public.can_share() returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.is_admin()
      or (private.is_approved() and (select sharing_mode from public.app_settings) = 'everyone')
$$;

create or replace function public.set_role(target uuid, new_role public.user_role) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'only admins can change roles';
  end if;
  update public.profiles set role = new_role where id = target;
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.my_role(), private.is_admin(), private.is_approved(), private.in_group(uuid),
  private.share_for_me(uuid, uuid), private.owns_macro(uuid), private.can_read_version(uuid, int),
  private.can_read_asset(uuid, text) to authenticated;
revoke execute on function public.can_share(), public.set_role(uuid, public.user_role) from public, anon;
grant execute on function public.can_share(), public.set_role(uuid, public.user_role) to authenticated;
