-- 0394 — A workspace made only for a customer's portal is not a website (builder item 615's follow-up).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 394 in the ledger. Until it lands,
-- Invite to their portal can't mark the workspace it makes, so Sites shows it as before ("Hosted
-- elsewhere"). Nothing else changes.
--
-- WHY
--   Eric, Nov 30 2026: Sites should list only the websites he made. A customer with no website who is
--   invited to their portal needs a workspace (the portal lives in one), and that workspace joins the
--   studio's list so the studio can open it. Sites drew it as a "Hosted elsewhere" card, though there
--   is no website anywhere, and it counted against the plan's sites ("8 of 25 sites").
--
-- WHAT CHANGES
--   presence_agency_clients (the studio's client list):
--     portal_only   true for a workspace Invite to their portal made for a customer with no website.
--                   Sites leaves it out, and it doesn't count toward the plan's sites. Create website,
--                   or keeping the address of their website on another host, makes it an ordinary
--                   site again (false).
--   The rows already there: an active workspace with no website here (edition monitor), no domain of
--   its own and no address of a website elsewhere on file is one Invite made, and is marked. On
--   production on Dec 6 2026 there are none: the four such workspaces are in the Trash, and rows in
--   the Trash are left exactly as they are.
--   The table keeps its row-level security with no policy and no grant to signed-in users, so only the
--   service role reads or writes it, as before. No function is added.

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

-- rollback: alter table public.presence_agency_clients drop column if exists portal_only;
--   Sites then shows a portal-only workspace as Hosted elsewhere again, and counts it.
--   delete from public.presence_change_ledger where number = 394;   -- takes 0394 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(394, 'portal_only_workspaces');
