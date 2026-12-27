-- ===========================================================================
--  APPLY PACK - migration 0600  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships round nine's money fixes (sales 344, finding L02 #19g). IDEMPOTENT (the column is
--  added only once; the fill only touches settled deposits with no mark), safe to re-run.
--
--  Why: when a booking's deposit was paid, its confirmation and the owner's alert were started
--  once; if that step threw, nobody was ever told. The told mark lets the deposit sweep try again.
--
--  What it changes: one new empty column on presence_appointments. A deposit already settled is
--  marked told (Stripe Connect is off, so none has been paid on production). Nothing else.
--
--  If the deploy went first: a paid deposit's confirmation goes out once, as before (the code
--  sees the column is missing). The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_appointments drop column if exists deposit_told_at;
--    delete from public.presence_change_ledger where number = 600;   -- takes 0600 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0600_deposit_told_at.sql
-- ===========================================================================

alter table public.presence_appointments add column if not exists deposit_told_at timestamptz;
comment on column public.presence_appointments.deposit_told_at is
  'Sales 344 (Dec 13 2026 review, L02 #19g): when the confirmation and the owner''s alert for a paid deposit went. Claimed first, cleared if the telling throws, so the deposit sweep tries again.';
update public.presence_appointments set deposit_told_at = coalesce(deposit_paid_at, now())
  where deposit_state in ('paid', 'kept', 'refunded', 'refund_failed') and deposit_told_at is null;

notify pgrst, 'reload schema';

select public.presence_ledger_note(600, 'deposit_told_at');
