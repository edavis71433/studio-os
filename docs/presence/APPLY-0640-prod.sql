-- ===========================================================================
--  APPLY PACK - migration 0640  (owner-apply, prod)
-- ===========================================================================
--  Covers: supabase/migrations/0640_erase_marks.sql
--
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), just BEFORE the deploy.yml
--  run that ships builder item 794 (the release refuses to go out until the change ledger has 640).
--  Safe to re-run: both columns are added only when missing.
--
--  What it does: each line in presence_erasures (one per "Erase this person") also keeps keyed
--  fingerprints of the erased person's addresses and phone (marks), and a line written by Erase
--  again names the erase it repeated (again_of). Adds two columns; changes and removes no row.
--
--  Why: a restore from a daily copy, or one site's rows brought back (builder item 614), brings an
--  erased person's rows back, and with only counts kept nobody could erase them again. Settings'
--  list of erases now has Erase again, and the restore steps in docs/RUN-SHEET.md say to press it.
--
--  If the deploy went first: nothing breaks. Erasing still works and writes its line without the
--  fingerprints, and the list of erases still shows each one; Erase again says it can't find who
--  went for an erase made before this ran.
--
--  To look first (read only): how many erases there are so far, per business.
--    select site_id, count(*) from public.presence_erasures group by site_id;

alter table public.presence_erasures add column if not exists marks text[] not null default '{}';
alter table public.presence_erasures add column if not exists again_of uuid references public.presence_erasures(id) on delete set null;
comment on column public.presence_erasures.marks is
  'Builder item 794: keyed fingerprints of the erased person''s addresses and phone, made for this business alone (its id is in each), so Erase again finds them after a restore and no copy links one person across businesses. Never the details themselves. Server key only.';
comment on column public.presence_erasures.again_of is
  'Builder item 794: on a line written by Erase again, the erase it repeated.';

select public.presence_ledger_note(640, 'erase_marks');
