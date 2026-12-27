-- ===========================================================================
--  APPLY PACK - migration 0618  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 797 (the release refuses to go out until
--  the change ledger has 618). IDEMPOTENT ("if not exists"), safe to re-run. Adds
--  one new, empty table; no existing row is touched.
--
--  Why: builder list item 797. Ask for help answers any wording from Studio OS's
--  own written help. When the words alone don't settle which answer is meant, a
--  small AI model picks one of the written answers (it never writes one). Each
--  press of Ask is kept here: the question, the page, the answer given, whether AI
--  picked it and what that cost. The rows count each person's daily AI limit, and
--  show Studio OS which questions found no answer. Cleared after 90 days.
--
--  Who can read it: only the server's own key. Row security is on with no rules,
--  and the public roles have no grants.
--
--  If the deploy went first it would still be safe: Ask for help would answer from
--  the written help alone and never call AI. The release gate stops that order anyway.
--
--  Rollback (only if ever needed):
--    drop table if exists public.presence_help_asks;
--    delete from public.presence_change_ledger where number = 618;   -- takes 0618 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0618_help_asks.sql
-- ===========================================================================

create table if not exists public.presence_help_asks (
  id uuid primary key default gen_random_uuid(),
  asked_by text not null check (char_length(asked_by) between 1 and 320),
  question text not null check (char_length(question) between 1 and 600),
  page text check (page is null or char_length(page) <= 200),
  answer_id text check (answer_id is null or char_length(answer_id) <= 80),
  outcome text not null check (outcome in ('answered', 'unsure', 'failed')),
  via text not null check (via in ('words', 'ai')),
  cost_cents numeric(8,3) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists presence_help_asks_by_idx on public.presence_help_asks (asked_by, created_at desc);
create index if not exists presence_help_asks_when_idx on public.presence_help_asks (created_at desc);

alter table public.presence_help_asks enable row level security;
revoke all on table public.presence_help_asks from anon, authenticated, public;
grant all on table public.presence_help_asks to service_role;

comment on table public.presence_help_asks is
  'Builder item 797 (0618): one row each time someone presses Ask in Ask for help: the question, the page, the written answer given (if any), whether AI picked it and what that cost. Counts each person''s daily AI limit. Server key only; cleared after 90 days.';

-- check: the table is there and empty, row security on, and the public roles can't touch it
select (select count(*) from public.presence_help_asks) as rows,
       (select relrowsecurity from pg_class where oid = 'public.presence_help_asks'::regclass) as row_security,
       has_table_privilege('anon', 'public.presence_help_asks', 'select') as anon_can_read,
       has_table_privilege('authenticated', 'public.presence_help_asks', 'select') as signed_in_can_read;

select public.presence_ledger_note(618, 'help_asks');
