-- ===========================================================================
--  APPLY PACK - migration 0355  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 553 (the release refuses to go out until production's ledger has 355).
--  SAFE TO RE-RUN: each column is added only if it isn't there. It touches no other pack's
--  columns. If a lower number is merged after this one, the release gate (which reads the newest
--  number) can't see it, so run that pack by hand before its release.
--
--  Why: the daily domain round now watches each domain that forwards to a site (its renewal, with
--  the same reminders as the main domain, and whether the padlock covers it), and when a padlock
--  waits it reads the record that says who may issue it. It keeps what it found on the site, for
--  Home and the Domains page. No grants change: presence_sites keeps its access (a signed-in
--  client reads its own site's row), and the two columns hold only public facts about that
--  client's own domains. Nothing is written: the next daily round fills them.
--
--  Covers: supabase/migrations/0355_forward_watch.sql
-- ===========================================================================

alter table public.presence_sites
  add column if not exists cert_blocked_by text,
  add column if not exists forward_checks jsonb;
comment on column public.presence_sites.cert_blocked_by is
  'Builder item 553: the record that keeps the padlock off, in words, from the daily domain round (lib/caa.ts). Empty: none found.';
comment on column public.presence_sites.forward_checks is
  'Builder item 553: each domain that forwards to the site as the daily round last saw it (lib/forward_watch.ts ForwardCheck).';

-- Verify (expect 2, and the same grants as before: authenticated reads, nobody else but the service role):
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_sites'
          and column_name in ('cert_blocked_by', 'forward_checks')) as new_columns,
       (select relacl::text from pg_class where oid = 'public.presence_sites'::regclass) as table_access;

select public.presence_ledger_note(355, 'forward_watch');
