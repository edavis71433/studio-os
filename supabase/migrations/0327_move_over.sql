-- rollback: drop table if exists public.presence_old_pages;
--           drop table if exists public.presence_old_sites;
--           alter table public.presence_redirects drop constraint if exists presence_redirects_from_path_check;
--           alter table public.presence_redirects add constraint presence_redirects_from_path_check
--             check (from_path ~ '^/' and from_path !~ '://' and position('?' in from_path) = 0);
--           alter table public.presence_visits drop constraint if exists presence_visits_kind_check;
--           alter table public.presence_visits add constraint presence_visits_kind_check
--             check (kind in ('pageview','phone','email','cta','download','outbound','button','leave'));
--           (a forward with a "?" part, or a visit marked missing, has to go first)
--           delete from public.presence_change_ledger where number = 327;   -- takes 0327 out of the change ledger, so the next release stops and asks for it
--
-- ── Moving a website here, and the old addresses on launch day (builder items 522 and 524) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEMS 522 AND 524 (the release refuses to go out until
-- production's change ledger has this number). Until it lands the code keeps working as before:
-- the old page list says it needs this step, and a visit to the "not found" page is kept as an
-- ordinary page view.
--
-- WHY (Nov 29 2026 whole-product check, going-live gap 4)
--   The old website's page list was read from its sitemap and never kept. Once the client's
--   domain points at the new site, that address shows the new site, so the old list can no
--   longer be read. Nothing asked each old address whether it lands on a real page after the
--   switch, nothing listed the addresses visitors tried that weren't there, an old address with
--   a "?" in it couldn't be forwarded, and every old blog post needed a line of its own.
--
-- WHAT CHANGES
--   presence_old_pages: the old site's page addresses, kept the first time they are read (or
--     named in a pasted list), one row per address, with what the newest live check found
--     (a page, a forward, nothing, or an error) and where it landed. Up to 2,000 a site (the code
--     keeps to that).
--   presence_old_sites: one row per site: the old site's address, when its page list was read,
--     how many pages it had, and what its home page carried (Google's and Bing's proof codes,
--     the analytics tags, which builder made it), for the launch list.
--   Both: only the server's own key reads or writes them (row security on, no rules, no grants
--     to the public roles). No row exists today.
--   presence_redirects.from_path: may now end in a "?" part of up to four plain names
--     (/page/?id, /?p), which the site's forwards file writes as id=:q1, or end in /* (a folder
--     rule: /blog/* sends every address under /blog/ on). Every forward on file today is plain,
--     so none changes.
--   presence_visits.kind: gains 'missing', a visit to the "not found" page. Every visit on file
--     keeps its kind.

create table if not exists public.presence_old_pages (
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  path text not null check (path ~ '^/' and length(path) between 2 and 300 and path !~ '\s'),
  from_host text not null default '' check (length(from_host) <= 253),
  source text not null default 'sitemap' check (source in ('sitemap', 'list')),
  kept_at timestamptz not null default now(),
  checked_at timestamptz,
  check_state text check (check_state in ('page', 'forwards', 'missing', 'error')),
  lands_at text not null default '' check (length(lands_at) <= 300),
  primary key (site_id, path)
);

alter table public.presence_old_pages enable row level security;
revoke all on table public.presence_old_pages from anon, authenticated, public;

comment on table public.presence_old_pages is
  'Builder item 524: the old website''s page addresses, kept when first read (its sitemap, or a pasted list), and what the newest live check of each found (routes/old_addresses.ts). Server key only.';

create table if not exists public.presence_old_sites (
  site_id uuid primary key references public.presence_sites(id) on delete cascade,
  host text not null check (length(host) between 3 and 253),
  read_at timestamptz not null default now(),
  pages integer not null default 0 check (pages >= 0),
  facts jsonb not null default '{}'::jsonb check (jsonb_typeof(facts) = 'object' and pg_column_size(facts) <= 4096)
);

alter table public.presence_old_sites enable row level security;
revoke all on table public.presence_old_sites from anon, authenticated, public;

comment on table public.presence_old_sites is
  'Builder items 522, 524 and 525: the old website a site moved from: its address, when its page list was read, and what its home page carried (proof codes, analytics tags, its builder). Server key only.';

alter table public.presence_redirects drop constraint if exists presence_redirects_from_path_check;
alter table public.presence_redirects add constraint presence_redirects_from_path_check
  check (from_path ~ '^/' and from_path !~ '://'
         and (position('?' in from_path) = 0 or from_path ~ '^/[^?*]*\?[A-Za-z0-9_-]+(&[A-Za-z0-9_-]+){0,3}$')
         and (position('*' in from_path) = 0 or from_path ~ '^/[^?*]*/\*$'));

alter table public.presence_visits drop constraint if exists presence_visits_kind_check;
alter table public.presence_visits add constraint presence_visits_kind_check
  check (kind in ('pageview','phone','email','cta','download','outbound','button','leave','missing'));

comment on column public.presence_visits.kind is
  'pageview, a press (phone, email, cta, download, outbound, button), leave (time on a page), or missing: a visit to the "not found" page (builder item 524).';

select public.presence_ledger_note(327, 'move_over');
