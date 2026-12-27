-- ===========================================================================
--  APPLY PACK - migration 0430  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships builder item 485 (the release refuses to go out until the change ledger has
--  430). IDEMPOTENT (each kind is added only once), safe to re-run. Lets the private media
--  bucket hold ten more kinds of file; no row changes, no table changes.
--
--  Why: builder list item 485. A client can send their studio a spreadsheet (Excel, Numbers or
--  CSV), slides (PowerPoint or Keynote), a Pages or RTF document, or a GIF from their portal.
--
--  Who can read them: as every file a client sends, the studio and that client, only through the
--  server, as downloads. The bucket stays private and keeps its 100 MB limit.
--
--  If the deploy went first: these kinds would be offered, then refused by the bucket on the way
--  up ("The upload didn't finish"). The release gate stops that order.
--
--  Rollback (only if ever needed):
--    update storage.buckets set allowed_mime_types = array(select m from unnest(allowed_mime_types) as m where m <> all (array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'application/vnd.apple.numbers', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint', 'application/vnd.apple.keynote', 'application/vnd.apple.pages', 'application/rtf', 'image/gif'])) where id = 'presence-media';
--    delete from public.presence_change_ledger where number = 430;   -- takes 0430 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0430_client_file_kinds.sql
-- ===========================================================================

update storage.buckets
  set allowed_mime_types = (select array_agg(distinct m) from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'application/vnd.apple.numbers', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint', 'application/vnd.apple.keynote', 'application/vnd.apple.pages', 'application/rtf', 'image/gif']) as m)
  where id = 'presence-media';

-- check: the bucket takes the ten kinds, is still private, and still 100 MB
select (select allowed_mime_types @> array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'application/vnd.apple.numbers', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint', 'application/vnd.apple.keynote', 'application/vnd.apple.pages', 'application/rtf', 'image/gif'] from storage.buckets where id = 'presence-media') as kinds_allowed,
       (select public from storage.buckets where id = 'presence-media') as is_public,
       (select file_size_limit from storage.buckets where id = 'presence-media') as size_limit;

select public.presence_ledger_note(430, 'client_file_kinds');
