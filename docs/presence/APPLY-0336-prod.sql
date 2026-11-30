-- ===========================================================================
--  APPLY PACK - migration 0336  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 534 (the release refuses to go out until production's ledger has 336).
--  SAFE TO RE-RUN: every column is added only if it isn't there. It can run before or after
--  APPLY-0335 and the packs 0327 to 0334: none of them touches these columns. If a lower number is
--  merged after this one, the release gate (which reads the newest number) can't see it, so run
--  that pack by hand before its release.
--
--  Why: "Client is leaving" keeps a leaving client's website up until a last day the studio
--  picks, sends them their hand-over pack drawn from the live site, and a daily watch tells the
--  studio when their domain has moved and when the day comes. Those need the day and a note of
--  what the watch has said, on the studio's client list. No grants change: presence_agency_clients
--  stays service-role only.
--  It also writes data once: a site already in the Trash pauses its client's plan (status 'paused',
--  note 'site-in-trash'), as Move to trash does from this release on, so nobody pays for a site in the
--  Trash. Only plans with no Stripe subscription. On Nov 30 2026 that is the two test sites moved to the
--  Trash at 07:43 UTC. Health then counts them apart, never as payment trouble; Restore resumes them.
--
--  Covers: supabase/migrations/0336_client_leaving.sql
-- ===========================================================================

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

-- Verify (expect 4, no grant to anon or authenticated on presence_agency_clients, and no active plan
-- left whose only sites are in the Trash):
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_agency_clients'
          and column_name in ('leaving_until', 'leaving_since', 'leaving_by', 'leaving_told')) as leaving_columns,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'presence_agency_clients' and grantee in ('anon', 'authenticated')) as open_grants,
       (select count(*) from public.presence_entitlements where product = 'presence' and status = 'paused' and note = 'site-in-trash') as paused_by_trash;

select public.presence_ledger_note(336, 'client_leaving');
