-- rollback: alter table public.presence_erasures drop column if exists again_of; alter table public.presence_erasures drop column if exists marks;
--   delete from public.presence_change_ledger where number = 640;   -- takes 0640 out of the change ledger, so the next release stops and asks for it
-- Builder item 794 (round ten, Dec 20 2026): "Erase this person" can be done again after a restore.
-- reports/data-requests-2026-12-19.md, option A. An erase writes one line in presence_erasures (0358)
-- with its counts and who did it, never the person's details. A restore from a daily copy, or one
-- site's rows brought back (builder item 614), brings an erased person's rows back too, and with only
-- counts kept nobody could find them again. Now each line also keeps:
--   marks     keyed fingerprints of the person's addresses and phone (HMAC-SHA256 under a key the
--             server holds and the database never does, with the business's id in each, lib/person_copy.ts
--             eraseMarks), so the server
--             can recognise their rows when they come back, while the line still names nobody and a
--             copy of the database alone can't tell who went;
--   again_of  on a line written by Erase again, the erase it repeated.
-- Settings lists each erase (GET /people/erasures) with Erase again; docs/RUN-SHEET.md's restore
-- steps say to press it for each erase made since the copy. Adds two columns; changes no row.
alter table public.presence_erasures add column if not exists marks text[] not null default '{}';
alter table public.presence_erasures add column if not exists again_of uuid references public.presence_erasures(id) on delete set null;
comment on column public.presence_erasures.marks is
  'Builder item 794: keyed fingerprints of the erased person''s addresses and phone, made for this business alone (its id is in each), so Erase again finds them after a restore and no copy links one person across businesses. Never the details themselves. Server key only.';
comment on column public.presence_erasures.again_of is
  'Builder item 794: on a line written by Erase again, the erase it repeated.';

select public.presence_ledger_note(640, 'erase_marks');
