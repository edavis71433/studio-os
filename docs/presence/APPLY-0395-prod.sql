-- ===========================================================================
--  APPLY PACK - migration 0395  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships sales item 262 (the release refuses to go out until production's ledger has 395).
--  SAFE TO RE-RUN: the table and its index are made only if they aren't there. It touches no other
--  pack's tables, so it can run before or after the other packs of the Dec 6 wave, 0394 included.
--  If a lower number is merged after this one, the release gate (which reads the newest number)
--  can't see it, so run that pack by hand before its release.
--
--  Why: "End our work together" on a customer's record. The studio picks the last day and works
--  through one list, each step a button it presses: final invoice sent, retainer cancelled at the
--  period's end, recurring invoices stopped, report and reminders off, hand-over pack sent, website
--  up until the day, portal open for the pack for 30 more days. Nothing is sent or cancelled by
--  itself. Once the day has passed and every step is done, the customer reads "Past client".
--  This keeps the day and what each button did. It writes no data: no customer is ending until a
--  studio says so. Server key only: row security on, no rules, no grants to the public roles.
--
--  Covers: supabase/migrations/0395_customer_endings.sql
-- ===========================================================================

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

-- Verify (expect the table with row security on, no policy, no grant to anon or authenticated,
-- and no rows):
select (select relrowsecurity from pg_class where oid = 'public.presence_customer_endings'::regclass) as row_security,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'presence_customer_endings') as policies,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'presence_customer_endings' and grantee in ('anon', 'authenticated')) as open_grants,
       (select count(*) from public.presence_customer_endings) as rows_now;

select public.presence_ledger_note(395, 'customer_endings');
