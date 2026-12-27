-- rollback: drop table if exists public.presence_customer_endings;
--   "End our work together" then says it needs one database step, and every customer reads as before.
--   delete from public.presence_change_ledger where number = 395;   -- takes 0395 out of the change ledger, so the next release stops and asks for it
--
-- ── End our work together (sales list item 262) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS SALES ITEM 262 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, "End our work together" on a
-- customer's record says it needs one database step, and nothing else changes.
--
-- WHY (Nov 29 2026 whole-product check, 18-holistic-operations.md gap 7)
--   A client leaving was five separate chores in five places, and nothing checked that the billing
--   had stopped: a client who left could keep being charged, or keep getting "your monthly report".
--   Now the studio picks the last day on the customer's record and works through one list, each step
--   a button it presses: final invoice sent, retainer cancelled at the period's end, recurring
--   invoices stopped, report and reminders off, hand-over pack sent, website up until the day
--   (builder item 534's "Client is leaving"), portal open for the pack for 30 more days. Nothing is
--   sent or cancelled by itself. Once the day has passed and every step is done, the customer reads
--   "Past client".
--
-- WHAT CHANGES
--   presence_customer_endings: one row per customer whose work with a studio is ending, with the last
--   day, what each step's button did and when (steps), the day their portal stays open until, when
--   the list was last seen with every step done (done_at, which Customers reads), and when the studio
--   called it off ("They're staying"). One open row per customer at a time.
--   Only the server's own key reads or writes it: row security on, no rules, no grants to the public
--   roles. No function is added. No customer is ending until a studio says so.

create table if not exists public.presence_customer_endings (
  id uuid primary key default gen_random_uuid(),
  studio_site_id uuid not null references public.presence_sites(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  last_day date not null,
  portal_until date,
  steps jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  started_by text not null default '',
  done_at timestamptz,
  stopped_at timestamptz,
  stopped_by text,
  updated_at timestamptz not null default now(),
  check (portal_until is null or portal_until >= last_day)
);
create unique index if not exists presence_customer_endings_open_idx
  on public.presence_customer_endings (studio_site_id, client_id) where stopped_at is null;

alter table public.presence_customer_endings enable row level security;
revoke all on table public.presence_customer_endings from anon, authenticated, public;

comment on table public.presence_customer_endings is
  'Sales item 262: End our work together. One open row per customer whose work with a studio is ending: the last day, what each step''s button did (steps), and the day the portal stays open until. Server key only.';

select public.presence_ledger_note(395, 'customer_endings');
