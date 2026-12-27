-- ── Each seat on a studio's team has a name of its own (sales item 214) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS SALES ITEM 214 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, people are named by their address.
--
-- WHY (Salesforce review, item 214)
--   With a second person on the team, people were named by the start of their email address
--   ("info@" became "Info"). Now each seat can carry the name its person goes by.
--
-- WHAT CHANGES
--   presence_agency_members.display_name: empty until the person (or an owner) sets it in Settings,
--   Team. Nothing else changes.

alter table public.presence_agency_members add column if not exists display_name text;
comment on column public.presence_agency_members.display_name is
  'Sales item 214: the name this seat goes by on Pipeline, To-dos and the Inbox (set in Settings, Team). Empty: the address.';

select public.presence_ledger_note(522, 'seat_names');
-- rollback: alter table public.presence_agency_members drop column if exists display_name;
--   delete from public.presence_change_ledger where number = 522;   -- takes 0522 out of the change ledger, so the next release stops and asks for it
