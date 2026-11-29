-- ===========================================================================
--  APPLY PACK - migration 0301  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), AFTER APPLY-0292
--  and BEFORE the deploy.yml run that ships sales item 218 (the release refuses to go
--  out until production's ledger has 301).
--  IDEMPOTENT ("if not exists", "drop constraint if exists"), additive, safe to re-run.
--
--  Why: Remind on the Documents page sends a reminder, then one more a week later at the
--  soonest. remind_count says how many went, and the guard rides it. Each check here is
--  new, on a new column; no existing check list is touched.
--  Production on Nov 29 2026: no document had been reminded, so the updates change 0 rows.
--
--  Covers: supabase/migrations/0301_documents_remind_twice.sql
-- ===========================================================================

alter table public.presence_proposals add column if not exists remind_count smallint not null default 0;
alter table public.presence_estimates add column if not exists remind_count smallint not null default 0;
alter table public.presence_contracts add column if not exists remind_count smallint not null default 0;

alter table public.presence_proposals drop constraint if exists presence_proposals_remind_count_check;
alter table public.presence_proposals add constraint presence_proposals_remind_count_check check (remind_count between 0 and 9);
alter table public.presence_estimates drop constraint if exists presence_estimates_remind_count_check;
alter table public.presence_estimates add constraint presence_estimates_remind_count_check check (remind_count between 0 and 9);
alter table public.presence_contracts drop constraint if exists presence_contracts_remind_count_check;
alter table public.presence_contracts add constraint presence_contracts_remind_count_check check (remind_count between 0 and 9);

update public.presence_proposals set remind_count = 1 where reminded_at is not null and remind_count = 0;
update public.presence_estimates set remind_count = 1 where reminded_at is not null and remind_count = 0;
update public.presence_contracts set remind_count = 1 where reminded_at is not null and remind_count = 0;

comment on column public.presence_proposals.remind_count is
  'Sales item 218: reminders sent by hand from the Documents page; two at most, a week apart.';
comment on column public.presence_estimates.remind_count is
  'Sales item 218: reminders sent by hand from the Documents page; two at most, a week apart.';
comment on column public.presence_contracts.remind_count is
  'Sales item 218: reminders sent by hand from the Documents page; two at most, a week apart.';

-- Verify right away (expect: 3 columns, 3 checks; the ledger line follows):
select table_name, column_name, column_default, is_nullable from information_schema.columns
 where table_schema = 'public' and column_name = 'remind_count' order by 1;
select conname from pg_constraint where conname like 'presence_%_remind_count_check' order by 1;

select public.presence_ledger_note(301, 'documents_remind_twice');
