-- ===========================================================================
--  APPLY PACK - migration 0500  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships builder item 510 (the release refuses to go out until the change ledger has
--  500). IDEMPOTENT (the table and its index are made only once), safe to re-run. Adds one
--  empty table; no row changes, no other table changes.
--
--  Why: builder list item 510. A script error on one of the app's pages is reported by the
--  page and kept beside the server's crash list, so the Health page shows it.
--
--  Who can read it: the server alone. Row level security is on with no policy, so no signed-in
--  person or visitor can read or write it. Nothing personal is kept in it, and it keeps 30 days.
--
--  If the deploy went first: pages would report and nothing would be kept, and the nightly
--  clean-up would say it couldn't clear the table. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    drop table if exists public.ops_page_errors;
--    delete from public.presence_change_ledger where number = 500;   -- takes 0500 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0500_page_errors.sql
-- ===========================================================================

create table if not exists public.ops_page_errors (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  page text not null,
  what text not null,
  source text,
  line integer,
  col integer,
  kind text not null default 'error' check (kind in ('error', 'rejection')),
  browser text,
  version text
);
create index if not exists ops_page_errors_created_at_idx on public.ops_page_errors (created_at desc);
alter table public.ops_page_errors enable row level security;
revoke all on table public.ops_page_errors from anon, authenticated;
comment on table public.ops_page_errors is
  'Builder item 510: script errors the app''s pages reported (routes/page_errors.ts), scrubbed of anything personal; kept 30 days; the server reads and writes it, nobody else.';

notify pgrst, 'reload schema';

-- check: the table is there, empty, and closed to everyone but the server
select (select count(*) from public.ops_page_errors) as rows_now,
       (select relrowsecurity from pg_class where oid = 'public.ops_page_errors'::regclass) as row_security_on,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'ops_page_errors') as policies;

select public.presence_ledger_note(500, 'page_errors');
