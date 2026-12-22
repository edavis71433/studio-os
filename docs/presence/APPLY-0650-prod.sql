-- ===========================================================================
--  APPLY PACK - migration 0650  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 629 (the release refuses to go out until
--  the change ledger has 650). IDEMPOTENT (column "if not exists"), safe to re-run.
--  Adds one mark to the studio's client list, off for every site. No existing row
--  changes, and no page changes until the studio marks a site as its own.
--
--  Why: builder item 629. A studio's own new website shows up as a client: Client
--  portal offers to invite it, and Home and Analytics count it as a customer.
--
--  Who can read it: the same as the rest of the list, only through the server.
--
--  Rollback (only if ever needed). PUT THE OLD SERVER BACK FIRST: run "Rollback Functions"
--  (.github/workflows/rollback.yml) with the commit of the release before builder item 629,
--  and type rollback-production (docs/RUN-SHEET.md, "Undo a release"; deploy.yml ships main only).
--  Check the old server is live, and only then run this. The
--  new server asks for this column by name, so with the column gone and the new server
--  still up, Home, Sites and Client portal can't load.
--    alter table public.presence_agency_clients drop column if exists studio_own;
--  Take its number out of the ledger too, or a later release goes out thinking the column is there:
--    delete from public.presence_change_ledger where number = 650;
--
--  Covers: supabase/migrations/0650_studio_own_site.sql
-- ===========================================================================

alter table public.presence_agency_clients
  add column if not exists studio_own boolean not null default false;
comment on column public.presence_agency_clients.studio_own is
  'Builder item 629: a site that is the studio''s own, not a client''s. On Sites; not on client lists, in customer counts, or offered an invite.';

-- check: the column is there, and no site is marked
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_agency_clients'
          and column_name = 'studio_own') as column_added,
       (select count(*) from public.presence_agency_clients where studio_own) as marked;

select public.presence_ledger_note(650, 'studio_own_site');
