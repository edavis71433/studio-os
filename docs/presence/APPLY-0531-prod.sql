-- ===========================================================================
--  APPLY PACK - migration 0531  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships builder item 545 (the release refuses to go out until the change ledger has
--  531). Run APPLY-0530 first. IDEMPOTENT (the table and its index are made only once), safe to
--  re-run. Adds one empty table; no row changes, no other table changes.
--
--  Why: builder item 545. An owner ticks which of their Google reviews show on their site's
--  reviews wall, marked From Google, as plain text read again from Google every day.
--
--  What it holds: only the ticked reviews, as Google last gave them, each reply once Google has
--  published it. Google's terms for the listing connection allow a short-lived copy (30 days at
--  most), so a copy not read again for 21 days is deleted (Supabase's own backups keep 7 days
--  more), one Google no longer has is deleted, and disconnecting the listing deletes them all.
--  The daily copy of the database leaves its rows out. Who can read it: the server alone (row
--  level security on, no policy).
--
--  If the deploy went first: ticking a review would answer that it isn't switched on yet, and the
--  daily refresh would skip. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    drop table if exists public.presence_google_reviews;
--    delete from public.presence_change_ledger where number = 531;   -- takes 0531 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0531_google_reviews.sql
-- ===========================================================================

create table if not exists public.presence_google_reviews (
  id bigint generated always as identity primary key,
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  review_id text not null check (char_length(review_id) between 1 and 300),
  review_name text not null check (char_length(review_name) between 1 and 600),
  reviewer text not null default '' check (char_length(reviewer) <= 200),
  anonymous boolean not null default false,
  rating smallint check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 8000),
  reply text not null default '' check (char_length(reply) <= 8000),
  written_at timestamptz,
  changed_at timestamptz,
  shown_at timestamptz not null default now(),
  read_at timestamptz not null default now(),
  unique (site_id, review_id)
);
create index if not exists presence_google_reviews_read_idx on public.presence_google_reviews (read_at);
alter table public.presence_google_reviews enable row level security;
revoke all on table public.presence_google_reviews from anon, authenticated;
comment on table public.presence_google_reviews is
  'Builder item 545: only the Google reviews an owner ticked to show on their reviews wall, as Google last gave them; read again daily, deleted after 21 days without a fresh read and when the listing is disconnected (Google''s 30-day limit, with room for backups), and left out of the daily database copy; the server reads and writes it, nobody else.';

notify pgrst, 'reload schema';

-- check: the table is there, empty, and closed to everyone but the server
select (select count(*) from public.presence_google_reviews) as rows_now,
       (select relrowsecurity from pg_class where oid = 'public.presence_google_reviews'::regclass) as row_security_on,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'presence_google_reviews') as policies;

select public.presence_ledger_note(531, 'google_reviews');
