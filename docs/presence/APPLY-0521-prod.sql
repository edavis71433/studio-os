-- ===========================================================================
--  APPLY PACK - migration 0521  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships sales item 203 (the release refuses to go out until the change ledger has
--  521). IDEMPOTENT, safe to re-run. Adds one empty table and one empty column on
--  presence_person_events; no row changes.
--
--  Why: sales item 203. An email from a record can carry files (as links) and says when it was
--  first opened, with the open counter updates already have.
--
--  Who can read it: the server alone. Row level security is on with no policy.
--
--  Rollback (only if ever needed):
--    drop table if exists public.presence_sent_emails;
--    alter table public.presence_person_events drop column if exists sent_id;
--    delete from public.presence_change_ledger where number = 521;   -- takes 0521 out of the change ledger, so the next release stops and asks for it
--    -- A later change built on this: after its own pack, run 0577's again too. Its number stays in the ledger.
--
--  Covers: supabase/migrations/0521_sent_emails.sql
-- ===========================================================================

create table if not exists public.presence_sent_emails (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  deal_id uuid,
  contact_id uuid,
  client_id uuid,
  to_email text not null,
  subject text not null default '',
  files jsonb not null default '[]'::jsonb,
  sent_at timestamptz,
  opened_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists presence_sent_emails_site_idx on public.presence_sent_emails (site_id, created_at desc);
alter table public.presence_sent_emails enable row level security;
revoke all on table public.presence_sent_emails from anon, authenticated;
comment on table public.presence_sent_emails is
  'Sales item 203: an email sent from a record or a deal, the files it links to and when it was first opened (the update open counter). Server only.';

alter table public.presence_person_events add column if not exists sent_id uuid;
comment on column public.presence_person_events.sent_id is
  'Sales item 203: the presence_sent_emails row of an email sent from this person''s record (its files and opened mark).';

notify pgrst, 'reload schema';

-- check: the table is there, empty and closed to everyone but the server; the column is there
select (select count(*) from public.presence_sent_emails) as rows_now,
       (select relrowsecurity from pg_class where oid = 'public.presence_sent_emails'::regclass) as row_security_on,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'presence_sent_emails') as policies,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_person_events' and column_name = 'sent_id') as sent_id_column;

select public.presence_ledger_note(521, 'sent_emails');
