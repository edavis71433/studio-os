-- ===========================================================================
--  APPLY PACK - migration 0520  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships sales item 202 (the release refuses to go out until the change ledger has
--  520). IDEMPOTENT (each table and index is made only once), safe to re-run. Adds two empty
--  tables; no row changes, no other table changes.
--
--  Why: sales item 202. Email to a studio's Inbox from an address that isn't on anyone's record,
--  or whose sender check failed, is kept 30 days in a "Didn't land" list instead of dropped,
--  and "This is [name], let it in" adds the address to that person.
--
--  Who can read it: the server alone. Row level security is on with no policy.
--
--  If the deploy went first: such an email would be dropped as before, and the nightly clean-up
--  would say it couldn't clear the table. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    drop table if exists public.presence_inbound_held;
--    drop table if exists public.presence_person_emails;
--    delete from public.presence_change_ledger where number = 520;   -- takes 0520 out of the change ledger, so the next release stops and asks for it
--    -- Later changes built on this: after its own pack, run 0577's and 0605's again too, in that order. Their numbers stay in the ledger.
--
--  Covers: supabase/migrations/0520_inbound_held.sql
-- ===========================================================================

create table if not exists public.presence_inbound_held (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  from_email text not null,
  from_name text not null default '',
  subject text not null default '',
  body text not null default '',
  reason text not null check (reason in ('unknown_sender', 'sender_auth')),
  verdict text not null default '',
  external_id text not null default '',
  refs text[] not null default '{}',
  status text not null default 'held' check (status in ('held', 'let_in')),
  let_in_at timestamptz,
  let_in_by text,
  landed jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists presence_inbound_held_once on public.presence_inbound_held (site_id, external_id) where external_id <> '';
create index if not exists presence_inbound_held_site_idx on public.presence_inbound_held (site_id, created_at desc);
alter table public.presence_inbound_held enable row level security;
revoke all on table public.presence_inbound_held from anon, authenticated;
comment on table public.presence_inbound_held is
  'Sales item 202: email to a site''s Inbox that did not land (unknown sender, or a failed sender check), kept 30 days for the Inbox''s Didn''t land list. Server only.';

create table if not exists public.presence_person_emails (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  email text not null check (email = lower(email)),
  contact_id uuid,
  client_id uuid,
  added_by text not null default '',
  created_at timestamptz not null default now(),
  check (num_nonnulls(contact_id, client_id) = 1)
);
create unique index if not exists presence_person_emails_once on public.presence_person_emails (site_id, email);
alter table public.presence_person_emails enable row level security;
revoke all on table public.presence_person_emails from anon, authenticated;
comment on table public.presence_person_emails is
  'Sales item 202: another address for one contact or customer on a site, so email from it lands in the Inbox. Server only.';

notify pgrst, 'reload schema';

-- check: both tables are there, empty, and closed to everyone but the server
select (select count(*) from public.presence_inbound_held) as held_rows,
       (select count(*) from public.presence_person_emails) as address_rows,
       (select relrowsecurity from pg_class where oid = 'public.presence_inbound_held'::regclass) as held_row_security,
       (select relrowsecurity from pg_class where oid = 'public.presence_person_emails'::regclass) as address_row_security,
       (select count(*) from pg_policies where schemaname = 'public' and tablename in ('presence_inbound_held', 'presence_person_emails')) as policies,
       has_table_privilege('anon', 'public.presence_inbound_held', 'select') as anon_can_read,
       has_table_privilege('authenticated', 'public.presence_person_emails', 'select') as signed_in_can_read;

select public.presence_ledger_note(520, 'inbound_held');
