-- 0425 — The upload check reads oldest first and looks at an unused upload link less often, and the
-- Files Trash clean-up reads its queue by a stamp (builder items 496 and 491).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 425 in the ledger. Until it lands,
-- the upload check and the Trash clean-up each skip their turn (their reads name the new columns), and
-- nothing else changes.
--
-- WHY
--   Item 496 (the Nov 29 review, file 07 finding 14): every 15 minutes the upload check read the newest
--   40 unchecked files of the last 48 hours. A file not uploaded yet stays unchecked and was read again
--   every time, so forty upload links asked for and never used could hide an older file until its two
--   days were up. And the 12 files uploaded before the check shipped were never looked at.
--   Item 491 (file 06 finding 9): the Trash clean-up read the 100 oldest files past their 30 days and
--   kept any a live site still shows. Kept files stay first in line, so once 100 of them sit there,
--   nothing behind them is ever deleted, on any site.
--
-- WHAT CHANGES
--   presence_media (one row per photo or file):
--     check_tries      how many times the upload check found the file not there yet (or storage didn't
--                      answer); 0 for every file now.
--     check_after      when the upload check may look at the file again: 15 minutes after the first
--                      miss, then an hour, 4 hours, then twice a day. Empty for every file now.
--     trash_looked_at  when the Trash clean-up last looked at the file and kept it (the live site still
--                      shows it, or the site's uses couldn't be read). Its queue reads the files never
--                      looked at first, then the ones looked at longest ago. Empty for every file now.
--   presence_plan_notices kind 'upload_warning': a file's name says password, login or credentials, or
--   a file uploaded before the check shipped didn't pass it (it is reported and left in Files, never
--   deleted). Added to the kinds already allowed, whichever they are; none is taken away.
--   Adding columns with a constant default rewrites nothing: each is a catalog change, a moment's lock.
--   No grant changes: signed-in people still only read their own sites' rows, and only the server
--   writes them.

alter table public.presence_media
  add column if not exists check_tries smallint not null default 0,
  add column if not exists check_after timestamptz,
  add column if not exists trash_looked_at timestamptz;
comment on column public.presence_media.check_tries is
  'Builder item 496: how many times the upload check found this file not there yet, or storage did not answer.';
comment on column public.presence_media.check_after is
  'Builder item 496: when the upload check may look at this file again (15 min, 1 h, 4 h, then every 12 h).';
comment on column public.presence_media.trash_looked_at is
  'Builder item 491: when the Files Trash clean-up last looked at this file and kept it; its queue reads by this stamp.';

do $$
declare
  want text[] := array['upload_warning'];
  have text[];
begin
  select coalesce(array_agg(distinct m[1]), '{}') into have
    from pg_constraint c
    cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
   where c.conrelid = 'public.presence_plan_notices'::regclass and c.conname = 'presence_plan_notices_kind_check';
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.presence_plan_notices drop constraint if exists presence_plan_notices_kind_check;
  execute format('alter table public.presence_plan_notices add constraint presence_plan_notices_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k));
end $$;

-- rollback: alter table public.presence_media drop column if exists check_tries, drop column if exists check_after,
--   drop column if exists trash_looked_at;
--   (the notice kind 'upload_warning' may stay on the list: it holds nothing on its own)
--   delete from public.presence_change_ledger where number = 425;   -- takes 0425 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(425, 'upload_check_trash_queue');
