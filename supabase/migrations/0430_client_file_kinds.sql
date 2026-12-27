-- ── Spreadsheets, slides, Pages, RTF and GIF at the client portal's "Send your studio a file" (builder item 485) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 485 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, the private media bucket refuses
-- these kinds when the file goes up, and the portal says the upload didn't finish.
--
-- WHY (Nov 29 2026 review, file 05 finding 8; Nov 30 test, file 13 finding 5)
--   A restaurant's menu prices are usually a spreadsheet, a Mac user's words are often Pages or
--   RTF (TextEdit's own kind), and a pitch comes as slides. The portal's door refused all of them.
--
-- WHAT CHANGES
--   storage bucket presence-media: may also hold Excel (xlsx, xls), CSV, Numbers, PowerPoint (pptx,
--   ppt), Keynote, Pages, RTF and GIF files. They are studio-only (lib/client_files.ts): kept and
--   downloaded as attachments under their own name, never placed on a site, and the server reads
--   each one's bytes after it arrives (lib/upload_check.ts). The bucket stays private, its 100 MB
--   limit is unchanged, and no row changes.

update storage.buckets
  set allowed_mime_types = (select array_agg(distinct m) from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'application/vnd.apple.numbers', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint', 'application/vnd.apple.keynote', 'application/vnd.apple.pages', 'application/rtf', 'image/gif']) as m)
  where id = 'presence-media';

select public.presence_ledger_note(430, 'client_file_kinds');
-- rollback: update storage.buckets set allowed_mime_types = array(select m from unnest(allowed_mime_types) as m where m <> all (array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'application/vnd.apple.numbers', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint', 'application/vnd.apple.keynote', 'application/vnd.apple.pages', 'application/rtf', 'image/gif'])) where id = 'presence-media';
--   delete from public.presence_change_ledger where number = 430;   -- takes 0430 out of the change ledger, so the next release stops and asks for it
