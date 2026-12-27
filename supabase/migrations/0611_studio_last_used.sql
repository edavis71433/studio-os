-- Builder 784a (Dec 19 2026): one sign-in, several studios. A person on two studios' teams picks the one
-- they work in (Switch studio); each tab keeps its own, and the server checks every request's pick against
-- their active memberships (presence/index.ts, x-dds-studio). With nothing picked, a sign-in opens their own
-- studio, then the one they used last, then the oldest. reports/people-access-plan-2026-12-13.md, 3.1.
--   1. presence_agency_members.last_seen_at: when a membership was last used, stamped at most hourly
--      (agency/auth.ts; lib/db.ts NOT_WHO_COLUMNS, so the stamp forgets no remembered sign-in)
--   2. an index for the lookup by sign-in that every request makes
-- rollback: drop index if exists public.presence_agency_members_user_active;
--   alter table public.presence_agency_members drop column if exists last_seen_at;
--   delete from public.presence_change_ledger where number = 611;   -- takes 0611 out of the change ledger, so the next release stops and asks for it

alter table public.presence_agency_members add column if not exists last_seen_at timestamptz;
comment on column public.presence_agency_members.last_seen_at is
  'Builder 784a (Dec 2026): when this membership was last used, at most hourly. With nothing picked, a sign-in opens their own studio, then the last used, then the oldest.';
create index if not exists presence_agency_members_user_active on public.presence_agency_members (user_id) where status = 'active';

notify pgrst, 'reload schema';

select public.presence_ledger_note(611, 'studio_last_used');
