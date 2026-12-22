-- ===========================================================================
--  APPLY PACK - migration 0675  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships sales item 199 (the release refuses to go out until
--  the change ledger has 675). IDEMPOTENT ("if not exists"), safe to re-run.
--  Adds one new, empty table. No existing table or row changes.
--
--  Why: sales item 199, "Log time" on a customer: minutes, a day and a note, and
--  the month's total on their page.
--
--  Who can read it: only the server. A customer's sign-in can't read an entry.
--
--  A deleted customer's time goes when that customer is let go for good (30 days on).
--  One with a won deal still on file here keeps its time while its record stays. All of
--  it goes when the studio's account closes.
--
--  Rollback (only if ever needed; it deletes the logged time).
--  PUT THE OLD SERVER BACK FIRST: run "Rollback Functions"
--  (.github/workflows/rollback.yml) with the commit of the release before sales item 199,
--  and type rollback-production (docs/RUN-SHEET.md, "Undo a release"; deploy.yml ships main only).
--  Check the old server is live, and only then run this. With the table gone and the new server still up, closing an account
--  stops partway, and a client's report says the time couldn't be read.
--    drop table if exists public.presence_customer_time;
--  Take its number out of the ledger too, or a later release goes out thinking it is there:
--    delete from public.presence_change_ledger where number = 675;
--
--  Covers: supabase/migrations/0675_customer_time.sql
-- ===========================================================================

create table if not exists public.presence_customer_time (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  customer_client_id uuid not null references public.clients(id) on delete cascade,
  minutes integer not null check (minutes between 1 and 1440),
  day date not null,
  note text not null default '' check (char_length(note) <= 500),
  made_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists presence_customer_time_customer_idx on public.presence_customer_time (site_id, customer_client_id, day);
create index if not exists presence_customer_time_client_idx on public.presence_customer_time (customer_client_id);
alter table public.presence_customer_time enable row level security;
revoke all on table public.presence_customer_time from public, anon, authenticated;
comment on table public.presence_customer_time is
  'Sales item 199: time logged on a customer (minutes, the business''s own day, a note, who logged it). site_id is the business that logged it. Server only: a customer never reads an entry.';

-- check: the table is there, empty, locked, and closed to sign-ins
select (select relrowsecurity from pg_class where oid = 'public.presence_customer_time'::regclass) as locked,
       has_table_privilege('authenticated', 'public.presence_customer_time', 'select') as signed_in_can_read,
       (select count(*) from public.presence_customer_time) as entries;

select public.presence_ledger_note(675, 'customer_time');
