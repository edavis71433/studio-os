-- ===========================================================================
--  APPLY PACK - migration 0611  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round ten's people work (builder 784a, Switch studio). Run APPLY-0610 first.
--  IDEMPOTENT: the column and the index are added only once, so it is safe to re-run.
--
--  Why: a person can work in two studios (their own, and a team they joined). They pick the
--  one they work in, each tab keeps its own, and with nothing picked a sign-in opens their own
--  studio, then the one they used last, then the oldest. "Last used" needs a date per
--  membership.
--
--  What it changes: one new column on presence_agency_members (last_seen_at, empty for every
--  row until each is next used) and one index. No row changes.
--
--  If the deploy went first: nothing breaks. The code reads the column only when it is there;
--  until then the default is their own studio, then the oldest, as before.
--
--  Rollback (only if ever needed):
--    drop index if exists public.presence_agency_members_user_active;
--    alter table public.presence_agency_members drop column if exists last_seen_at;
--    delete from public.presence_change_ledger where number = 611;   -- takes 0611 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0611_studio_last_used.sql
-- ===========================================================================

alter table public.presence_agency_members add column if not exists last_seen_at timestamptz;
comment on column public.presence_agency_members.last_seen_at is
  'Builder 784a (Dec 2026): when this membership was last used, at most hourly. With nothing picked, a sign-in opens their own studio, then the last used, then the oldest.';
create index if not exists presence_agency_members_user_active on public.presence_agency_members (user_id) where status = 'active';

notify pgrst, 'reload schema';

-- ── check (read only): the column is there, and how many people work in more than one studio ──
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_agency_members' and column_name = 'last_seen_at') as has_last_seen_at,
       (select count(*) from (select user_id from public.presence_agency_members where status = 'active' and user_id is not null group by user_id having count(*) > 1) t) as people_in_two_or_more_studios;

select public.presence_ledger_note(611, 'studio_last_used');
