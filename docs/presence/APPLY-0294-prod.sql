-- ===========================================================================
--  APPLY PACK - migration 0294  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), and ONLY AFTER the release
--  carrying pull request 523 is live (deploy.yml finished, its presence function serving). That
--  release makes the server write an owner's draft with its own key. Before it, an owner signed
--  in to their own site still saved under their own sign-in, which this pack refuses; a studio's
--  drill-in saves never did and are unaffected. SAFE TO RE-RUN: the write rules are found by
--  what they ask, the read rule is dropped and made again, and the grants are idempotent.
--
--  Why: builder item 441. A signed-in client could write their site's draft and every column of
--  their own customer record (fee, plan, status, Stripe ids) straight into the database, around
--  the server: past a section the studio locked, read-only mode after a plan lapses and the size
--  limits.
--
--  Note: production's newest change is already 0301, so the release check (which asks only for
--  the newest number) will not ask for 0294. Run it on purpose, after 0293.
--
--  Expect, from the checks at the end: one rule per draft table, <table>_client_read, SELECT;
--  0 client write rules left; 0 draft tables a signed-in caller may write; clients_update asks
--  only current_tenant_ids().
--
--  Covers: supabase/migrations/0294_client_rules_read_only.sql
-- ===========================================================================

-- 1. the ten draft tables: read-only for a signed-in client
do $$
declare t text; p record;
begin
  foreach t in array array['presence_settings', 'presence_posts', 'presence_media', 'presence_identity', 'presence_locations',
                           'presence_offerings', 'presence_faqs', 'presence_testimonials', 'presence_voice', 'presence_brand_profile']
  loop
    continue when to_regclass('public.' || t) is null;
    for p in
      select policyname from pg_policies
       where schemaname = 'public' and tablename = t and cmd <> 'SELECT'
         and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ '\mmy_presence_site_ids\('
    loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('drop policy if exists %I on public.%I', t || '_client_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (site_id in (select public.my_presence_site_ids()))', t || '_client_read', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- 2. a client's own customer record: theirs to read, not to write
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'clients' and policyname = 'clients_update') then
    alter policy clients_update on public.clients
      using (tenant_id in (select public.current_tenant_ids()))
      with check (tenant_id in (select public.current_tenant_ids()));
  end if;
end $$;

-- Verify right away (expect ten SELECT rules, 0, 0, then clients_update with only current_tenant_ids):
select tablename, policyname, cmd from pg_policies
 where schemaname = 'public' and tablename in ('presence_settings', 'presence_posts', 'presence_media', 'presence_identity', 'presence_locations',
                                               'presence_offerings', 'presence_faqs', 'presence_testimonials', 'presence_voice', 'presence_brand_profile')
 order by 1, 2;
select count(*) as client_write_rules_left from pg_policies
 where schemaname = 'public' and cmd <> 'SELECT'
   and tablename in ('presence_settings', 'presence_posts', 'presence_media', 'presence_identity', 'presence_locations',
                     'presence_offerings', 'presence_faqs', 'presence_testimonials', 'presence_voice', 'presence_brand_profile')
   and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ '\mmy_presence_site_ids\(';
select count(*) as draft_tables_signed_in_can_write
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('presence_settings', 'presence_posts', 'presence_media', 'presence_identity', 'presence_locations',
                                               'presence_offerings', 'presence_faqs', 'presence_testimonials', 'presence_voice', 'presence_brand_profile')
   and (has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update') or has_table_privilege('authenticated', c.oid, 'delete'));
select policyname, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'clients' and policyname = 'clients_update';

select public.presence_ledger_note(294, 'client_rules_read_only');
