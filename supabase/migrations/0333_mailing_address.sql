-- rollback: alter table public.presence_settings drop constraint if exists presence_settings_mailing_address_len;
--           alter table public.presence_settings drop column if exists mailing_address;
--           delete from public.presence_change_ledger where number = 333;   -- takes 0333 out of the change ledger, so the next release stops and asks for it
--
-- ── A mailing address for the foot of marketing email (builder list item 531) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 531 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, Settings doesn't show the
-- field and the address is read from Business details only.
--
-- WHY (Nov 29 2026 whole-product check, 18-holistic-platform.md gap 7)
--   The US law on commercial email asks each one for a valid physical postal address: a
--   street address or a registered box. A business that travels to its customers keeps no
--   street address in Business details, so its updates ended "Sent through Davis Digital
--   Studio LLC · Burbank, California", a town. Nothing stopped Send an update without one.
--
-- WHAT CHANGES
--   presence_settings.mailing_address: a site's mailing address on one line, a street address
--   or a P.O. box, at most 200 characters. The studio fills its own in Settings, Studio profile;
--   an update from a business uses the business's own, else its full Business details address,
--   else its studio's. Empty or missing means none. Read and written only through the server,
--   as every other setting (row security as before).

alter table public.presence_settings add column if not exists mailing_address text;

alter table public.presence_settings drop constraint if exists presence_settings_mailing_address_len;
alter table public.presence_settings add constraint presence_settings_mailing_address_len
  check (mailing_address is null or char_length(mailing_address) <= 200);

comment on column public.presence_settings.mailing_address is
  'Builder item 531: the mailing address (street or P.O. box) at the foot of this site''s updates and other marketing email; a studio''s also serves its clients that have none. lib/mailing_address.ts.';

select public.presence_ledger_note(333, 'mailing_address');
