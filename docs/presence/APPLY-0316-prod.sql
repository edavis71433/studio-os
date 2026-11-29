-- ===========================================================================
--  APPLY PACK - migration 0316  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), after the packs
--  before it and BEFORE the deploy.yml run that ships sales item 178 (the release refuses
--  to go out until production's ledger has 316).
--  IDEMPOTENT ("if not exists", "drop constraint if exists"), additive, safe to re-run.
--
--  Why: a proposal can now be a page, with a cover, a few short sections and a price
--  table the client chooses from. The page is kept in a new column; line_items stays the
--  price, so the agreement, the deposit and every invoice read what the client chose.
--  Two new columns, each with a new check of its own; no existing column or check is
--  touched, and no row is changed (every proposal and saved proposal starts with no page).
--
--  Covers: supabase/migrations/0316_proposal_pages.sql
-- ===========================================================================

alter table public.presence_proposals add column if not exists page jsonb;
alter table public.presence_sales_templates add column if not exists page jsonb;

alter table public.presence_proposals drop constraint if exists presence_proposals_page_check;
alter table public.presence_proposals add constraint presence_proposals_page_check
  check (page is null or (jsonb_typeof(page) = 'object' and octet_length(page::text) <= 200000));
alter table public.presence_sales_templates drop constraint if exists presence_sales_templates_page_check;
alter table public.presence_sales_templates add constraint presence_sales_templates_page_check
  check (page is null or (jsonb_typeof(page) = 'object' and octet_length(page::text) <= 200000));

comment on column public.presence_proposals.page is
  'Sales item 178: the proposal''s page (design, cover, sections, packages and add-ons). line_items holds the chosen lines once accepted; page.chosen says what and when.';
comment on column public.presence_sales_templates.page is
  'Sales item 178: a saved proposal''s page, to start the next proposal from.';

-- Verify right away (expect: 2 columns, both jsonb and nullable; 2 checks; 0 rows with a page):
select table_name, column_name, data_type, is_nullable from information_schema.columns
 where table_schema = 'public' and column_name = 'page' and table_name in ('presence_proposals', 'presence_sales_templates') order by 1;
select conname from pg_constraint where conname in ('presence_proposals_page_check', 'presence_sales_templates_page_check') order by 1;
select (select count(*) from public.presence_proposals where page is not null) as proposals_with_page,
       (select count(*) from public.presence_sales_templates where page is not null) as templates_with_page;

select public.presence_ledger_note(316, 'proposal_pages');
