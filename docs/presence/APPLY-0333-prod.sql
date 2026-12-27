-- ===========================================================================
--  APPLY PACK - migration 0333  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 531 (the release refuses to go out until
--  the change ledger has 333). IDEMPOTENT (column "if not exists", the length rule
--  dropped and added again), safe to re-run. Adds one empty column to the site
--  settings; no existing row changes.
--
--  Why: builder list item 531. The law on commercial email asks each one for a
--  valid postal address: a street address or a P.O. box. This is where a studio
--  keeps its mailing address (Settings, Studio profile, Mailing address for emails)
--  for the foot of its updates, and of its clients' when they have none. Send an
--  update refuses to go without one.
--
--  Who can read it: the same as every site setting, only through the server.
--
--  If the deploy went first it would still be safe: Settings wouldn't show the
--  field, and updates would use the Business details address only. The release
--  gate stops that order anyway.
--
--  Rollback (only if ever needed):
--    alter table public.presence_settings drop constraint if exists presence_settings_mailing_address_len;
--    alter table public.presence_settings drop column if exists mailing_address;
--    delete from public.presence_change_ledger where number = 333;   -- takes 0333 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0333_mailing_address.sql
-- ===========================================================================

alter table public.presence_settings add column if not exists mailing_address text;

alter table public.presence_settings drop constraint if exists presence_settings_mailing_address_len;
alter table public.presence_settings add constraint presence_settings_mailing_address_len
  check (mailing_address is null or char_length(mailing_address) <= 200);

comment on column public.presence_settings.mailing_address is
  'Builder item 531: the mailing address (street or P.O. box) at the foot of this site''s updates and other marketing email; a studio''s also serves its clients that have none. lib/mailing_address.ts.';

-- check: the column is there and empty everywhere
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_settings' and column_name = 'mailing_address') as column_added,
       (select count(*) from public.presence_settings where mailing_address is not null) as filled_in;

select public.presence_ledger_note(333, 'mailing_address');
