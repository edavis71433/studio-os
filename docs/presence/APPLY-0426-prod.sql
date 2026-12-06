-- ===========================================================================
--  APPLY PACK - migration 0426  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 501 (the release refuses to go out until production's ledger has 426).
--  SAFE TO RE-RUN: the column is added only if it isn't there. It touches no other pack's tables or
--  columns, so it can run before or after the other packs of the Dec 6 wave. If a lower number is
--  merged after this one, the release gate (which reads the newest number) can't see it, so run
--  that pack by hand before its release.
--
--  Why: the 5-minute alarm check took 1.7 s, almost all of it asking the host for the plan and the
--  photo library whether its key works, on nearly every run. A daily chore now asks both and keeps
--  the answers on the ops row; the check reads them there. Until this runs, the check asks fresh,
--  as before.
--  Lock: adding a column with no default is a catalog change, held a moment on a one-row table.
--  No grants change: presence_ops_state stays service-role only.
--
--  Covers: supabase/migrations/0426_outside_reads.sql
-- ===========================================================================

alter table public.presence_ops_state
  add column if not exists outside_reads jsonb;
comment on column public.presence_ops_state.outside_reads is
  'Builder item 501: the host''s plan and the photo library''s answer, read once a day (and on each look at Health), for the 5-minute alarm check.';

-- The check: the column is there, and nothing is open to signed-in people.
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_ops_state' and column_name = 'outside_reads') as new_column,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'presence_ops_state' and grantee in ('anon', 'authenticated')) as open_grants;

select public.presence_ledger_note(426, 'outside_reads');
