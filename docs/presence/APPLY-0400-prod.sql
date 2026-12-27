-- ===========================================================================
--  APPLY PACK - migration 0400  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 619 (the release refuses to go out until
--  the change ledger has 400). IDEMPOTENT ("if not exists", each check dropped
--  before it is added), safe to re-run. Adds two columns with empty defaults to
--  the business details; no row changes in a way anyone sees.
--
--  Why: builder item 619. The top of Home held one line under the headline, so
--  the third sentence of the studio's own opening was left out, and its main
--  button could only say "Get in touch", never "Book a free call". Business
--  details gains "A second line" and "Words on the button".
--
--  If the deploy went first: Business details reads and saves as before, and the
--  two new fields say they can't be saved yet. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_identity drop constraint if exists presence_identity_opening_more_len;
--    alter table public.presence_identity drop constraint if exists presence_identity_booking_label_len;
--    alter table public.presence_identity drop column if exists opening_more;
--    alter table public.presence_identity drop column if exists booking_label;
--    delete from public.presence_change_ledger where number = 400;   -- takes 0400 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0400_opening_words.sql
-- ===========================================================================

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

-- check: both columns are there, and no site uses them yet
select count(*) filter (where opening_more <> '') as with_a_second_line,
       count(*) filter (where booking_label <> '') as with_button_words,
       count(*) as sites
  from public.presence_identity;

select public.presence_ledger_note(400, 'opening_words');
