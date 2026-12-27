-- rollback: alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
--           alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('money', 'sign_in', 'agreement'));
--           (any 'proposal' rows must be changed to 'agreement' first)
--           delete from public.presence_change_ledger where number = 420;   -- takes 0420 out of the change ledger, so the next release stops and asks for it
--
-- ── Proposal emails keep their own kind in the outbox (sales item 297) ──
-- APPLY BY HAND: main's newest change is above this number, so the release gate (which reads
-- the newest number) can't see whether this one ran. Until it runs, the server keeps a proposal
-- email as 'agreement', as it always did (lib/email_outbox.ts asks again with that kind).
--
-- WHY (Nov 30 test, sales item 297)
--   The outbox (builder item 393, 0268) filed both proposal emails of the test as kind
--   'agreement', so any count or retry that reads the kind counted them as agreements.
--
-- WHAT CHANGES
--   email_outbox.kind also takes 'proposal'. No rows are changed: the two kept as 'agreement'
--   stay as they were sent.

alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('money', 'sign_in', 'agreement', 'proposal'));

select public.presence_ledger_note(420, 'outbox_proposal_kind');
