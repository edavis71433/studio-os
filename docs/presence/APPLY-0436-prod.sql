-- ===========================================================================
-- APPLY-0436 (production): Google's daily allowance, rested on until it turns over (builder item 382)
-- Run in the Supabase SQL editor for production before the release that ships item 382.
-- Covers: supabase/migrations/0436_places_rest.sql
-- ===========================================================================

alter table public.presence_ops_state
  add column if not exists places_rest_until timestamptz;
comment on column public.presence_ops_state.places_rest_until is
  'Builder item 382: Google''s daily allowance is used up until this moment; the map grid''s job stays quiet until then.';


-- check: the column is there
select count(*) = 1 as places_rest_until_column from information_schema.columns where table_schema = 'public' and table_name = 'presence_ops_state' and column_name = 'places_rest_until';

select public.presence_ledger_note(436, 'places_rest');
