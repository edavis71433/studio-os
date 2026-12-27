-- ===========================================================================
--  APPLY PACK - migration 0401  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 622 (the release refuses to go out until
--  the change ledger has 401). IDEMPOTENT (column "if not exists"), safe to re-run.
--  Adds one empty column to the site settings; no existing row changes.
--
--  Why: builder item 622. A site's footer couldn't hold columns of links; the
--  studio's own site has three. This column keeps up to three titled columns.
--
--  Who can read it: the same as every site setting, only through the server.
--
--  If the deploy went first: Settings reads and saves as before, and only the
--  footer's columns can't be saved. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_settings drop column if exists footer_columns;
--    delete from public.presence_change_ledger where number = 401;   -- takes 0401 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0401_footer_columns.sql
-- ===========================================================================

alter table public.presence_settings add column if not exists footer_columns jsonb;

comment on column public.presence_settings.footer_columns is
  'Builder item 622: up to three titled columns of links in the footer, [{title, links:[{label, href}]}]; null = none. Made safe at publish by lib/footer_columns.ts.';

-- check: the column is there and empty everywhere
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_settings' and column_name = 'footer_columns') as column_added,
       (select count(*) from public.presence_settings where footer_columns is not null) as with_columns;

select public.presence_ledger_note(401, 'footer_columns');
