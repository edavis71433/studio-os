-- ===========================================================================
--  APPLY PACK - migration 0522  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships sales item 214 (the release refuses to go out until the change ledger has
--  522). IDEMPOTENT, safe to re-run. Adds one empty column; no row changes.
--
--  Why: sales item 214. Each seat on a studio's team can carry the name its person goes by,
--  instead of the start of their email address.
--
--  Rollback (only if ever needed):
--    alter table public.presence_agency_members drop column if exists display_name;
--    delete from public.presence_change_ledger where number = 522;   -- takes 0522 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0522_seat_names.sql
-- ===========================================================================

alter table public.presence_agency_members add column if not exists display_name text;
comment on column public.presence_agency_members.display_name is
  'Sales item 214: the name this seat goes by on Pipeline, To-dos and the Inbox (set in Settings, Team). Empty: the address.';

notify pgrst, 'reload schema';

-- check: the column is there, and nobody has a name yet
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_agency_members' and column_name = 'display_name') as name_column,
       (select count(*) from public.presence_agency_members where display_name is not null) as named_seats;

select public.presence_ledger_note(522, 'seat_names');
