-- ===========================================================================
--  APPLY PACK - migration 0297  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships sales items 219, 220, 224 to 227 and 233 (the release refuses to go out until
--  production's ledger has 297). SAFE TO RE-RUN: every statement checks first.
--
--  Why: a late fee that was waived is never added again (late_fee_waived_at); after the studio
--  twice answers "Not received", the client's "Paid another way" pauses nothing
--  (said_paid_refused); and a cost tied to a voided invoice waits for the next one.
--  Expect on Nov 29 2026: two new columns, one check, costs_freed 0 (production has no costs).
--  Until this runs, the reminder sweep adds no late fee (late fees are off on every site anyway),
--  Waive answers "needs a quick database update", and Not received is not counted.
--
--  Covers: supabase/migrations/0297_money_truths.sql
-- ===========================================================================

alter table public.presence_invoices add column if not exists late_fee_waived_at timestamptz;
alter table public.presence_invoices add column if not exists said_paid_refused smallint not null default 0;
alter table public.presence_invoices drop constraint if exists presence_invoices_said_paid_refused_check;
alter table public.presence_invoices
  add constraint presence_invoices_said_paid_refused_check
  check (said_paid_refused between 0 and 1000);

comment on column public.presence_invoices.late_fee_waived_at is
  'Sales item 224: when the studio waived this invoice''s late fee. A waived fee is never added again.';
comment on column public.presence_invoices.said_paid_refused is
  'Sales item 226: how often the studio answered Not received to the client''s Paid another way. After two, a claim pauses nothing.';

with freed as (
  update public.presence_customer_costs c
     set invoice_id = null, updated_at = now()
    from public.presence_invoices i
   where c.invoice_id = i.id and c.site_id = i.site_id
     and i.status in ('void', 'canceled') and c.deleted_at is null
  returning c.id
)
select count(*) as costs_freed from freed;

-- Verify (expect: the two columns, then the check):
select column_name, data_type, column_default, is_nullable from information_schema.columns
 where table_schema = 'public' and table_name = 'presence_invoices'
   and column_name in ('late_fee_waived_at', 'said_paid_refused') order by 1;
select conname, pg_get_constraintdef(oid) from pg_constraint where conname = 'presence_invoices_said_paid_refused_check';

select public.presence_ledger_note(297, 'money_truths');
