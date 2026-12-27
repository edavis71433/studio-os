-- ── A paid booking deposit's confirmation, told once and tried again (Dec 13 2026 review, L02 #19g; sales 344) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS IT (the release refuses to go out until production's
-- change ledger has this number). Until it lands, a paid deposit's confirmation goes out once, as
-- before, and is not tried again if it fails.
--
-- WHY
--   When a customer paid a booking's deposit, the booking was made and its confirmation email and
--   the owner's alert were started once. If that step threw, it was logged and never tried again:
--   the booking stood with nobody told. Stripe Connect is not switched on yet, so no deposit has
--   been paid on production.
--
-- WHAT
--   presence_appointments.deposit_told_at: when the confirmation and the owner's alert for a paid
--   deposit went. Claimed before telling, cleared again if the telling throws, so the deposit sweep
--   tries once more (for two days). A deposit already settled when this runs is marked told.

alter table public.presence_appointments add column if not exists deposit_told_at timestamptz;
comment on column public.presence_appointments.deposit_told_at is
  'Sales 344 (Dec 13 2026 review, L02 #19g): when the confirmation and the owner''s alert for a paid deposit went. Claimed first, cleared if the telling throws, so the deposit sweep tries again.';
update public.presence_appointments set deposit_told_at = coalesce(deposit_paid_at, now())
  where deposit_state in ('paid', 'kept', 'refunded', 'refund_failed') and deposit_told_at is null;

-- the API server learns of the new column now, not at its next reload
notify pgrst, 'reload schema';

select public.presence_ledger_note(600, 'deposit_told_at');
-- rollback: alter table public.presence_appointments drop column if exists deposit_told_at;
--   (a paid deposit's confirmation is then started once again, the old fault)
--   delete from public.presence_change_ledger where number = 600;   -- takes 0600 out of the change ledger, so the next release stops and asks for it
