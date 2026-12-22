-- ── Log time on a customer (sales item 199, the light version) ─────────────────
-- APPLY BEFORE THE RELEASE THAT SHIPS SALES ITEM 199 (the release refuses to go out until
-- production's change ledger has this number).
--
-- WHAT CHANGES
--   presence_customer_time: one row per time somebody logged on a customer: how many minutes, the
--   day (the business's own day), a note, and who logged it. site_id is the business that logged it,
--   never the customer's own website, so a customer's sign-in finds nothing. The server alone reads
--   and writes the table. A deleted customer's time goes when that customer is let go for good, 30 days
--   on (ops/customer_trash.ts), whether or not its own record goes then. Except one with a won deal still on file here:
--   its time stays while its record stays. No existing row or table changes.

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

-- ROLLBACK (only if ever needed; it deletes the logged time). Put the old server back first: run "Rollback
-- Functions" (rollback.yml) with the commit of the release before sales item 199, typing rollback-production; check it is
-- live, and only then:
--   drop table if exists public.presence_customer_time;
-- Take its number out of the ledger too, or a later release goes out thinking it is there:
--   delete from public.presence_change_ledger where number = 675;

select public.presence_ledger_note(675, 'customer_time');
