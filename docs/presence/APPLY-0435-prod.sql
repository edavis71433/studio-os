-- ===========================================================================
-- APPLY-0435 (production): the studio's own domain watched, and a domain's signed records (builder items 363, 364)
-- Run in the Supabase SQL editor for production BEFORE the release that ships items 363 and 364.
-- Covers: supabase/migrations/0435_own_domain.sql
-- ===========================================================================

alter table public.presence_ops_state
  add column if not exists own_domain jsonb;
alter table public.presence_sites
  add column if not exists domain_signed boolean;
comment on column public.presence_sites.domain_signed is
  'Builder item 364: the registry says this domain''s records are signed (DNSSEC); moving who runs the records before turning it off takes the domain offline.';
comment on column public.presence_ops_state.own_domain is
  'Builder item 363: the studio''s own domain as the daily watch saw it (expiry, registrar, email records) and the reminders sent (ops/own_domain.ts).';


-- check: both columns are there
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_ops_state' and column_name = 'own_domain') = 1 as own_domain_column,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_sites' and column_name = 'domain_signed') = 1 as domain_signed_column;

select public.presence_ledger_note(435, 'own_domain_signed_records');
