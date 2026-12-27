-- ── Every kind of file the studio takes can be saved (Dec 13 review, report 23 finding 1) ─────────
-- APPLY BEFORE THE RELEASE THAT SHIPS ROUND EIGHT'S DATA-SAFETY FIXES (the release refuses to go
-- out until production's change ledger has this number). Until it lands, nothing changes: a Word
-- file, spreadsheet, zip, video, GIF or iPhone photo sent to the studio is refused as it is today.
--
-- WHY
--   The files table, presence_media, has a rule (presence_media_mime_check, last set by 0065) that
--   allows five kinds only: none, JPEG, PNG, WebP and PDF. Items 337 and 485 taught the server the
--   other kinds a client sends the studio (lib/client_files.ts STUDIO_KINDS: Word, text, SVG,
--   Illustrator and EPS, iPhone photos, zip, video, spreadsheets, slides, Pages, RTF, GIF) and 0430
--   opened the storage bucket to them, but this rule was never widened. So every one of those
--   files went up and then its row was refused, and the person read "We couldn't register that
--   upload, please try again", every time. Production holds none of them.
--
-- WHAT CHANGES
--   The rule allows exactly the kinds lib/client_files.ts takes, and none (''). The kinds that are
--   only for the studio are still never placed on a site: the editor's picker and the publish
--   leave them out (lib/client_files.ts hiddenFromPicker), and each is served back as a download.
--   No row changes; every row today is one of the five. tests/presence/db_rules_dec13_test.mjs
--   fails when the code takes a kind this rule doesn't.

alter table public.presence_media drop constraint if exists presence_media_mime_check;
alter table public.presence_media add constraint presence_media_mime_check
  check (mime in ('', 'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'text/plain', 'image/svg+xml', 'application/postscript', 'application/illustrator', 'image/heic', 'image/heif', 'application/zip', 'video/mp4', 'video/quicktime', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'application/vnd.apple.numbers', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint', 'application/vnd.apple.keynote', 'application/vnd.apple.pages', 'application/rtf', 'image/gif'));

comment on constraint presence_media_mime_check on public.presence_media is
  'Round eight (Dec 13 2026): every kind lib/client_files.ts STUDIO_KINDS takes, and none. Studio-only kinds are kept and downloaded, never placed on a site. Rollback restores 0065''s five once no row holds another kind.';

select public.presence_ledger_note(545, 'media_file_kinds');
-- rollback (only once no row holds another kind: select count(*) from public.presence_media where mime not in ('', 'image/jpeg', 'image/png', 'image/webp', 'application/pdf');):
--   alter table public.presence_media drop constraint if exists presence_media_mime_check;
--   alter table public.presence_media add constraint presence_media_mime_check check (mime in ('', 'image/jpeg', 'image/png', 'image/webp', 'application/pdf'));
--   delete from public.presence_change_ledger where number = 545;   -- takes 0545 out of the change ledger, so the next release stops and asks for it
