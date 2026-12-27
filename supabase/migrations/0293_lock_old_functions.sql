-- 0293 — Builder item 440: the old owner-run functions close, their search path is pinned,
-- the public roles lose "empty this table", and a new function starts closed.
--
-- WHY (full review of Nov 29 2026, report 07 findings 3 and 10; Supabase's security advisor)
--   A database function is open to everyone unless that right is taken away. Nine old SECURITY
--   DEFINER functions never had it taken, so the signed-out role (the public key every page
--   carries) and every signed-in person could run them through /rest/v1/rpc, as the database's
--   owner, past every row rule:
--   · emit(uuid,text,text,uuid,uuid,jsonb,boolean) WRITES: it adds a row to the old events
--     table, whose trigger (project_apply_event) moves an old project's stage or launch date.
--     Nothing calls it: no page, no server code, the newest real row is from Jul 3. Anyone on
--     the internet could fill that table, with no sign-in and no limit.
--   · has_role, current_agency_ids and is_agency_admin answer about the caller and nothing uses
--     them (no rule, view, default or function).
--   · my_client_ids, current_tenant_ids, dds_is_staff and dds_my_contact_id are what the row
--     rules ask, so signed-in callers keep them; the signed-out role does not need them.
--   my_client_ids, current_tenant_ids and has_role (and nine plain ones) had no pinned search
--   path. And the signed-out and signed-in roles held TRUNCATE, TRIGGER, REFERENCES and
--   MAINTAIN on every table: row rules don't apply to TRUNCATE, and nothing the app does needs
--   any of the four. New tables got them from the default privileges, and new functions were
--   open to everyone by default, which is how emit stayed open for months.
--
-- WHAT CHANGES (every step finds its objects by name, so it is the same on production, on
-- the scratch database the release builds, and on a second run)
--   1. emit, project_apply_event, has_role, current_agency_ids, is_agency_admin: no longer
--      runnable by PUBLIC, anon or authenticated; the server (service_role) keeps them. A
--      trigger never needs the right to run its function, so the events trigger is unchanged.
--   2. The ten old rules that ask current_tenant_ids or dds_is_staff for everyone ("public")
--      now ask it for signed-in callers only (leads, prospects, organizations, tenants and six
--      more old tables). A signed-out caller never passed them (no sign-in, no tenant), so
--      they read nothing before and read nothing now, without a permission error.
--   3. my_client_ids, current_tenant_ids, dds_is_staff, dds_my_contact_id: taken from PUBLIC
--      and anon, given to authenticated (the rules) and service_role.
--   4. The two set-up helpers, dds_tenantize and dds_client_read_policy, which only a
--      migration runs: taken from PUBLIC, anon and authenticated.
--   5. Every function the advisor listed for a role-mutable search path gets
--      search_path = public, pg_temp. Their bodies name only public tables, auth.* and now();
--      dds_tenant() keeps its grants (it is the default of nine old tenant_id columns).
--   6. anon and authenticated lose TRUNCATE, TRIGGER, REFERENCES and MAINTAIN on every table
--      and view in public, and on the ones created from now on.
--   7. A function created from now on is runnable by postgres and service_role only, in public
--      (0141's lesson: a function closed to PUBLIC must still be the server's). Anything else
--      is granted by its own migration. In the extensions schema new functions stay open as
--      today, so a later extension's functions still work.
--
-- WHAT DOES NOT CHANGE
--   No table, row, column or rule body. The server, which uses service_role, can run all of it.
--   current_client_ids and my_presence_site_ids already were signed-in only and stay so.
--
-- rollback: every step is a grant and can be given back, for example
--   grant execute on function public.emit(uuid, text, text, uuid, uuid, jsonb, boolean) to public;
--   alter policy leads_staff on public.leads to public;
--   alter function public.my_client_ids() reset search_path;
--   grant truncate, trigger, references on all tables in schema public to anon, authenticated;
--   alter default privileges for role postgres grant execute on functions to public;
--   delete from public.presence_change_ledger where number = 293;   -- once every step is back: takes 0293 out of the change ledger, so the next release stops and asks for it
-- After it runs, Supabase's security advisor should list none of the nine for the signed-out
-- role, no role-mutable search path, and for signed-in callers only the six rule helpers.

-- 1. closed to everyone but the server
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('emit', 'project_apply_event', 'has_role', 'current_agency_ids', 'is_agency_admin')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 2. the old everyone-rules that ask a tenant helper: signed-in callers only
do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
     where schemaname = 'public' and roles = '{public}'
       and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ '\m(current_tenant_ids|dds_is_staff|my_client_ids|dds_my_contact_id)\('
  loop
    execute format('alter policy %I on %I.%I to authenticated', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

-- 3. the rule helpers: signed-in callers and the server, not the signed-out role
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('my_client_ids', 'current_tenant_ids', 'dds_is_staff', 'dds_my_contact_id')
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- 4. the set-up helpers: only a migration runs them
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('dds_tenantize', 'dds_client_read_policy')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- 5. a pinned search path
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('my_client_ids', 'current_tenant_ids', 'has_role', 'dds_tenant', 'dds_tenantize', 'dds_client_read_policy',
                         'touch_updated_at', 'tenants_touch_updated_at', 'memberships_touch_updated_at', 'presence_touch_updated_at',
                         'presence_block_update', 'dds_touch_updated_at')
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%')
  loop
    execute format('alter function %s set search_path = public, pg_temp', f);
  end loop;
end $$;

-- 6. no "empty this table" for the public roles, now or for new tables
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke truncate, trigger, references on tables from anon, authenticated;
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then   -- MAINTAIN is a right from Postgres 17 on
    execute 'revoke maintain on all tables in schema public from anon, authenticated';
    execute 'alter default privileges for role postgres in schema public revoke maintain on tables from anon, authenticated';
  end if;
end $$;

-- 7. a new function starts closed: postgres and the server only, in public
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public grant execute on functions to service_role;
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'extensions') then
    execute 'alter default privileges for role postgres in schema extensions grant execute on functions to public';
  end if;
end $$;

select public.presence_ledger_note(293, 'lock_old_functions');
