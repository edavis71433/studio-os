-- ===========================================================================
--  APPLY PACK - migration 0335  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 526 (the release refuses to go out until production's ledger has 335).
--  SAFE TO RE-RUN: every column is added only if it isn't there, and the one row only if missing.
--  It can run before or after the packs 0327 to 0334: none of them touches these columns. If one
--  of those lower numbers is merged after this, the release gate (which reads the newest number)
--  can't see it, so run it by hand before its release.
--
--  Why: at zero hosting credits the host pauses every client site at once, and the uptime round
--  then emailed the studio, the platform and each client once per site. The round now holds each
--  site's own alarm when most sites fail together and sends one alarm instead; it remembers which
--  sites it held (presence_sites.uptime_held_at) and that the alarm went (presence_ops_state). The
--  credits watch emails once per level a billing period and remembers what it said, and the
--  weekly read of each site's page views is kept for Health's Hosting card.
--  It writes no data except the ops row (id 1) if it is missing; every new column starts empty.
--  No grants change: presence_sites stays read-only to signed-in users, presence_ops_state stays
--  service-role only (row-level security on, no policy).
--
--  Covers: supabase/migrations/0335_bad_days_alarms.sql
-- ===========================================================================

alter table public.presence_sites add column if not exists uptime_held_at timestamptz;
comment on column public.presence_sites.uptime_held_at is
  'Builder item 526: when an uptime round that was mostly down held this site''s own alarm (monitor/heartbeat.ts). Cleared when the site answers again (quietly) or when its alarm is sent after the rest are back.';

alter table public.presence_ops_state
  add column if not exists hosting_checked_at timestamptz,
  add column if not exists hosting_told jsonb,
  add column if not exists traffic_week jsonb,
  add column if not exists mass_down_seen_at timestamptz,
  add column if not exists mass_down_told_at timestamptz,
  add column if not exists mass_down jsonb;
comment on column public.presence_ops_state.hosting_told is
  'Builder item 526: the credits level last emailed about, {period, level, at}; one email per level a billing period (ops/hosting_watch.ts).';
comment on column public.presence_ops_state.mass_down_told_at is
  'Builder item 526: when the one "most client sites aren''t answering" alarm went; cleared with the "answering again" email (monitor/heartbeat.ts).';

insert into public.presence_ops_state (id) values (1) on conflict (id) do nothing;

-- Verify (expect 1 and 6, the one row, and no grant to anon or authenticated on presence_ops_state):
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_sites' and column_name = 'uptime_held_at') as sites_column,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_ops_state'
          and column_name in ('hosting_checked_at', 'hosting_told', 'traffic_week', 'mass_down_seen_at', 'mass_down_told_at', 'mass_down')) as ops_columns,
       (select count(*) from public.presence_ops_state where id = 1) as ops_row,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'presence_ops_state' and grantee in ('anon', 'authenticated')) as open_grants;

select public.presence_ledger_note(335, 'bad_days_alarms');
