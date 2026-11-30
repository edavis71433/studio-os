-- ===========================================================================
--  APPLY PACK - migration 0358  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 546 (the release refuses to go out until production's ledger has 358).
--  SAFE TO RE-RUN: each table and index is made only if it isn't there. It can run before or after
--  APPLY-0355, 0356 and 0357: none touches the others' tables. If a lower number is merged after
--  this one, the release gate (which reads the newest number) can't see it, so run that pack by
--  hand before its release.
--
--  Why: a deleted enquiry is kept for 30 days and can be restored, what has been deleted for 30
--  days goes for good, and "Erase this person" removes a person for good, leaving one line that
--  says it happened with counts only. Two new tables, the server's key only. Nothing is written.
--
--  Covers: supabase/migrations/0358_deleted_means_gone.sql
-- ===========================================================================

create table if not exists public.presence_deleted_rows (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  kind text not null check (kind in ('enquiry')),
  row_id uuid not null,
  row jsonb not null,
  files jsonb not null default '[]'::jsonb,
  deleted_at timestamptz not null default now(),
  deleted_by text not null default '' check (char_length(deleted_by) <= 200),
  unique (kind, row_id)
);
create index if not exists presence_deleted_rows_site_idx on public.presence_deleted_rows (site_id, kind, deleted_at desc);
create index if not exists presence_deleted_rows_age_idx on public.presence_deleted_rows (deleted_at);
alter table public.presence_deleted_rows enable row level security;
revoke all on table public.presence_deleted_rows from anon, authenticated, public;
comment on table public.presence_deleted_rows is
  'Builder item 546: a deleted enquiry kept whole for 30 days, with its files, so it can be restored as it was; the daily sweep removes it after that. Server key only.';

create table if not exists public.presence_erasures (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  erased_at timestamptz not null default now(),
  erased_by text not null default '' check (char_length(erased_by) <= 200),
  counts jsonb not null default '{}'::jsonb
);
create index if not exists presence_erasures_site_idx on public.presence_erasures (site_id, erased_at desc);
alter table public.presence_erasures enable row level security;
revoke all on table public.presence_erasures from anon, authenticated, public;
comment on table public.presence_erasures is
  'Builder item 546: one line per "Erase this person": when, by whom, and how many of each kind went. Never the person''s details. Server key only.';

-- Verify (expect 2 tables, row security on for both, and no grant to anon or authenticated):
select (select count(*) from information_schema.tables where table_schema = 'public' and table_name in ('presence_deleted_rows', 'presence_erasures')) as tables,
       (select bool_and(relrowsecurity) from pg_class where oid in ('public.presence_deleted_rows'::regclass, 'public.presence_erasures'::regclass)) as row_security,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name in ('presence_deleted_rows', 'presence_erasures') and grantee in ('anon', 'authenticated')) as open_grants;

select public.presence_ledger_note(358, 'deleted_means_gone');
