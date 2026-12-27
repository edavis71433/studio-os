-- ── The Google reviews an owner shows on their site (builder item 545) ─────────────
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 545 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, the Reviews page lists Google
-- reviews and their replies but can't tick one to show, the wall shows none, and the daily
-- refresh skips its run and says so.
--
-- WHY (the Squarespace and Wix review, item 545)
--   Google reviews couldn't be shown on a site, though the Google listing can be connected and
--   its totals are already read. A salon or a contractor with 200 five-star reviews asks for this
--   first.
--
-- WHAT GOOGLE'S TERMS ALLOW, AND SO WHAT THIS TABLE HOLDS
--   The Business Profile APIs policies let what the listing connection hands back be kept only for
--   a short while (30 calendar days at most), kept safe, and never changed or combined. So this
--   table holds only the reviews an owner ticked to show, as Google last gave them: the reviewer's
--   name, the stars, the words and the owner's public reply once Google has published it, each
--   exactly as written, and when Google last gave it (read_at). The daily refresh
--   (ops/google_reviews.ts) reads each one again; one Google no longer has is deleted; one not read
--   again for 21 days is deleted, so with Supabase's own backups kept 7 days no copy outlives 28;
--   disconnecting the listing deletes them all. Unticking deletes the row. The daily copy of the
--   database (.github/workflows/database-copy.yml) leaves these rows out: it is kept 35 days.
--   Nothing else of Google's is kept here.
--   Read and written by the server only: row level security on, with no policy.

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

-- the API server learns of the new table now, not at its next reload
notify pgrst, 'reload schema';

select public.presence_ledger_note(531, 'google_reviews');
-- rollback: drop table if exists public.presence_google_reviews; (no Google review shows on any site, and none is kept)
--   delete from public.presence_change_ledger where number = 531;   -- takes 0531 out of the change ledger, so the next release stops and asks for it
