-- ===========================================================================
--  APPLY PACK - migration 0357  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 548 (the release refuses to go out until production's ledger has 357).
--  SAFE TO RE-RUN: the column and the table are made only if they aren't there. It can run before
--  or after APPLY-0355 and APPLY-0356: none touches the others' columns. If a lower number is
--  merged after this one, the release gate (which reads the newest number) can't see it, so run
--  that pack by hand before its release.
--
--  Why: the platform's owner can put one notice at the top of every client's portal from the
--  Health page, for a day email can't be trusted, and Health's "If I can't work" part keeps, for
--  each account, the second person who can get in and where the recovery codes are kept, never
--  the codes. No grants change on presence_ops_state; the new table is the server's key only.
--  Nothing is written.
--
--  Covers: supabase/migrations/0357_bad_day_kit.sql
-- ===========================================================================

alter table public.presence_ops_state add column if not exists portal_notice jsonb;
comment on column public.presence_ops_state.portal_notice is
  'Builder item 548: the notice at the top of every client''s portal, set on the Health page: {text, tone, until, set_by, set_at}. Empty: none.';

create table if not exists public.platform_account_backups (
  account text primary key check (account ~ '^[a-z][a-z0-9_]{1,30}$'),
  second_person text not null default '' check (char_length(second_person) <= 200),
  codes_kept text not null default '' check (char_length(codes_kept) <= 200),
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
alter table public.platform_account_backups enable row level security;
revoke all on table public.platform_account_backups from anon, authenticated, public;
comment on table public.platform_account_backups is
  'Builder item 548: for each account Studio OS runs on, the second person who can get in and where the recovery codes are kept, in the owner''s words. Never the codes. Server key only.';

-- Verify (expect 1 and 1, row security on, and no grant to anon or authenticated):
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_ops_state' and column_name = 'portal_notice') as notice_column,
       (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'platform_account_backups') as backups_table,
       (select relrowsecurity from pg_class where oid = 'public.platform_account_backups'::regclass) as backups_row_security,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'platform_account_backups' and grantee in ('anon', 'authenticated')) as open_grants;

select public.presence_ledger_note(357, 'bad_day_kit');
