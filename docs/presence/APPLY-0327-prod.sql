-- ===========================================================================
--  APPLY PACK - migration 0327  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder items 522 and 524 (the release refuses to go
--  out until the change ledger has 327). IDEMPOTENT ("if not exists", the two
--  rules dropped and added again), safe to re-run.
--
--  Why: builder items 522 and 524. Moving a client's website here keeps the old
--  site's page list the first time it is read (after the switch it can't be read
--  any more), checks each old address on the live site, and lists the addresses
--  visitors tried that aren't here. A forward may now carry a "?" part (/?p) or
--  be one rule for a whole old folder (/blog/*).
--
--  What changes:
--    two new, empty tables, presence_old_pages and presence_old_sites, that only
--    the server's own key can read or write (row security on, no rules, no grants
--    to the public roles);
--    the rule on presence_redirects.from_path now also lets a "?" part of plain
--    names and a folder rule ending in /* through (every forward on file is plain);
--    the rule on presence_visits.kind gains 'missing', a visit to the "not found"
--    page (every visit on file keeps its kind).
--
--  If the deploy went first it would still be safe: the old page list says it needs
--  this step, a "?" forward or folder rule is refused by the database, and a visit
--  to the "not found" page is kept as a page view. The release gate stops that
--  order anyway.
--
--  Rollback (only if ever needed; a "?" forward, a folder rule or a missing visit
--  has to be removed first):
--    drop table if exists public.presence_old_pages;
--    drop table if exists public.presence_old_sites;
--    alter table public.presence_redirects drop constraint if exists presence_redirects_from_path_check;
--    alter table public.presence_redirects add constraint presence_redirects_from_path_check
--      check (from_path ~ '^/' and from_path !~ '://' and position('?' in from_path) = 0);
--    alter table public.presence_visits drop constraint if exists presence_visits_kind_check;
--    alter table public.presence_visits add constraint presence_visits_kind_check
--      check (kind in ('pageview','phone','email','cta','download','outbound','button','leave'));
--    delete from public.presence_change_ledger where number = 327;   -- takes 0327 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0327_move_over.sql
-- ===========================================================================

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

-- check: both tables there, empty, row security on, the public roles kept out; both rules in place
select (select count(*) from public.presence_old_pages) as old_pages,
       (select count(*) from public.presence_old_sites) as old_sites,
       (select relrowsecurity from pg_class where oid = 'public.presence_old_pages'::regclass)
         and (select relrowsecurity from pg_class where oid = 'public.presence_old_sites'::regclass) as row_security,
       has_table_privilege('anon', 'public.presence_old_pages', 'select') or has_table_privilege('authenticated', 'public.presence_old_pages', 'select')
         or has_table_privilege('anon', 'public.presence_old_sites', 'select') or has_table_privilege('authenticated', 'public.presence_old_sites', 'select') as public_can_read,
       has_table_privilege('service_role', 'public.presence_old_pages', 'insert') and has_table_privilege('service_role', 'public.presence_old_sites', 'insert') as server_can_write,
       (select pg_get_constraintdef(oid) from pg_constraint where conname = 'presence_redirects_from_path_check') like '%\*$%' as folder_rule_allowed,
       (select pg_get_constraintdef(oid) from pg_constraint where conname = 'presence_visits_kind_check') like '%missing%' as missing_kind_allowed,
       (select count(*) from public.presence_redirects) as forwards_kept;

select public.presence_ledger_note(327, 'move_over');
