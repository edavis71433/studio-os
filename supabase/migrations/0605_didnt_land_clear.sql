-- Sales item 357 (sixth full review, Dec 13 2026, report 03 #3): Didn't land can be cleared.
-- An email kept there (presence_inbound_held, 0520) could only be let in; a sales pitch sent to the
-- reply address sat under the Inbox's chips for 30 days. "Not someone I know" now marks it
-- 'dismissed': it leaves the list and the count, and the nightly clean-up still removes it at 30 days.
alter table public.presence_inbound_held drop constraint if exists presence_inbound_held_status_check;
alter table public.presence_inbound_held add constraint presence_inbound_held_status_check check (status in ('held', 'let_in', 'dismissed'));

select public.presence_ledger_note(605, 'didnt_land_clear');
-- rollback: update public.presence_inbound_held set status = 'held' where status = 'dismissed';
--   alter table public.presence_inbound_held drop constraint if exists presence_inbound_held_status_check;
--   alter table public.presence_inbound_held add constraint presence_inbound_held_status_check check (status in ('held', 'let_in'));
--   delete from public.presence_change_ledger where number = 605;   -- takes 0605 out of the change ledger, so the next release stops and asks for it
