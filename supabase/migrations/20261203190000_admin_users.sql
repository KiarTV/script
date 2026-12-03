-- The Admin page lists everyone with their email (to know whom to approve). Emails live in
-- auth.users, which the API can't read; this hands them out to admins only, empty for others.
create function public.admin_users()
returns table (id uuid, email text, display_name text, role public.user_role, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, u.email::text, p.display_name, p.role, p.created_at
  from public.profiles p join auth.users u on u.id = p.id
  where private.is_admin()
  order by p.created_at
$$;
revoke execute on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;
