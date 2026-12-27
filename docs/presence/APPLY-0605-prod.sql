-- ===========================================================================
--  APPLY PACK - migration 0605  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round nine's sales fixes (the release refuses to go out until the change
--  ledger has 605). IDEMPOTENT: the rule is dropped and made again, so it is safe to re-run.
--  Widens one rule on presence_inbound_held; changes no row.
--
--  Why: the sixth full review (Dec 13 2026), report 03 finding 3 (sales item 357). An email in
--  the Inbox's "Didn't land" could only be let in. A sales pitch sent to the reply address sat
--  there for 30 days. "Not someone I know" now marks it dismissed, so it leaves the list.
--
--  If the deploy went first: nothing breaks. "Not someone I know" answers that it needs one
--  database step, and the email stays in the list as before.
--
--  Rollback (only if ever needed):
--    update public.presence_inbound_held set status = 'held' where status = 'dismissed';
--    alter table public.presence_inbound_held drop constraint if exists presence_inbound_held_status_check;
--    alter table public.presence_inbound_held add constraint presence_inbound_held_status_check check (status in ('held', 'let_in'));
--    delete from public.presence_change_ledger where number = 605;   -- takes 0605 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0605_didnt_land_clear.sql
-- ===========================================================================

alter table public.presence_inbound_held drop constraint if exists presence_inbound_held_status_check;
alter table public.presence_inbound_held add constraint presence_inbound_held_status_check check (status in ('held', 'let_in', 'dismissed'));

select public.presence_ledger_note(605, 'didnt_land_clear');
