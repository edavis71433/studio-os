-- 0650 — A site can be marked as the studio's own (builder item 629).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 650 in the ledger. Applied first, it
-- changes nothing by itself: every site starts unmarked, and nothing reads the mark until that release.
--
-- WHY
--   A studio that builds its own new website in Studio OS sees it as a client: Client portal lists it with
--   an Invite button, and Home's Customers card and Analytics' customer table count it. Nothing stored says
--   whose it is, so no page can leave it out.
--
-- WHAT CHANGES
--   presence_agency_clients (the studio's client list):
--     studio_own   true for a site that is the studio's own. It stays on Sites; client lists, counts and
--                  invites leave it out. Set and unset by the studio on the site's menu, never guessed.
--   No row changes. The table keeps its row-level security with no policy and no grant to signed-in users,
--   so only the service role reads or writes it, as before. No function is added.

alter table public.presence_agency_clients
  add column if not exists studio_own boolean not null default false;
comment on column public.presence_agency_clients.studio_own is
  'Builder item 629: a site that is the studio''s own, not a client''s. On Sites; not on client lists, in customer counts, or offered an invite.';

-- rollback (the server from before builder item 629 goes back FIRST, with "Rollback Functions",
-- rollback.yml, that release's commit and rollback-production typed: without this column the
--   new one can't load Home, Sites or Client portal): alter table public.presence_agency_clients drop column if exists studio_own;
--   delete from public.presence_change_ledger where number = 650;   (or a later release goes out thinking it is there)
--   A marked site then shows as a client again.

select public.presence_ledger_note(650, 'studio_own_site');
