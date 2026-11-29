-- ===========================================================================
--  APPLY PACK - migration 0293  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector). It can run at any time,
--  before or after any release: it only takes rights away from the signed-out and signed-in
--  roles, and nothing the app does uses them. SAFE TO RE-RUN: every step finds its objects by
--  name, and a grant or revoke that is already in place changes nothing.
--
--  Why: builder item 440. emit() let anyone on the internet add rows to the old events table,
--  with no sign-in and no limit. Eight more old owner-run functions were open to the public,
--  three had no pinned search path, the public roles held TRUNCATE on every table, and new
--  functions started open to everyone.
--
--  Note: production's newest change is already 0301, so the release check (which asks only for
--  the newest number) will not ask for 0293. Run it on purpose.
--
--  Expect, from the checks at the end: 0 functions the signed-out role can run as the owner;
--  0 functions left without a pinned search path; 0 tables the public roles can empty; the
--  signed-in role can run as the owner only current_client_ids, current_tenant_ids,
--  dds_is_staff, dds_my_contact_id, my_client_ids and my_presence_site_ids (the row rules
--  need them); then the default rights. Afterwards, run Supabase's security advisor again.
--
--  Covers: supabase/migrations/0293_lock_old_functions.sql
-- ===========================================================================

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

-- Verify right away (expect 0, 0, 0, the six rule helpers, then the default rights):
select count(*) as definer_functions_signed_out_can_run
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute');
select count(*) as functions_without_a_pinned_search_path
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('my_client_ids', 'current_tenant_ids', 'has_role', 'dds_tenant', 'dds_tenantize', 'dds_client_read_policy',
                     'touch_updated_at', 'tenants_touch_updated_at', 'memberships_touch_updated_at', 'presence_touch_updated_at',
                     'presence_block_update', 'dds_touch_updated_at')
   and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%');
select count(*) as tables_the_public_roles_can_empty
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
   and (has_table_privilege('anon', c.oid, 'truncate') or has_table_privilege('authenticated', c.oid, 'truncate'));
select string_agg(p.proname, ', ' order by p.proname) as definer_functions_signed_in_can_run
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute');
select pg_get_userbyid(d.defaclrole) as for_role, coalesce(n.nspname, '(every schema)') as in_schema, d.defaclobjtype as kind, d.defaclacl::text as rights
  from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace
 where pg_get_userbyid(d.defaclrole) = 'postgres' order by 2, 3;

select public.presence_ledger_note(293, 'lock_old_functions');
