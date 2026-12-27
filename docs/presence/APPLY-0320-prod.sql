-- ===========================================================================
--  APPLY PACK - migration 0320  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 453 (the release refuses to go out until
--  the change ledger has 320). IDEMPOTENT ("if not exists"), safe to re-run. Adds
--  one new, empty table; no existing row is touched.
--
--  Why: builder list item 453. + New site's first draft takes about half a minute.
--  When the connection dropped, Try again wrote a second set: every service and
--  question twice, and a second AI charge. This table marks each site's first
--  draft as writing, written or failed, so a second try answers "already written"
--  instead, and two tries at the same moment can't both write (the key refuses).
--
--  Who can read it: only the server's own key. Row security is on with no rules,
--  and the public roles have no grants.
--
--  If the deploy went first it would still be safe: the first draft checks for a
--  draft already accepted, so only two tries at the very same moment could both
--  write. The release gate stops that order anyway.
--
--  Rollback (only if ever needed):
--    drop table if exists public.presence_first_drafts;
--    delete from public.presence_change_ledger where number = 320;   -- takes 0320 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0320_first_drafts.sql
-- ===========================================================================

create table if not exists public.presence_first_drafts (
  site_id uuid primary key references public.presence_sites(id) on delete cascade,
  state text not null default 'writing' check (state in ('writing', 'written', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result jsonb not null default '{}'::jsonb check (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 2048)
);

alter table public.presence_first_drafts enable row level security;
revoke all on table public.presence_first_drafts from anon, authenticated, public;

comment on table public.presence_first_drafts is
  'Builder item 453: + New site''s first draft, one per site: writing, written or failed, and what it wrote (presence/agency/first_draft.ts). Server key only.';

-- check: the table is there, empty, row security on, and the public roles can't touch it
select (select count(*) from public.presence_first_drafts) as rows,
       (select relrowsecurity from pg_class where oid = 'public.presence_first_drafts'::regclass) as row_security,
       has_table_privilege('anon', 'public.presence_first_drafts', 'select') as anon_can_read,
       has_table_privilege('authenticated', 'public.presence_first_drafts', 'select') as signed_in_can_read,
       has_table_privilege('service_role', 'public.presence_first_drafts', 'insert') as server_can_write;

select public.presence_ledger_note(320, 'first_drafts');
