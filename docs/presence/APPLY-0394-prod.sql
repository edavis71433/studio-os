-- ===========================================================================
--  APPLY PACK - migration 0394  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 615's follow-up (the release refuses to go out until production's ledger
--  has 394). SAFE TO RE-RUN: the column is added only if it isn't there, and the update marks only
--  rows not marked yet. It touches no other pack's tables or columns, so it can run before or after
--  the other packs of the Dec 6 wave. If a lower number is merged after this one, the release gate
--  (which reads the newest number) can't see it, so run that pack by hand before its release.
--
--  Why: Sites should list only the websites the studio made. Invite to their portal makes a
--  workspace for a customer with no website, because the portal lives in one, and Sites drew it as a
--  "Hosted elsewhere" card and counted it against the plan's sites. This marks such a workspace, so
--  Sites leaves it out and the count skips it. Create website, or keeping the address of their
--  website on another host, makes it an ordinary site again. No grants change:
--  presence_agency_clients stays service-role only.
--  It also writes data once: an active workspace with no website here, no domain and no address of a
--  website elsewhere is marked. On production on Dec 6 2026 that is none: the four such workspaces
--  are in the Trash, and rows in the Trash are left exactly as they are.
--
--  Covers: supabase/migrations/0394_portal_only_workspaces.sql
-- ===========================================================================

alter table public.presence_agency_clients
  add column if not exists portal_only boolean not null default false;
comment on column public.presence_agency_clients.portal_only is
  'Builder item 615: a workspace made only so a customer with no website can use their portal (Invite to their portal). Not on Sites, not counted as a site.';

update public.presence_agency_clients ac
   set portal_only = true
 where ac.status = 'active' and not ac.portal_only
   and exists (select 1 from public.presence_sites s
                where s.id = ac.site_id and s.edition = 'monitor' and coalesce(trim(s.custom_domain), '') = '')
   and not exists (select 1 from public.presence_monitor_connections c
                    where c.site_id = ac.site_id and coalesce(nullif(trim(c.domain), ''), nullif(trim(c.url), '')) is not null);

-- Verify (expect 1 column, no grant to anon or authenticated, the marked rows, and the four in the
-- Trash still there and unmarked):
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_agency_clients' and column_name = 'portal_only') as portal_only_column,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'presence_agency_clients' and grantee in ('anon', 'authenticated')) as open_grants,
       (select count(*) from public.presence_agency_clients where portal_only) as marked,
       (select count(*) from public.presence_agency_clients where status = 'trashed' and not portal_only) as trashed_unmarked;

select public.presence_ledger_note(394, 'portal_only_workspaces');
