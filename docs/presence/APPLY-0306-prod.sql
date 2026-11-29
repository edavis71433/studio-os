-- ===========================================================================
--  APPLY PACK - migration 0306  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), AFTER APPLY-0305, and
--  BEFORE the deploy.yml run that ships builder items 449 and 460 (the release refuses to go out
--  until production's ledger has 306). SAFE TO RE-RUN: it replaces one read-only function.
--
--  Why: Health's verdict had no email part, its cards said OK beside a list of crashes, it counted
--  an archived site as live, and its crash alarm needed more than 5 crashes in an hour.
--  presence_health_counts() now also answers: kept emails waiting over an hour, given up on in the
--  last day, the day's crashes by route, and the routes that crashed twice; live sites as Sites
--  counts them. Expect on Nov 29: live_sites 2 (it was 3 with the archived site).
--
--  Covers: supabase/migrations/0306_health_truth.sql
-- ===========================================================================

create or replace function public.presence_health_counts()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object(
    'active_sites', (select count(*) from public.presence_entitlements where product = 'presence' and status = 'active'),
    'ent_paused',   (select count(*) from public.presence_entitlements where product = 'presence' and status = 'paused'),
    'ent_lapsed',   (select count(*) from public.presence_entitlements where product = 'presence' and status = 'lapsed'),
    'last_cycle',   (select to_jsonb(r) from (
                       select status, started_at, finished_at, site_id from public.presence_scheduled_runs
                        where run_type in ('tick', 'cycle') and status = 'done' and finished_at is not null
                        order by created_at desc limit 1) r),
    'failures_24h', (select count(*) from public.presence_scheduled_runs where status = 'failed' and created_at >= now() - interval '24 hours'),
    'last_failure', (select to_jsonb(r) from (
                       select run_type, left(coalesce(last_error, ''), 300) as last_error, created_at from public.presence_scheduled_runs
                        where status = 'failed' and created_at >= now() - interval '24 hours'
                        order by created_at desc limit 1) r),
    'stuck_runs',   (select count(*) from public.presence_scheduled_runs where status = 'running' and started_at < now() - interval '2 hours'),
    -- builder item 460: the one live rule as Sites draws it (lib/site_live.ts): never a paused, archived or closing site
    'live_sites',   (select count(*) from public.presence_sites where edition = 'presence' and offline_at is null and status not in ('paused', 'archived', 'deleting') and (status = 'live' or last_published_at is not null)),
    'domains_watched', (select count(*) from public.presence_sites where custom_domain is not null),
    'domains_soon', (select count(*) from public.presence_sites where custom_domain is not null and domain_expires_at >= now() and domain_expires_at <= now() + interval '30 days'),
    'notices',      (select count(*) from public.presence_plan_notices where status = 'active'),
    'failed_publishes', (select count(*) from public.presence_publishes where status = 'failed' and created_at >= now() - interval '7 days'),
    'ai_ops',       (select coalesce(sum(coalesce(generative_ops, 0) + coalesce(assistive_ops, 0)), 0) from public.presence_ai_usage where period = to_char(now() at time zone 'UTC', 'YYYY-MM')),
    'paid_publishes_30d', (select count(*) from public.presence_publishes where netlify_deploy_id is not null and created_at >= now() - interval '30 days'),
    -- builder list item 416: server crashes (the presence function's catch writes one row each)
    'crashes_1h',   (select count(*) from public.ops_errors where created_at >= now() - interval '1 hour'),
    'crashes_24h',  (select count(*) from public.ops_errors where created_at >= now() - interval '24 hours'),
    -- builder list item 420: the newest database change this database has (0260's ledger)
    'ledger_newest', (select max(number) from public.presence_change_ledger),
    'ledger_rows',  (select count(*) from public.presence_change_ledger),
    -- builder list item 393: important emails waiting to be tried again, and those given up on this week
    'outbox_waiting',   (select count(*) from public.email_outbox where status = 'queued'),
    'outbox_failed_7d', (select count(*) from public.email_outbox where status = 'failed' and created_at >= now() - interval '7 days'),
    -- builder item 449: a kept email waiting over an hour, and one given up on in the last day (both turn Health red)
    'outbox_waiting_1h', (select count(*) from public.email_outbox where status = 'queued' and created_at < now() - interval '1 hour'),
    'outbox_failed_24h', (select count(*) from public.email_outbox where status = 'failed' and coalesce(done_at, created_at) >= now() - interval '24 hours'),
    -- builder item 460: the day's crashes by route (the 20 busiest), and how many routes crashed twice or more
    'crash_routes_24h', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
                           select coalesce(kind, 'unknown') as kind, count(*) as n from public.ops_errors where created_at >= now() - interval '24 hours'
                            group by 1 order by 2 desc limit 20) r),
    'crash_repeats_24h', (select count(*) from (
                           select kind from public.ops_errors where created_at >= now() - interval '24 hours'
                            group by kind having count(*) >= 2) r)
  );
$$;

revoke all on function public.presence_health_counts() from public, anon, authenticated;
grant execute on function public.presence_health_counts() to service_role;

comment on function public.presence_health_counts() is
  'Builder list items 403, 416, 420, 393, 449, 460: every count /system/health and the Admin Health Center need, in one trip, with crashes by route, the newest database change and the email outbox. Read-only; service role only.';

-- Verify (expect the four new keys, and live_sites without the archived site):
select public.presence_health_counts() -> 'live_sites' as live_sites,
       public.presence_health_counts() -> 'outbox_waiting_1h' as outbox_waiting_1h,
       public.presence_health_counts() -> 'outbox_failed_24h' as outbox_failed_24h,
       public.presence_health_counts() -> 'crash_repeats_24h' as crash_repeats_24h;

select public.presence_ledger_note(306, 'health_truth');
