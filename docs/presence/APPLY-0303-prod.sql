-- ===========================================================================
--  APPLY PACK - migration 0303  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), AFTER APPLY-0292
--  and BEFORE the deploy.yml run that ships sales items 230 and 232 (the release refuses
--  to go out until production's ledger has 303).
--  IDEMPOTENT ("if not exists", "drop constraint if exists"), additive, safe to re-run.
--
--  Why: an update to "All contacts" went to everyone with an email, however they came in.
--  A contact now says whether it came in by an import or from Prospects, and those stay out
--  of "All contacts" until they reply, book or buy. The one check here is new, on a new
--  column. Production on Nov 29 2026: 9 contacts, none imported or from Prospects, so the
--  two updates change 0 rows.
--
--  Covers: supabase/migrations/0303_contacts_came_in.sql
-- ===========================================================================

alter table public.presence_contacts add column if not exists came_in text not null default '';
alter table public.presence_contacts drop constraint if exists presence_contacts_came_in_check;
alter table public.presence_contacts add constraint presence_contacts_came_in_check check (came_in in ('', 'import', 'prospect'));

update public.presence_contacts c set came_in = 'import'
  from public.presence_contact_import_rows r
 where r.contact_id = c.id and r.site_id = c.site_id and r.action = 'added' and c.came_in = '';
update public.presence_contacts set came_in = 'prospect'
 where came_in = '' and notes like 'Found on Prospects%';

comment on column public.presence_contacts.came_in is
  'Sales item 230: how they came in when it was not by hand: import or prospect. "All contacts" leaves those out until they reply, book or buy.';

-- Verify right away (expect: the column, the check, and how many are marked; the ledger line follows):
select column_name, column_default, is_nullable from information_schema.columns
 where table_schema = 'public' and table_name = 'presence_contacts' and column_name = 'came_in';
select conname from pg_constraint where conname = 'presence_contacts_came_in_check';
select came_in, count(*) from public.presence_contacts group by came_in order by came_in;

select public.presence_ledger_note(303, 'contacts_came_in');
