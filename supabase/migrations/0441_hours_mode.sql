-- rollback:
--   alter table public.presence_locations drop constraint if exists presence_locations_hours_mode_ok;
--   alter table public.presence_locations drop column if exists hours_mode;
--   delete from public.presence_change_ledger where number = 441;   -- takes 0441 out of the change ledger, so the next release stops and asks for it
--
-- ── Set hours, By appointment or Open 24 hours (builder item 472) ──
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS ITEM 472 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, Business details reads and saves
-- the hours as before, and the new choice stays hidden.
--
-- WHY (Nov 29 2026 review, file 02 finding 4)
--   A mobile plumber, a photographer or a consultant who works by appointment had to invent
--   hours or mark every day closed, and then the site said "Closed" seven times and "Closed now".
--
-- WHAT CHANGES
--   presence_locations.hours_mode: '' (the weekly hours, as today), 'appointment' (no table, no
--     Open now: "By appointment, call to book") or 'always' (open 24 hours, every day).
alter table public.presence_locations
  add column if not exists hours_mode text not null default '';
alter table public.presence_locations drop constraint if exists presence_locations_hours_mode_ok;
alter table public.presence_locations
  add constraint presence_locations_hours_mode_ok check (hours_mode in ('', 'appointment', 'always'));

comment on column public.presence_locations.hours_mode is
  'Builder item 472: '''' weekly hours, ''appointment'' by appointment (no table, no Open now), ''always'' open 24 hours.';

select public.presence_ledger_note(441, 'hours_mode');
