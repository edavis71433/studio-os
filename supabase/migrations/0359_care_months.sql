-- rollback: drop table if exists public.presence_care_months;
--           (the notice kind 'care_month' may stay on the list: it holds nothing on its own)
--           delete from public.presence_change_ledger where number = 359;   -- takes 0359 out of the change ledger, so the next release stops and asks for it
--
-- ── The monthly care round for retainer clients (sales list item 261) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS SALES ITEM 261 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, the "This month" board says it
-- needs one database step, and nothing else changes.
--
-- WHY (Nov 29 2026 whole-product check, 18-holistic-operations.md gap 11)
--   A retainer charges by itself and the monthly report sends by itself, but nothing said which
--   retainer clients still need something this month, nothing showed which were done, and
--   nothing told the client what was done. At five clients Eric can remember; at thirty he can't.
--
-- WHAT CHANGES
--   presence_care_months: one row per retainer deal per month, "what I did", when, and who wrote
--   it. Saving it also puts a line in the client's portal and in their next monthly report.
--   Only the server's own key reads or writes it: row security on, no rules, no grants to the
--   public roles.
--   presence_plan_notices kind 'care_month': on the 20th, Home says which retainer clients have
--   nothing yet. Added to the kinds already allowed, whichever they are; none is taken away.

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

select public.presence_ledger_note(359, 'care_months');
