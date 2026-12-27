-- ===========================================================================
--  APPLY PACK - migration 0556  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round eight's safety fixes (the release refuses to go out until the change
--  ledger has 556). Run APPLY-0555 first. IDEMPOTENT (each rule is dropped and made again), safe
--  to re-run. Changes two rules on the unsubscribe list; no row changes.
--
--  Why: review L01 finding 10. "Start emails again" on one business's page also lifted an
--  unsubscribe from everyone, so every business could email that person again. Now the
--  unsubscribe from everyone stays, and that one business gets a yes of its own (reason opt_in).
--
--  If the deploy went first: that one case answers "That didn't go through" and the person stays
--  unsubscribed. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    delete from public.suppressed_emails where reason = 'opt_in';
--    alter table public.suppressed_emails drop constraint if exists suppressed_emails_yes_is_one;
--    alter table public.suppressed_emails drop constraint if exists suppressed_emails_hard_is_all;
--    alter table public.suppressed_emails add constraint suppressed_emails_hard_is_all
--      check (coalesce(reason, 'opt_out') = 'opt_out' or scope = 'all');
--    delete from public.presence_change_ledger where number = 556;   -- takes 0556 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0556_unsubscribe_yes_per_business.sql
-- ===========================================================================

alter table public.suppressed_emails drop constraint if exists suppressed_emails_hard_is_all;
alter table public.suppressed_emails add constraint suppressed_emails_hard_is_all
  check (coalesce(reason, 'opt_out') in ('opt_out', 'opt_in') or scope = 'all');

alter table public.suppressed_emails drop constraint if exists suppressed_emails_yes_is_one;
alter table public.suppressed_emails add constraint suppressed_emails_yes_is_one
  check (coalesce(reason, 'opt_out') <> 'opt_in' or scope <> 'all');

select public.presence_ledger_note(556, 'unsubscribe_yes_per_business');
