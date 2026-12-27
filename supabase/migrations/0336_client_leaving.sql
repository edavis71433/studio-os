-- 0336 — A client who is leaving (builder item 534, whole-product check of Nov 29 2026).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 336 in the ledger. Until it
-- lands, "Client is leaving" answers that it needs one database step, the Sites cards show no
-- leaving client, and the daily watch does nothing. Nothing else changes.
--
-- WHY
--   When a client left, Move to trash took their website offline the moment it was pressed,
--   before their new host was ready. Now the studio says "Client is leaving" on the site, with a
--   last day: the website stays up, the client gets their hand-over pack drawn from the live
--   site, and a daily watch tells the studio when the client's domain has moved and when the day
--   comes (agency/client_leaving.ts, ops/client_leaving.ts). Those need the day, and a note of
--   what the watch has already said, so it says each thing once.
--   The four clean-ups that delete hosting now keep it while the client's domain still points at
--   it (lib/hosting_guard.ts). That needs no database change: they read columns already there.
--
-- WHAT CHANGES
--   presence_agency_clients (the studio's client list):
--     leaving_until   the last day the website stays up here (a day, not a moment)
--     leaving_since   when the studio said the client is leaving
--     leaving_by      who said so
--     leaving_told    what the daily watch has said: {looked_at, moved_at, due_at, held_at}
--   The table keeps its row-level security with no policy and no grant to signed-in users, so
--   only the service role reads or writes it, as before (checked on production Nov 30 2026).
--   No function is added. No client is leaving until a studio says so.
--   And (the parent's live check, Nov 30): a site in the Trash pauses its client's plan, so nobody pays
--   for a site there. Move to trash does it from this release on; the update below does it once for
--   the sites already in the Trash. The plan's note says 'site-in-trash', so it is never taken for
--   payment trouble, and Restore resumes it.

alter table public.presence_agency_clients
  add column if not exists leaving_until date,
  add column if not exists leaving_since timestamptz,
  add column if not exists leaving_by text,
  add column if not exists leaving_told jsonb;
comment on column public.presence_agency_clients.leaving_until is
  'Builder item 534: the last day a leaving client''s website stays up here (Client is leaving on Sites). Empty: not leaving.';
comment on column public.presence_agency_clients.leaving_told is
  'Builder item 534: what the daily watch (ops/client_leaving.ts) has said: {looked_at, moved_at, due_at, held_at}, each once.';

-- A site already in the Trash pauses its plan, as Move to trash now does (lib/plan_pause.ts): the
-- client's plan when no other site of theirs is still in a studio's list. Only a plan with no Stripe
-- subscription: the app pauses a subscription's collection at Stripe, which SQL can't. On production
-- on Nov 30 2026 this is the two test sites moved to the Trash at 07:43 UTC, neither with a subscription.
update public.presence_entitlements e
   set status = 'paused', note = 'site-in-trash'
 where e.product = 'presence' and e.status = 'active' and e.stripe_subscription_id is null
   and exists (select 1 from public.presence_sites s join public.presence_agency_clients ac on ac.site_id = s.id
                where s.client_id = e.client_id and ac.status = 'trashed')
   and not exists (select 1 from public.presence_sites s join public.presence_agency_clients ac on ac.site_id = s.id
                    where s.client_id = e.client_id and ac.status = 'active');

-- rollback: update public.presence_entitlements set status = 'active', note = '' where status = 'paused' and note = 'site-in-trash';
--   alter table public.presence_agency_clients drop column if exists leaving_until, drop column if exists leaving_since,
--   drop column if exists leaving_by, drop column if exists leaving_told;
--   Client is leaving then says it needs a database step again, and no card shows a leaving client.
--   delete from public.presence_change_ledger where number = 336;   -- takes 0336 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(336, 'client_leaving');
