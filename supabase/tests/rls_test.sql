-- RLS checks for the Phase 4 schema. Runs in one transaction that rolls back, so it leaves
-- nothing behind on the hosted project. Any failed check aborts with its message.
-- Users: a = admin, b = user, c = user in group g, d = pending, e = approved stranger.
begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@rls.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@rls.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000c', 'c@rls.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000d', 'd@rls.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000e', 'e@rls.test', 'authenticated', 'authenticated');
do $$ begin
  assert (select count(*) from public.profiles where id::text like '00000000-0000-0000-0000-00000000000_'
          and role = 'pending') = 5, 'new users start pending';
end $$;
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set role = 'user' where id in ('00000000-0000-0000-0000-00000000000b',
  '00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000e');
insert into public.groups (id, name) values ('00000000-0000-0000-0000-0000000000f0', 'rls test group');
insert into public.group_members values ('00000000-0000-0000-0000-0000000000f0', '00000000-0000-0000-0000-00000000000c');
update public.app_settings set sharing_mode = 'admin_only';

set local role authenticated;

-- The plugin store (ADR 0034): approved users read it, only the admin writes it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
insert into public.plugins (id, name, version, manifest, signature) values ('rlstest', 'RLS test', '1.0.0', '{}', 'sig');
insert into storage.objects (bucket_id, name) values ('plugins', 'rlstest/1.0.0/plugin.exe');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.plugins where id = 'rlstest') = 1, 'b reads the store';
  assert (select count(*) from storage.objects where bucket_id = 'plugins') = 1, 'b sees the plugin file';
  begin
    insert into public.plugins (id, name, version, manifest, signature) values ('evil', 'x', '1', '{}', 's');
    assert false, 'b published a plugin';
  exception when insufficient_privilege then null;
  end;
  update public.plugins set version = '9' where id = 'rlstest';
  delete from public.plugins where id = 'rlstest';
  assert (select version from public.plugins where id = 'rlstest') = '1.0.0', 'b changed or removed a plugin';
  begin
    insert into storage.objects (bucket_id, name) values ('plugins', 'rlstest/9/plugin.exe');
    assert false, 'b uploaded a plugin file';
  exception when insufficient_privilege then null;
  end;
  update storage.objects set name = 'rlstest/swapped.exe' where bucket_id = 'plugins';
  delete from storage.objects where bucket_id = 'plugins';
  assert (select count(*) from storage.objects where bucket_id = 'plugins' and name = 'rlstest/1.0.0/plugin.exe') = 1,
    'b swapped or removed a plugin file';
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.plugins) = 0, 'pending d sees no plugins';
  assert (select count(*) from storage.objects where bucket_id = 'plugins') = 0, 'pending d sees no plugin files';
end $$;

-- a (admin) writes a macro, a version with one picture, and shares it with b and the group.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
insert into public.macros (uid, local_id, name) values ('00000000-0000-0000-0000-0000000000a1', 'fish', 'Auto-fish');
insert into public.macro_versions (macro_uid, version, body, assets, hash)
  values ('00000000-0000-0000-0000-0000000000a1', 1, '{}', '{"bobber":"sha-a"}', 'h1');
insert into public.shares (macro_uid, version, to_user)
  values ('00000000-0000-0000-0000-0000000000a1', 1, '00000000-0000-0000-0000-00000000000b');
insert into public.shares (macro_uid, version, to_group)
  values ('00000000-0000-0000-0000-0000000000a1', 1, '00000000-0000-0000-0000-0000000000f0');

-- b (user): sees the share to b and the version, not a's macro row; can't share in admin_only.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.shares) = 1, 'b sees exactly the share sent to b';
  assert (select count(*) from public.macro_versions) = 1, 'b can read the shared version';
  assert (select count(*) from public.macros) = 0, 'b cannot see a''s macro rows';
  assert private.can_read_asset('00000000-0000-0000-0000-00000000000a', 'sha-a'), 'b can read the shared picture';
  assert not private.can_read_asset('00000000-0000-0000-0000-00000000000a', 'sha-other'), 'b cannot read other pictures';
  assert not public.can_share(), 'b cannot share in admin_only';
  assert (select count(*) from public.admin_users()) = 0, 'b cannot list emails';
