-- ── Which payment is settling on an invoice (Dec 13 2026 review, 04 #14a; sales 338) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS IT (the release refuses to go out until production's
-- change ledger has this number). Until it lands, the webhook works as before.
--
-- WHY
--   A bank payment takes days to settle; the invoice shows Processing meanwhile. A failed
--   payment on a Processing invoice was taken as that bank payment bouncing: the stamp came off,
--   the pay link was removed and the client was emailed a fresh one, without checking it was the
--   same payment. A card declined in a second tab while the bank payment was on its way did all
--   of that, inviting a second payment.
--
-- WHAT
--   presence_invoices.processing_ref: the Stripe payment that is settling, written with
--   processing_since. A failed payment is a bounce only when it is that payment.

alter table public.presence_invoices add column if not exists processing_ref text not null default '';
comment on column public.presence_invoices.processing_ref is
  'Sales 338 (Dec 13 2026 review, 04 #14a): the Stripe payment (payment intent id) that is settling, written with processing_since. A failed payment is read as a bounce only when it is this one.';

-- the API server learns of the new column now, not at its next reload
notify pgrst, 'reload schema';

select public.presence_ledger_note(602, 'settling_payment');
-- rollback: alter table public.presence_invoices drop column if exists processing_ref;
--   (any failed payment on a Processing invoice is read as its bounce again, the old fault)
--   delete from public.presence_change_ledger where number = 602;   -- takes 0602 out of the change ledger, so the next release stops and asks for it
