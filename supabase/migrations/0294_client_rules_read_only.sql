-- 0294 — Builder item 441: a signed-in client can no longer write their site's draft, or their
-- own customer record, straight into the database.
--
-- WHY (full review of Nov 29 2026, report 07 finding 2, confirmed in 16-verification-a claim 1)
--   Ten client rules on the draft tables (settings, posts, media, identity, locations,
--   offerings, questions, reviews, voice, brand profile) said FOR ALL: a signed-in client could
--   read AND write their own site's rows with the public key and their own sign-in, from any
--   browser console, around the server. That skipped a section the studio locked, read-only
--   mode after a plan lapses, the watch-only plan's no-editing rule, the size limits and the
--   version note taken before a write. And clients_update let a person whose sign-in email
--   matched their customer record change every column of it: the fee and monthly amount, the
--   plan, the status, the studio and tenant ids, the Stripe ids.
--   Nothing in the app needs those writes. The server writes the draft: a studio's scoped
--   request and a member's seat with the server's own key, and since builder item 441's server
--   half (lib/db.ts siteDb, OWNER_DRAFT_TABLES) the owner's too. No page writes a table
--   directly, and no server code writes clients with a user's sign-in.
--
-- WHAT CHANGES
--   1. On each of the ten tables, every client rule that admits my_presence_site_ids() for
--      anything but SELECT is dropped, and one read rule of the same shape takes its place,
--      <table>_client_read, for signed-in callers: the owner's own sign-in still reads the draft
--      (the editor's reads stay under it). anon and authenticated also lose INSERT, UPDATE and
--      DELETE on these ten tables, so a rule added by mistake later still couldn't open them.
--   2. clients_update keeps only its staff part (tenant_id in current_tenant_ids()); the two
--      email parts go. Reading one's own record (clients_select) is unchanged.
--
-- ORDER: run this only once the release carrying the server half (pull request 523, item 441)
--   is live. Before that, an owner signed in to their own site saved the draft under their own
--   sign-in, which this refuses. A studio's drill-in saves never did and are unaffected.
--
-- rollback: give the write half back, for example for presence_settings:
--   drop policy if exists presence_settings_client_read on public.presence_settings;
--   create policy presence_settings_client_all on public.presence_settings for all to authenticated
--     using (site_id in (select public.my_presence_site_ids()))
--     with check (site_id in (select public.my_presence_site_ids()));
--   grant insert, update, delete on public.presence_settings to authenticated;
-- and for clients_update add back
--   or lower(email) = lower((select auth.jwt()) ->> 'email') or email = (select auth.email())
-- to both its using and with check.
--   delete from public.presence_change_ledger where number = 294;   -- takes 0294 out of the change ledger, so the next release stops and asks for it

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

select public.presence_ledger_note(294, 'client_rules_read_only');
