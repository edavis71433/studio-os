-- ===========================================================================
--  APPLY PACK - migration 0602  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships round nine's money fixes (sales 338, finding 04 #14a). IDEMPOTENT (the column is
--  added only once), safe to re-run.
--
--  Why: a card declined in a second tab while a bank payment was settling was read as that
--  bank payment bouncing: the pay link came off and the client was emailed a fresh one.
--
--  What it changes: one new column on presence_invoices, empty for every row. Nothing else.
--
--  If the deploy went first: the webhook stamps Processing without the payment's id and reads
--  every failed payment on a Processing invoice as its bounce, as before. The release gate stops
--  that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_invoices drop column if exists processing_ref;
--    delete from public.presence_change_ledger where number = 602;   -- takes 0602 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0602_settling_payment.sql
-- ===========================================================================

alter table public.presence_invoices add column if not exists processing_ref text not null default '';
comment on column public.presence_invoices.processing_ref is
  'Sales 338 (Dec 13 2026 review, 04 #14a): the Stripe payment (payment intent id) that is settling, written with processing_since. A failed payment is read as a bounce only when it is this one.';

notify pgrst, 'reload schema';

select public.presence_ledger_note(602, 'settling_payment');
