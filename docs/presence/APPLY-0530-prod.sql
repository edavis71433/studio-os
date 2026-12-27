-- ===========================================================================
--  APPLY PACK - migration 0530  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships builder item 380 (the release refuses to go out until the change ledger has
--  530). IDEMPOTENT (the table and its indexes are made only once), safe to re-run. Adds one
--  empty table; no row changes, no other table changes.
--
--  Why: builder item 380. Google's free PageSpeed test runs on each live site's home page every
--  week and after a publish, and its score shows on Sites, in Website health and in the
--  monthly report.
--
--  Who can read it: the server alone. Row level security is on with no policy, so no signed-in
--  person or visitor can read or write it. Nothing personal is kept in it; rows go after 400 days.
--
--  If the deploy went first: the speed chore would find no table and skip each run, and the
--  pages would leave the score out. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    drop table if exists public.presence_speed_scores;
--    delete from public.presence_change_ledger where number = 530;   -- takes 0530 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0530_speed_scores.sql
-- ===========================================================================

create table if not exists public.presence_speed_scores (
  id bigint generated always as identity primary key,
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  measured_at timestamptz not null default now(),
  url text not null,
  reason text not null default 'weekly' check (reason in ('first', 'weekly', 'publish')),
  phones smallint check (phones between 0 and 100),
  computers smallint check (computers between 0 and 100),
  phones_lcp_ms integer check (phones_lcp_ms >= 0),
  phones_cls numeric(6, 3) check (phones_cls >= 0),
  phones_tbt_ms integer check (phones_tbt_ms >= 0),
  problem text not null default '' check (char_length(problem) <= 200)
);
create index if not exists presence_speed_scores_site_idx on public.presence_speed_scores (site_id, measured_at desc);
create index if not exists presence_speed_scores_measured_idx on public.presence_speed_scores (measured_at);
alter table public.presence_speed_scores enable row level security;
revoke all on table public.presence_speed_scores from anon, authenticated;
comment on table public.presence_speed_scores is
  'Builder item 380: Google''s PageSpeed score for each live site''s home page, weekly and after a publish (ops/speed_scores.ts); kept 400 days; the server reads and writes it, nobody else.';

notify pgrst, 'reload schema';

-- check: the table is there, empty, and closed to everyone but the server
select (select count(*) from public.presence_speed_scores) as rows_now,
       (select relrowsecurity from pg_class where oid = 'public.presence_speed_scores'::regclass) as row_security_on,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'presence_speed_scores') as policies;

select public.presence_ledger_note(530, 'speed_scores');
