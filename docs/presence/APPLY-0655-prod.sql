-- ===========================================================================
--  APPLY PACK - migration 0655  (owner-apply, prod)
-- ===========================================================================
--  Covers: supabase/migrations/0655_prospect_looks.sql
--
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), just BEFORE the deploy.yml
--  run that ships sales items 253, 255 and 354 (the release refuses to go out until the change ledger
--  has 655). Safe to re-run: columns and the index are added only when missing.
--
--  What it does: a prospect keeps why its website needs work, and the day that was seen; a call-back to-do keeps which
--  prospect it is about; a pitch pack keeps how many times it was looked at and when last (nothing
--  about the visitor); and notices may be of the kind pack_looked. Changes and removes no row.
--
--  If the deploy went first: nothing breaks. The list and the draft work, a call-back is added as
--  it was before, and looks are not counted until this runs.
--
--  Rollback (only if ever needed). PUT THE OLD SERVER BACK FIRST: run "Rollback Functions"
--  (.github/workflows/rollback.yml) with the commit of the release before sales items 253, 255 and 354,
--  and type rollback-production (docs/RUN-SHEET.md, "Undo a release"; deploy.yml ships main only).
--  Check the old server is live, and only then run this.
--    alter table public.presence_pitch_packs drop column if exists last_viewed_at, drop column if exists views;
--    alter table public.presence_deal_tasks drop column if exists prospect_id;
--    alter table public.presence_prospects drop column if exists site_checked_at, drop column if exists site_reason;
--  The kind pack_looked may stay on the notices' list: it holds nothing on its own.
--  Take its number out of the ledger too, or a later release goes out thinking the columns
--  are there:
--    delete from public.presence_change_ledger where number = 655;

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

-- Check: expect 5 and true.
select (select count(*) from information_schema.columns where table_schema = 'public' and (table_name, column_name) in
  (('presence_prospects','site_reason'), ('presence_prospects','site_checked_at'), ('presence_deal_tasks','prospect_id'), ('presence_pitch_packs','views'), ('presence_pitch_packs','last_viewed_at'))) as columns_added,
  (select pg_get_constraintdef(oid) like '%pack_looked%' from pg_constraint where conrelid = 'public.presence_plan_notices'::regclass and conname = 'presence_plan_notices_kind_check') as kind_added;
