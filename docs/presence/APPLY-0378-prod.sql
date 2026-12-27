-- ===========================================================================
--  APPLY PACK - migration 0378  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 235 (the release refuses to go out until
--  the change ledger has 378). IDEMPOTENT ("if not exists"), safe to re-run. Adds
--  one new, empty table; no existing row is touched.
--
--  Why: builder list item 235. "Ask a question" in the client portal, answered by AI
--  only from what that client's own portal shows them. Each question and the answer
--  shown is kept here for the studio to read, with what it cost; the rows also give
--  each day's count for the two daily limits, one per client and one per studio.
--
--  Who can read it: only the server's own key. Row security is on with no rules,
--  and the public roles have no grants.
--
--  If the deploy went first it would still be safe: Ask a question would say it
--  isn't ready yet and ask nothing. The release gate stops that order anyway.
--
--  Rollback (only if ever needed):
--    drop table if exists public.presence_portal_asks;
--    delete from public.presence_change_ledger where number = 378;   -- takes 0378 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0378_portal_ask.sql
-- ===========================================================================

create table if not exists public.presence_portal_asks (
  id uuid primary key default gen_random_uuid(),
  studio_site_id uuid not null references public.presence_sites(id) on delete cascade,
  client_site_id uuid not null references public.presence_sites(id) on delete cascade,
  asked_by text not null default '' check (char_length(asked_by) <= 320),
  question text not null check (char_length(question) between 1 and 600),
  answer text check (answer is null or char_length(answer) <= 1200),
  outcome text not null check (outcome in ('answered', 'unknown', 'failed')),
  cost_cents numeric(8,3) not null default 0,
  sent_at timestamptz,
  sent_request_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists presence_portal_asks_studio_idx on public.presence_portal_asks (studio_site_id, created_at desc);
create index if not exists presence_portal_asks_client_idx on public.presence_portal_asks (client_site_id, created_at desc);

alter table public.presence_portal_asks enable row level security;
revoke all on table public.presence_portal_asks from anon, authenticated, public;
grant all on table public.presence_portal_asks to service_role;

comment on table public.presence_portal_asks is
  'Builder item 235 (0378): one row per question a client asked in their portal, with the AI answer they were shown, what it cost, and whether they sent it on to the studio. Server key only.';

-- check: the table is there and empty, row security on, and the public roles can't touch it
select (select count(*) from public.presence_portal_asks) as rows,
       (select relrowsecurity from pg_class where oid = 'public.presence_portal_asks'::regclass) as row_security,
       has_table_privilege('anon', 'public.presence_portal_asks', 'select') as anon_can_read,
       has_table_privilege('authenticated', 'public.presence_portal_asks', 'select') as signed_in_can_read;

select public.presence_ledger_note(378, 'portal_ask');
