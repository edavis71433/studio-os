-- ===========================================================================
--  APPLY PACK - migration 0670  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 839 (the release refuses to go out until
--  the change ledger has 670). IDEMPOTENT (columns "if not exists"), safe to re-run.
--  Adds a tax rate to a studio's settings (0 = off, for everyone) and a mark on a
--  recurring invoice (off for every one). No existing row changes, and no invoice
--  changes by a cent.
--
--  Why: builder item 839. Sales tax could only come from a proposal's own rate.
--
--  Who can read it: the same as the rest of both tables.
--
--  Rollback (only if ever needed). BEFORE THE OLD SERVER GOES BACK, on the new one:
--    write down every recurring invoice that adds tax, and pause each on its deal. The old
--    server knows nothing of the mark and would send them without their tax:
--      select id, deal_id, title, amount_cents, next_on from public.presence_recurring_invoices
--       where taxed and deleted_at is null and status in ('active','paused');
--    And after it is back, type the amount of the next invoice on any deal that had tax added by
--    hand: left blank, the old server counts that tax as part of the price and bills too little.
--  Then PUT THE OLD SERVER BACK, before the lines below: run "Rollback Functions"
--  (.github/workflows/rollback.yml) with the commit of the release before builder item 839,
--  and type rollback-production (docs/RUN-SHEET.md, "Undo a release"; deploy.yml ships main only).
--  Check the old server is live, and only then run this. The
--  new server asks for these columns by name, so with them gone and the new server still
--  up, recurring invoices stop going out, with no alert.
--    alter table public.presence_recurring_invoices drop column if exists taxed;
--    alter table public.presence_settings drop column if exists invoice_tax_rate;
--  Take its number out of the ledger too, or a later release goes out thinking they are there:
--    delete from public.presence_change_ledger where number = 670;
--
--  Covers: supabase/migrations/0670_invoice_tax.sql
-- ===========================================================================

alter table public.presence_settings
  add column if not exists invoice_tax_rate numeric(6,3) not null default 0
    check (invoice_tax_rate >= 0 and invoice_tax_rate <= 30);
comment on column public.presence_settings.invoice_tax_rate is
  'Builder item 839: the studio''s own sales tax rate, a percent; 0 = off. Used only on the invoice lines the studio ticks.';

alter table public.presence_recurring_invoices
  add column if not exists taxed boolean not null default false;
comment on column public.presence_recurring_invoices.taxed is
  'Builder item 839: each invoice adds tax at the rate in Settings on the day it goes out. amount_cents is before tax.';

-- check: both columns are there, and nobody has a rate or a taxed schedule
select (select count(*) from information_schema.columns where table_schema = 'public'
          and ((table_name = 'presence_settings' and column_name = 'invoice_tax_rate')
            or (table_name = 'presence_recurring_invoices' and column_name = 'taxed'))) as columns_added,
       (select count(*) from public.presence_settings where invoice_tax_rate > 0) as rates_set,
       (select count(*) from public.presence_recurring_invoices where taxed) as schedules_taxed;

select public.presence_ledger_note(670, 'invoice_tax');
