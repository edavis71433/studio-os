-- ===========================================================================
--  APPLY PACK - migration 0545  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round eight's data-safety fixes (the release refuses to go out until the
--  change ledger has 546; run this, then APPLY-0546). IDEMPOTENT (the rule is dropped and made
--  again), safe to re-run. Changes one rule on the files table; no row changes.
--
--  Why: the Dec 13 review, report 23 finding 1. The files table allowed five kinds of file
--  (none, JPEG, PNG, WebP, PDF), so a Word file, spreadsheet, zip, video, GIF or iPhone photo a
--  client sent the studio was uploaded and then refused, every time: "We couldn't register that
--  upload". The server and the storage bucket already take them (items 337 and 485, 0430).
--
--  What it allows: exactly the kinds the server's door takes (lib/client_files.ts), and none.
--  Studio-only kinds are kept and downloaded, never placed on a site.
--
--  If the deploy went first: those files are refused as they are today. The release gate stops
--  that order.
--
--  Rollback (only once no row holds another kind; the first select below says how many do):
--    alter table public.presence_media drop constraint if exists presence_media_mime_check;
--    alter table public.presence_media add constraint presence_media_mime_check
--      check (mime in ('', 'image/jpeg', 'image/png', 'image/webp', 'application/pdf'));
--    delete from public.presence_change_ledger where number = 545;   -- takes 0545 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0545_media_file_kinds.sql
-- ===========================================================================

alter table public.presence_media drop constraint if exists presence_media_mime_check;
alter table public.presence_media add constraint presence_media_mime_check
  check (mime in ('', 'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'text/plain', 'image/svg+xml', 'application/postscript', 'application/illustrator', 'image/heic', 'image/heif', 'application/zip', 'video/mp4', 'video/quicktime', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'application/vnd.apple.numbers', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint', 'application/vnd.apple.keynote', 'application/vnd.apple.pages', 'application/rtf', 'image/gif'));

comment on constraint presence_media_mime_check on public.presence_media is
  'Round eight (Dec 13 2026): every kind lib/client_files.ts STUDIO_KINDS takes, and none. Studio-only kinds are kept and downloaded, never placed on a site. Rollback restores 0065''s five once no row holds another kind.';

-- check: the rule as it now reads (26 kinds, the first one empty), and the rows, all still allowed
select pg_get_constraintdef(oid) as rule_now from pg_constraint where conname = 'presence_media_mime_check';
select count(*) as files_now, count(*) filter (where mime not in ('', 'image/jpeg', 'image/png', 'image/webp', 'application/pdf')) as files_of_the_new_kinds from public.presence_media;

select public.presence_ledger_note(545, 'media_file_kinds');
