-- ===========================================================================
--  APPLY PACK - migration 0441  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 472 (the release refuses to go out until
--  the change ledger has 441). IDEMPOTENT ("if not exists", the check dropped
--  before it is added), safe to re-run. Adds one column with an empty default to
--  the locations; no site changes until its owner picks By appointment or Open 24 hours.
--
--  Why: builder item 472. A business with no set hours had to publish "Closed"
--  seven days a week. The Hours card gains one choice: Set hours, By appointment,
--  Open 24 hours.
--
--  If the deploy went first: Business details reads and saves the hours as before,
--  and the new choice stays hidden. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_locations drop constraint if exists presence_locations_hours_mode_ok;
--    alter table public.presence_locations drop column if exists hours_mode;
--    delete from public.presence_change_ledger where number = 441;   -- takes 0441 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0441_hours_mode.sql
-- ===========================================================================

alter table public.presence_locations
  add column if not exists hours_mode text not null default '';
alter table public.presence_locations drop constraint if exists presence_locations_hours_mode_ok;
alter table public.presence_locations
  add constraint presence_locations_hours_mode_ok check (hours_mode in ('', 'appointment', 'always'));

comment on column public.presence_locations.hours_mode is
  'Builder item 472: '''' weekly hours, ''appointment'' by appointment (no table, no Open now), ''always'' open 24 hours.';

-- check: the column is there, and every location keeps its weekly hours
select count(*) filter (where hours_mode <> '') as with_a_choice,
       count(*) as locations
  from public.presence_locations;

select public.presence_ledger_note(441, 'hours_mode');