end $$;
insert into public.macros (uid, local_id, name) values ('00000000-0000-0000-0000-0000000000b1', 'mine', 'Mine');
insert into public.macro_versions (macro_uid, version, body, hash)
  values ('00000000-0000-0000-0000-0000000000b1', 1, '{}', 'hb');
do $$ begin
  begin
    insert into public.shares (macro_uid, version, to_user)
      values ('00000000-0000-0000-0000-0000000000b1', 1, '00000000-0000-0000-0000-00000000000e');
    assert false, 'b shared in admin_only mode';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.shares (macro_uid, version, to_user)
      values ('00000000-0000-0000-0000-0000000000a1', 1, '00000000-0000-0000-0000-00000000000e');
    assert false, 'b re-shared a''s macro';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.macro_versions set body = '{"x":1}';
    assert false, 'b changed a version';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.macro_versions;
    assert false, 'b deleted a version';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000b';
    assert false, 'b made itself admin';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_role('00000000-0000-0000-0000-00000000000b', 'admin');
    assert false, 'b made itself admin through set_role';
  exception when raise_exception then null;
  end;
  update public.app_settings set sharing_mode = 'everyone';
  assert (select sharing_mode from public.app_settings) = 'admin_only', 'b changed the sharing mode';
  begin
    insert into public.groups (name) values ('b group');
    assert false, 'b created a group';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.group_members values ('00000000-0000-0000-0000-0000000000f0', '00000000-0000-0000-0000-00000000000b');
    assert false, 'b joined a group';
  exception when insufficient_privilege then null;
  end;
end $$;
insert into public.installs (share_id, status)
  select id, 'installed' from public.shares;

-- c (group member): sees the group share and can read its version.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.shares where to_group is not null) = 1, 'c sees the group share';
  assert (select count(*) from public.macro_versions where macro_uid = '00000000-0000-0000-0000-0000000000a1') = 1,
    'c can read the shared version';
end $$;

-- e (approved stranger): sees none of it, can't install it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.shares) = 0, 'e sees no shares';
  assert (select count(*) from public.macro_versions) = 0, 'e sees no versions';
  assert (select count(*) from public.macros) = 0, 'e sees no macros';
  assert (select count(*) from public.installs) = 0, 'e sees no installs of others';
  assert not private.can_read_asset('00000000-0000-0000-0000-00000000000a', 'sha-a'), 'e cannot read the picture';
  begin
    insert into public.installs (share_id, status)
      select id, 'installed' from public.shares where false
      union all select '00000000-0000-0000-0000-000000000000'::uuid, 'installed';
    assert false, 'e installed a share not meant for e';
  exception when insufficient_privilege then null;
  end;
end $$;

-- d (pending): only its own profile, can't write anything.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.profiles) = 1, 'pending sees only its own profile';
  assert (select count(*) from public.groups) = 0, 'pending sees no groups';
  begin
    insert into public.macros (local_id, name) values ('p', 'P');
    assert false, 'pending wrote a macro';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.devices (id, name) values (gen_random_uuid(), 'pc');
    assert false, 'pending registered a device';
  exception when insufficient_privilege then null;
  end;
end $$;

-- a switches to everyone: now b can share its own macro.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.admin_users() where email like '%@rls.test') = 5, 'admin lists everyone';
end $$;
update public.app_settings set sharing_mode = 'everyone';
select public.set_role('00000000-0000-0000-0000-00000000000d', 'user');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
insert into public.shares (macro_uid, version, to_user)
  values ('00000000-0000-0000-0000-0000000000b1', 1, '00000000-0000-0000-0000-00000000000e');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}', true);
do $$ begin
  assert private.is_approved(), 'admin approved d';
end $$;

-- anon sees nothing.
reset role;
set local role anon;
do $$ begin
  begin
    perform count(*) from public.macro_versions;
    assert false, 'anon read versions';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
select 'all RLS checks passed' as result;
rollback;
