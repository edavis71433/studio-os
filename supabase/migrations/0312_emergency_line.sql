-- rollback:
--   alter table public.presence_identity drop constraint if exists presence_identity_emergency_line_len;
--   alter table public.presence_identity drop column if exists emergency_line;
--   delete from public.presence_change_ledger where number = 312;   -- takes 0312 out of the change ledger, so the next release stops and asks for it
--
-- ── An emergency line beside Open now (builder list item 469) ──
-- APPLY THIS BEFORE (OR WITH) DEPLOYING THE FUNCTION. Until it lands, Business details reads and
-- saves everything as before, and the new field says it can't be saved yet.
--
-- WHAT CHANGES
--   presence_identity.emergency_line: one short line a trade puts in the strip under its
--     welcome, beside Open now ("Burst pipe? Call (818) 555-0199, day or night"), 90 characters
--     at most. A phone number in it becomes a tap to call. '' means none, so every site that
--     exists today draws exactly as before.
alter table public.presence_identity
  add column if not exists emergency_line text not null default '';
alter table public.presence_identity drop constraint if exists presence_identity_emergency_line_len;
alter table public.presence_identity
  add constraint presence_identity_emergency_line_len check (char_length(emergency_line) <= 90);

comment on column public.presence_identity.emergency_line is
  'Builder list item 469: one short line a trade puts beside Open now in the strip under its welcome; a phone number in it is a tap to call. Empty means none.';

select public.presence_ledger_note(312, 'emergency_line');
