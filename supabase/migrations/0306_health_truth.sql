-- 0306 — Health tells the truth about email and crashes (builder items 449 and 460, the full review
--        of Nov 29 2026).
-- APPLY THIS BEFORE DEPLOYING THE FUNCTION. The release waits for 306 in the ledger.
--
-- WHY
--   449: with the email service refusing, an invoice showed as sent while it waited in the outbox for
--   up to a day, and Health stayed green: its verdict had no email part.
--   460: Health said "Errors OK" and "Stock photos OK" beside a list of stock photo crashes, counted 2
--   live sites where Sites counted 1 (an archived site still counted), and its crash alarm waited for
--   more than 5 crashes in an hour, so the first three photo crashes left it green.
--
-- WHAT CHANGES
--   presence_health_counts() (0268's) answers four more counts in the same one trip, and counts live
--   sites the way Sites does:
--     outbox_waiting_1h   kept emails waiting over an hour            (Health turns red)
--     outbox_failed_24h   kept emails given up on in the last day     (Health turns red)
--     crash_routes_24h    the day's crashes by route, the 20 busiest  (the Errors and Stock photos cards)
--     crash_repeats_24h   routes that crashed twice or more today     (the alarm, while traffic is small)
--   Every count it had stays, with the same name. Read-only; the service role only, as before.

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

-- rollback: run 0268's create or replace function public.presence_health_counts() again (the code reads
--   the four new counts as unknown and judges without them).
--   delete from public.presence_change_ledger where number = 306;   -- takes 0306 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(306, 'health_truth');
