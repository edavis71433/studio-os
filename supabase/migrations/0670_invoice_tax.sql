-- 0670: Sales tax on an invoice made by hand and on a recurring one (builder item 839).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 670 in the ledger. Applied first,
-- it changes nothing by itself: every studio starts with no rate and no recurring invoice is taxed.
--
-- WHAT IT ADDS
--   presence_settings.invoice_tax_rate          the studio's own rate, a percent (9.5). 0 = off, for everyone today.
--   presence_recurring_invoices.taxed           whether each invoice of this schedule adds that tax.
--   An invoice keeps its tax as one of its lines (presence_invoices.lines, there since 0167), so
--   presence_invoices is not touched and no invoice changes by a cent.
--
-- No row changes, no function, no policy. Both tables keep the access they have.

alter table public.presence_settings
  add column if not exists invoice_tax_rate numeric(6,3) not null default 0
    check (invoice_tax_rate >= 0 and invoice_tax_rate <= 30);
comment on column public.presence_settings.invoice_tax_rate is
  'Builder item 839: the studio''s own sales tax rate, a percent; 0 = off. Used only on the invoice lines the studio ticks.';

alter table public.presence_recurring_invoices
  add column if not exists taxed boolean not null default false;
comment on column public.presence_recurring_invoices.taxed is
  'Builder item 839: each invoice adds tax at the rate in Settings on the day it goes out. amount_cents is before tax.';

-- rollback (the server from before builder item 839 goes back FIRST, with "Rollback Functions",
-- rollback.yml, that release's commit and rollback-production typed: without these columns the
--   new one stops sending recurring invoices, with no alert):
--           alter table public.presence_recurring_invoices drop column if exists taxed;
--           alter table public.presence_settings drop column if exists invoice_tax_rate;
--           delete from public.presence_change_ledger where number = 670;   (or a later release thinks they are there)
--   Before that server goes back: write down and pause the recurring invoices that add tax (it would send them without
--   it), and afterwards type the amount on any deal with tax added by hand. The pack has both in full.
--   Invoices already made keep their tax line.

select public.presence_ledger_note(670, 'invoice_tax');
