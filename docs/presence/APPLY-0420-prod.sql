-- ===========================================================================
--  APPLY PACK - migration 0420  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), before or after the deploy
--  that ships sales item 297. Main's newest change (0426) is above this number, so the release
--  gate can't see whether it ran: run it by hand. Until it runs, proposal emails are kept in the
--  outbox as 'agreement', as before, so nothing breaks either way.
--  SAFE TO RE-RUN: it drops and re-adds the same check. It touches no other pack's tables.
--
--  Why: the email outbox filed proposal emails as agreements (both proposals sent in the Nov 30
--  test were kept as kind 'agreement'). Proposals get their own kind, so any count or retry that
--  reads the kind is right. No rows change.
--
--  Covers: supabase/migrations/0420_outbox_proposal_kind.sql
-- ===========================================================================

alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('money', 'sign_in', 'agreement', 'proposal'));

-- check: the constraint now names proposal
select conname, pg_get_constraintdef(oid) as rule from pg_constraint where conrelid = 'public.email_outbox'::regclass and conname = 'email_outbox_kind_check';

select public.presence_ledger_note(420, 'outbox_proposal_kind');
