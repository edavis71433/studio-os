-- ── Google's speed score for each live site (builder item 380) ──────────────────
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 380 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, the speed chore finds no
-- table, skips its run and says so, and Sites, Website health and the monthly report leave
-- the score out.
--
-- WHY (the Squarespace and Wix review, item 380)
--   No site got Google's own speed score. Items 151 and 211 show how fast pages load for real
--   visitors, and a site with no visitors yet has nothing to show, so the easiest sales line
--   ("your site scores this") couldn't be shown.
--
-- WHAT CHANGES
--   presence_speed_scores: one row each time Google's free PageSpeed test runs on a live
--   site's home page (ops/speed_scores.ts): when, the address tested, why it ran (the first
--   test, the weekly one, or after a publish), the score on phones and on computers (0 to 100,
--   empty when that half didn't answer), the phone test's three timings, and a short reason
--   when the test didn't finish. Nothing personal. Kept 400 days, so a year can be compared.
--   Read and written by the server only: row level security on, with no policy.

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

-- the API server learns of the new table now, not at its next reload
notify pgrst, 'reload schema';

select public.presence_ledger_note(530, 'speed_scores');
-- rollback: drop table if exists public.presence_speed_scores; (the scores go, and every page leaves them out)
--   delete from public.presence_change_ledger where number = 530;   -- takes 0530 out of the change ledger, so the next release stops and asks for it
