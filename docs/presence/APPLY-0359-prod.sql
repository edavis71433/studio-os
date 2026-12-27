-- ===========================================================================
--  APPLY PACK - migration 0359  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships sales item 261 (the release refuses to go out until
--  the change ledger has 359). IDEMPOTENT ("if not exists", the notice kinds read
--  back and widened, never narrowed), safe to re-run. Adds one new, empty table and
--  one notice kind; no existing row is touched.
--
--  Why: sales list item 261. The "This month" board for retainer clients: what the
--  studio did each month, shown to the client in the portal and in their next
--  monthly report; on the 20th, Home says which retainer clients have nothing yet.
--
--  Who can read it: only the server's own key. Row security is on with no rules,
--  and the public roles have no grants.
--
--  If the deploy went first it would still be safe: the board would say it needs
--  this step, and nothing else would change. The release gate stops that order anyway.
--
--  Rollback (only if ever needed):
--    drop table if exists public.presence_care_months;
--    delete from public.presence_change_ledger where number = 359;   -- takes 0359 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0359_care_months.sql
-- ===========================================================================

create table if not exists public.presence_care_months (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  deal_id uuid not null references public.presence_deals(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  what_i_did text not null default '' check (char_length(what_i_did) <= 2000),
  done_at timestamptz,
  done_by text,
  updated_at timestamptz not null default now(),
  unique (deal_id, month)
);
create index if not exists presence_care_months_site_month_idx on public.presence_care_months (site_id, month);

alter table public.presence_care_months enable row level security;
revoke all on table public.presence_care_months from anon, authenticated, public;

do $$
declare
  want text[] := array['care_month'];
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

comment on table public.presence_care_months is
  'Sales item 261: the monthly care round, one row per retainer deal per month: what the studio did, shown to the client in the portal and in the next monthly report. Server key only.';

-- check: the table is there and empty, row security on, the public roles can't touch it, and the kind is allowed
select (select count(*) from public.presence_care_months) as rows,
       (select relrowsecurity from pg_class where oid = 'public.presence_care_months'::regclass) as row_security,
       has_table_privilege('anon', 'public.presence_care_months', 'select') as anon_can_read,
       has_table_privilege('authenticated', 'public.presence_care_months', 'select') as signed_in_can_read,
       (select pg_get_constraintdef(oid) like '%care_month%' from pg_constraint where conname = 'presence_plan_notices_kind_check') as care_notice_allowed;

select public.presence_ledger_note(359, 'care_months');
