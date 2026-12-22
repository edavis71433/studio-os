-- ROLLBACK (only if ever needed). Put the old server back first: run "Rollback Functions" (rollback.yml) with
-- the commit of the release before sales items 253, 255 and 354, typing rollback-production; check it is live, and only then:
--   alter table public.presence_pitch_packs drop column if exists last_viewed_at, drop column if exists views;
--   alter table public.presence_deal_tasks drop column if exists prospect_id;
--   alter table public.presence_prospects drop column if exists site_checked_at, drop column if exists site_reason;
-- (the kind 'pack_looked' may stay on the notices' list: it holds nothing on its own.) Take its number out of the
-- ledger too, or a later release goes out thinking the columns are there:
--   delete from public.presence_change_ledger where number = 655;
--
-- Sales items 255 and 253 (Dec 21 2026): the Prospects page.
--   site_reason     why a prospect's website needs work, so the list says "Not made for phones"
--                   and never a number;
--   site_checked_at the day that was seen (sales item 354);
--   prospect_id     the prospect a call-back to-do is about, so it opens them, and a new day moves
--                   that to-do instead of adding another;
--   views,          how many times each pitch pack was looked at, and when last. Nothing about
--   last_viewed_at  the visitor is kept;
--   pack_looked     the notice behind the one Needs you row for the first look.
-- Adds five columns, an index and a kind of notice; changes and removes no row. Every page works
-- without it: the draft and the list still work, a call-back is added as it was, nothing is counted.
alter table public.presence_prospects add column if not exists site_reason text check (site_reason is null or char_length(site_reason) <= 60);
alter table public.presence_prospects add column if not exists site_checked_at timestamptz;
alter table public.presence_deal_tasks add column if not exists prospect_id uuid references public.presence_prospects(id) on delete set null;
create index if not exists presence_deal_tasks_prospect_id_idx on public.presence_deal_tasks (prospect_id);
alter table public.presence_pitch_packs add column if not exists views integer not null default 0 check (views >= 0);
alter table public.presence_pitch_packs add column if not exists last_viewed_at timestamptz;
comment on column public.presence_prospects.site_reason is
  'Sales item 255: why the quick look says their website needs work (phone, insecure, no_title; comma-separated, empty when nothing). Null on rows kept before this: the list looks at those again.';
comment on column public.presence_prospects.site_checked_at is
  'Sales item 354: when a look last saw how their website is. A look that could not tell does not move it. Null on rows kept before this.';
comment on column public.presence_deal_tasks.prospect_id is
  'Sales item 255: the prospect a "Call back on" to-do is about, so the to-do opens them and a new day moves it.';
comment on column public.presence_pitch_packs.views is
  'Sales item 253: how many times the pitch pack was looked at, robots and the studio left out. A count and the last time only: nothing about who looked.';

-- one more kind of notice; every kind already on the list stays
do $$
declare
  want text[] := array['pack_looked'];
  have text[];
begin
  select coalesce(array_agg(distinct m[1]), '{}') into have
    from pg_constraint c
    cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
   where c.conrelid = 'public.presence_plan_notices'::regclass and c.conname = 'presence_plan_notices_kind_check';
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.presence_plan_notices drop constraint if exists presence_plan_notices_kind_check;
  execute format('alter table public.presence_plan_notices add constraint presence_plan_notices_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k));
end $$;

select public.presence_ledger_note(655, 'prospect_looks');
