-- rollback (only if ever needed, and only while no deposit has been taken):
--   drop table if exists public.presence_stripe_accounts;
--   update public.presence_appointments set status = 'canceled' where status = 'held';
--   alter table public.presence_appointments drop column if exists deposit_cents, drop column if exists deposit_refund_hours,
--     drop column if exists deposit_state, drop column if exists deposit_account, drop column if exists deposit_session,
--     drop column if exists deposit_url, drop column if exists deposit_payment, drop column if exists hold_until,
--     drop column if exists deposit_paid_at, drop column if exists deposit_refunded_at;
--   alter table public.presence_appointment_types drop column if exists deposit_cents, drop column if exists deposit_refund_hours;
--   then 0100's status rule and 0099's three indexes, as they were.
--   delete from public.presence_change_ledger where number = 383;   -- takes 0383 out of the change ledger, so the next release stops and asks for it
--
-- ── Deposits at booking, into the business's own Stripe (builder list item 312, part two) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS BUILDER ITEM 312's DEPOSITS (the release refuses to go out
-- until production's change ledger has this number). Nothing changes for anyone until Eric
-- switches Stripe Connect on (section 1b of the builder list) and a business connects its Stripe.
--
-- WHY (Squarespace and Wix review, item 312; Eric, Nov 30: yes)
--   A client's site couldn't take money when someone booked. One service can now ask for a deposit,
--   paid when the customer books, straight into the business's own Stripe account. The studio never
--   holds the money. The time is held while they pay, for as long as Stripe's payment page stays open.
--
-- WHAT CHANGES
--   presence_appointment_types: deposit_cents ($1 to $10,000, empty for none) and
--     deposit_refund_hours (refunded when the customer cancels at least this many hours before;
--     0 any time before; empty never).
--   presence_appointments: the deposit each booking asked for and the rule it was booked with, where
--     it stands (deposit_state), the business's account, Stripe's payment page and payment, when the
--     hold ends, when it was paid and refunded. A new status 'held'.
--   The no-double-book index now counts held times as taken (made new before the old one is
--     dropped), and the two other booking indexes the same way.
--   presence_stripe_accounts: one row per business: its own Stripe account and whether Stripe lets it
--     take payments yet. Only the server's own key reads or writes it: row security on, no rules, no
--     grants to the public roles.
--   No existing row changes.

-- 1. A service's deposit and its refund rule. Empty for none.
alter table public.presence_appointment_types
  add column if not exists deposit_cents integer,
  add column if not exists deposit_refund_hours integer;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.presence_appointment_types'::regclass and conname = 'presence_appointment_types_deposit_check') then
    alter table public.presence_appointment_types
      add constraint presence_appointment_types_deposit_check
      check ((deposit_cents is null or deposit_cents between 100 and 1000000)
         and (deposit_refund_hours is null or deposit_refund_hours between 0 and 720));
  end if;
end $$;

-- 2. A booking's deposit: what it asked, where it stands, where it went.
alter table public.presence_appointments
  add column if not exists deposit_cents integer,
  add column if not exists deposit_refund_hours integer,
  add column if not exists deposit_state text not null default '',
  add column if not exists deposit_account text not null default '',
  add column if not exists deposit_session text not null default '',
  add column if not exists deposit_url text not null default '',
  add column if not exists deposit_payment text not null default '',
  add column if not exists hold_until timestamptz,
  add column if not exists deposit_paid_at timestamptz,
  add column if not exists deposit_refunded_at timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.presence_appointments'::regclass and conname = 'presence_appointments_deposit_state_check') then
    alter table public.presence_appointments
      add constraint presence_appointments_deposit_state_check
      check (deposit_state in ('', 'due', 'paid', 'refunded', 'kept', 'released', 'refund_failed'));
  end if;
end $$;

-- 3. 'held': a time taken while its deposit is paid. Every status 0100 allowed stays.
alter table public.presence_appointments drop constraint if exists presence_appointments_status_check;
alter table public.presence_appointments
  add constraint presence_appointments_status_check
  check (status in ('pending', 'confirmed', 'canceled', 'completed', 'no_show', 'held'));

-- 4. The no-double-book rule counts a held time too. The new index is made before the old one
--    goes, so there is no moment without one.
create unique index if not exists presence_appointments_slot_taken_uq
  on public.presence_appointments (site_id, slot_start_local)
  where status in ('pending', 'confirmed', 'held');
drop index if exists public.presence_appointments_slot_uq;
create index if not exists presence_appointments_site_taken_idx
  on public.presence_appointments (site_id, slot_start)
  where status in ('pending', 'confirmed', 'held');
drop index if exists public.presence_appointments_site_upcoming_idx;
create index if not exists presence_appointments_site_local_taken_idx
  on public.presence_appointments (site_id, slot_start_local)
  where status in ('pending', 'confirmed', 'held');
drop index if exists public.presence_appointments_site_local_idx;
-- the sweep's question: which held times have run out
create index if not exists presence_appointments_held_idx
  on public.presence_appointments (hold_until)
  where status = 'held';

-- 5. Which Stripe account is each business's own. Server key only.
create table if not exists public.presence_stripe_accounts (
  site_id uuid primary key references public.presence_sites(id) on delete cascade,
  account_id text not null check (account_id ~ '^acct_[A-Za-z0-9]{6,64}$'),
  livemode boolean,
  charges_enabled boolean not null default false,
  details_submitted boolean not null default false,
  payouts_enabled boolean not null default false,
  business_name text not null default '' check (char_length(business_name) <= 120),
  disabled_reason text not null default '' check (char_length(disabled_reason) <= 80),
  started_by text,
  started_at timestamptz not null default now(),
  checked_at timestamptz,
  disconnected_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists presence_stripe_accounts_account_idx on public.presence_stripe_accounts (account_id);
alter table public.presence_stripe_accounts enable row level security;
revoke all on table public.presence_stripe_accounts from anon, authenticated, public;

comment on table public.presence_stripe_accounts is
  'Builder item 312: each business''s own Stripe account (Stripe Connect), where its booking deposits are paid. Server key only.';
comment on column public.presence_appointments.deposit_state is
  'Builder item 312: '''' none; due (the time is held while it is paid); paid; refunded; kept (a no-show, or canceled past its rule); released (never paid, the time went back); refund_failed (the owner refunds it in their Stripe).';

select public.presence_ledger_note(383, 'booking_deposits');
