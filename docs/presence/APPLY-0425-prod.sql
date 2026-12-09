-- ===========================================================================
--  APPLY PACK - migration 0425  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder items 496 and 491 (the release refuses to go out until production's ledger
--  has 425). SAFE TO RE-RUN: each column is added only if it isn't there, and the notice kind is
--  added to whatever list is there, keeping every kind already on it. It touches no other pack's
--  tables or columns, so it can run before or after the other packs of the Dec 6 wave. If a lower
--  number is merged after this one, the release gate (which reads the newest number) can't see it,
--  so run that pack by hand before its release.
--
--  Why: the upload check read the newest 40 unchecked files of the last two days, so forty upload
--  links asked for and never used could hide an older file, and the 12 files uploaded before the
--  check shipped were never looked at. It now reads oldest first and looks at an unused link less
--  often, which needs two columns. The Files Trash clean-up kept the files a live site still shows
--  first in line, so 100 of them could stop it for good. It now stamps each file it keeps and reads
--  by the stamp, which needs one column. And a new notice kind warns about a file whose name says
--  password, login or credentials, or an older file that didn't pass the check.
--  Lock: adding columns with a constant default rewrites nothing (a catalog change, held a moment);
--  the notice kinds' check is dropped and added again on presence_plan_notices, which reads every
--  row once to check it (a few hundred rows today). No grants change.
--
--  Covers: supabase/migrations/0425_upload_check_trash_queue.sql
-- ===========================================================================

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

-- The check: three columns, the new kind with the ones already allowed, and nothing open to signed-in people.
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_media' and column_name in ('check_tries', 'check_after', 'trash_looked_at')) as new_columns,
       (select pg_get_constraintdef(oid) like '%upload_warning%' and pg_get_constraintdef(oid) like '%upload_refused%' and pg_get_constraintdef(oid) like '%care_month%' from pg_constraint where conname = 'presence_plan_notices_kind_check') as kinds_ok,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'presence_media' and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT') as open_writes,
       (select count(*) from public.presence_media where checked_at is null and deleted_at is null) as unchecked_files;

select public.presence_ledger_note(425, 'upload_check_trash_queue');
