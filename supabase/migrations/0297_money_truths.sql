-- 0297 — Money truths before late fees and reminders are switched on (sales items 220, 224 and
-- 226, Nov 29 2026 review).
--
-- presence_invoices
--   late_fee_waived_at   sales item 224: when the studio pressed "Waive the late fee". The fee
--                        comes off the invoice, and the reminder sweep never adds one to it
--                        again (lateFeeDue in commerce/lifecycle.ts). Null = never waived. Until
--                        this column is there the sweep adds no late fee at all, because it could
--                        not tell a waived one.
--   said_paid_refused    sales item 226: how many times the studio answered "Not received" to the
--                        client's "Paid another way". After two, a claim still reaches the studio
--                        but no longer pauses the reminders or the late fee. 0 to 1000.
-- presence_customer_costs
--   sales item 220: a cost still tied to an invoice that was voided is let go, so it waits for
--   the next invoice and can be changed or removed. The void route does this from now on; this
--   puts right any that were voided before. Production had no costs on Nov 29 2026, so there it
--   finds nothing. Safe to run twice.
-- No status list, deal-event kind or notice kind changes: an undone give-back is a 'money_back'
-- deal event with detail.undone, a waived fee an 'invoice_changed' one with
-- detail.late_fee_waived, and the late fee's line for the studio rides deal_followup
-- (invremind:<id>:latefee), under the invoice's reminder prefix.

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

update public.presence_customer_costs c
   set invoice_id = null, updated_at = now()
  from public.presence_invoices i
 where c.invoice_id = i.id and c.site_id = i.site_id
   and i.status in ('void', 'canceled') and c.deleted_at is null;

-- rollback:
--   alter table public.presence_invoices drop constraint if exists presence_invoices_said_paid_refused_check;
--   alter table public.presence_invoices drop column if exists said_paid_refused;
--   alter table public.presence_invoices drop column if exists late_fee_waived_at;
--   (the freed costs need no undo: each waits for the next invoice, as a new cost would)
--   delete from public.presence_change_ledger where number = 297;   -- takes 0297 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(297, 'money_truths');
