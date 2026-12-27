-- rollback:
--   alter table public.presence_identity drop constraint if exists presence_identity_opening_more_len;
--   alter table public.presence_identity drop constraint if exists presence_identity_booking_label_len;
--   alter table public.presence_identity drop column if exists opening_more;
--   alter table public.presence_identity drop column if exists booking_label;
--   delete from public.presence_change_ledger where number = 400;   -- takes 0400 out of the change ledger, so the next release stops and asks for it
--
-- ── The opening's second line and its main button's own words (builder item 619) ──
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS ITEM 619 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, Business details reads and saves
-- everything as before, and the two new fields say they can't be saved yet.
--
-- WHY (Dec 6 2026, the studio's own site rebuilt on Studio OS)
--   The top of Home held one line under the headline, 150 characters, so the third sentence of
--   the studio's opening was left out. Its main button could only say the kind of business's own
--   words ("Get in touch"), never "Book a free call".
--
-- WHAT CHANGES
--   presence_identity.opening_more: a second line under the opening's first, 300 characters at
--     most. '' means none, so every site that exists today draws exactly as before.
--   presence_identity.booking_label: the words on the booking button, 40 characters at most.
--     '' means the kind of business's own words, as today.
alter table public.presence_identity
  add column if not exists opening_more text not null default '';
alter table public.presence_identity
  add column if not exists booking_label text not null default '';
alter table public.presence_identity drop constraint if exists presence_identity_opening_more_len;
alter table public.presence_identity
  add constraint presence_identity_opening_more_len check (char_length(opening_more) <= 300);
alter table public.presence_identity drop constraint if exists presence_identity_booking_label_len;
alter table public.presence_identity
  add constraint presence_identity_booking_label_len check (char_length(booking_label) <= 40);

comment on column public.presence_identity.opening_more is
  'Builder item 619: a second line under the first at the top of Home, 300 characters at most. Empty means none.';
comment on column public.presence_identity.booking_label is
  'Builder item 619: the words on the booking button, 40 characters at most. Empty means the kind of business''s own words.';

select public.presence_ledger_note(400, 'opening_words');
