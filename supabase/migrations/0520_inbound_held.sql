-- ── Email that didn't land, kept 30 days, and a person's other addresses (sales item 202) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS SALES ITEM 202 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, such an email is dropped as before.
--
-- WHY (Salesforce review, item 202)
--   An email to a studio's Inbox from an address that isn't on anyone's record (a client writing
--   from a personal address), or whose sender check failed, was dropped where nobody could see it.
--   The client thought they had replied.
--
-- WHAT CHANGES
--   presence_inbound_held: one row per such email, kept 30 days (ops/retention.ts): who sent it,
--   the subject, what it said, why it didn't land, and, once someone lets it in, where it went.
--   presence_person_emails: another address for a person or a customer on one site. The Inbox's
--   "This is [name], let it in" adds the address here, so their next email lands by itself.
--   Both are read and written by the server alone: row level security on, no policy.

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

select public.presence_ledger_note(520, 'inbound_held');
-- rollback: drop table if exists public.presence_inbound_held; drop table if exists public.presence_person_emails; (such email is then dropped as before)
--   delete from public.presence_change_ledger where number = 520;   -- takes 0520 out of the change ledger, so the next release stops and asks for it
--   -- Later changes built on this: after its own pack, run 0577's and 0605's again too, in that order. Their numbers stay in the ledger.
