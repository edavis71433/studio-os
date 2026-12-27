-- ── "Start emails again" for one business leaves an unsubscribe from everyone in place (round eight, review L01 #10) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ROUND EIGHT'S SAFETY FIXES (the release refuses to go out
-- until production's change ledger has this number). Until it lands, "Start emails again" on a
-- business's page, for someone who once unsubscribed from everyone, answers "That didn't go
-- through" and they stay unsubscribed: the safe way round.
--
-- WHY
--   An unsubscribe from everyone (a link sent before builder item 532) is one row with scope 'all'.
--   "Start emails again" on one business's page deleted that row too, so every business could
--   email the person again, though they had said yes to one. Now the 'all' row stays, and the one
--   business gets a row of its own with reason 'opt_in', which lets its mail through and nobody
--   else's (_shared/email_infra.ts suppressionFor). An unsubscribe pressed again takes it back.
--
-- WHAT CHANGES
--   The rule that a row other than an unsubscribe must cover every business now also allows a
--   yes for one business; a yes can never cover every business. No row changes.

alter table public.suppressed_emails drop constraint if exists suppressed_emails_hard_is_all;
alter table public.suppressed_emails add constraint suppressed_emails_hard_is_all
  check (coalesce(reason, 'opt_out') in ('opt_out', 'opt_in') or scope = 'all');

alter table public.suppressed_emails drop constraint if exists suppressed_emails_yes_is_one;
alter table public.suppressed_emails add constraint suppressed_emails_yes_is_one
  check (coalesce(reason, 'opt_out') <> 'opt_in' or scope <> 'all');

-- rollback: delete from public.suppressed_emails where reason = 'opt_in';
--           alter table public.suppressed_emails drop constraint if exists suppressed_emails_yes_is_one;
--           alter table public.suppressed_emails drop constraint if exists suppressed_emails_hard_is_all;
--           alter table public.suppressed_emails add constraint suppressed_emails_hard_is_all
--             check (coalesce(reason, 'opt_out') = 'opt_out' or scope = 'all');
--           delete from public.presence_change_ledger where number = 556;   -- takes 0556 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(556, 'unsubscribe_yes_per_business');
