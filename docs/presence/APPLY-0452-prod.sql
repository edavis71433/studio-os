-- ===========================================================================
--  APPLY PACK - migration 0452  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships sales item 238 (the release refuses to go out until production's ledger has 452).
--  SAFE TO RE-RUN: every statement checks first.
--
--  Why: a payment plan's later parts can now go by themselves a few days before their date,
--  once, instead of waiting for the studio's Send. The plan's switch sets it on the parts it
--  makes; Change on an invoice turns it on or off.
--  Expect: one new column, false on every invoice there is (nothing goes by itself until someone
--  turns the switch on), and one small index.
--
--  Covers: supabase/migrations/0452_plan_parts_by_themselves.sql
-- ===========================================================================

alter table public.presence_invoices add column if not exists send_on_due boolean not null default false;
comment on column public.presence_invoices.send_on_due is
  'Sales item 238: this unsent payment plan part goes by itself a few days before its due date, once (the pay link is the claim).';
create index if not exists presence_invoices_send_on_due_idx
  on public.presence_invoices (due_date)
  where send_on_due and status = 'open' and stripe_url is null and deleted_at is null;

-- Verify (expect the column, default false, and the index):
select column_name, data_type, column_default from information_schema.columns where table_schema = 'public' and table_name = 'presence_invoices' and column_name = 'send_on_due';
select indexname from pg_indexes where schemaname = 'public' and indexname = 'presence_invoices_send_on_due_idx';

select public.presence_ledger_note(452, 'plan_parts_by_themselves');
