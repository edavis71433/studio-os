-- 0343 — A crash says which version of the server had it (builder item 564, the hands-on test of
--        Nov 30 2026).
-- APPLY THIS BEFORE DEPLOYING THE FUNCTION. The release waits for 343 in the ledger.
--
-- WHY
--   Item 460's repeat rule (one part of the server crashing twice in a day) kept the server's health
--   at "not well" from about 00:48 to 08:27 UTC on Nov 30, over six photo crashes of Nov 29 that were
--   already fixed. The outside check then blamed "more than 5 crashes in the last hour" for an hour
--   that had none, and the watchdog read the same verdict, so a real crash then would have looked the
--   same.
--
-- WHAT CHANGES
--   ops_errors gains `version`: the server's version (the commit its release deployed) a crash
--   happened on. The server writes it from this release on; older rows have none.
--   presence_health_counts() takes the version running now (p_version) and counts the repeats for
--   that version only, so a crash fixed by a release stops counting the moment that release is out:
--     crash_repeats_24h  routes that crashed twice or more in the last day, on this version (the alarm)
--     crash_routes_now   the last day's crashes by route on this version, the 20 busiest (names the part)
--     crash_version      the version it counted for
--   crash_routes_24h stays every version's (the Health page lists what crashed). Called with no
--   version, as the code before this release calls it, it answers exactly as 0306's did. Every count
--   it had stays, with the same name. Read-only; the service role only, as before.

alter table public.ops_errors add column if not exists version text;

comment on column public.ops_errors.version is
  'Builder item 564: the server version (release commit) the crash happened on; null before 0343.';

-- 0306's took no arguments. Two functions of the same name would leave the server's call (POST
-- rpc/presence_health_counts) unable to choose, so the old one goes and the new one takes its place.
drop function if exists public.presence_health_counts();

create or replace function public.presence_health_counts(p_version text default null)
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
    -- builder item 460: the day's crashes by route (the 20 busiest), every version
    'crash_routes_24h', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
                           select coalesce(kind, 'unknown') as kind, count(*) as n from public.ops_errors where created_at >= now() - interval '24 hours'
                            group by 1 order by 2 desc limit 20) r),
    -- builder item 564: how many routes crashed twice or more on the version running now (every
    -- version when none is named), and those routes, so the alarm can say which part it was
    'crash_repeats_24h', (select count(*) from (
                           select kind from public.ops_errors where created_at >= now() - interval '24 hours'
                              and (p_version is null or version = p_version)
                            group by kind having count(*) >= 2) r),
    'crash_routes_now', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
                           select coalesce(kind, 'unknown') as kind, count(*) as n from public.ops_errors where created_at >= now() - interval '24 hours'
                              and (p_version is null or version = p_version)
                            group by 1 order by 2 desc limit 20) r),
    'crash_version', p_version
  );
$$;

revoke all on function public.presence_health_counts(text) from public, anon, authenticated;
grant execute on function public.presence_health_counts(text) to service_role;

comment on function public.presence_health_counts(text) is
  'Builder list items 403, 416, 420, 393, 449, 460, 564: every count /system/health and the Admin Health Center need, in one trip, with crashes by route (the repeats for the version running now), the newest database change and the email outbox. Read-only; service role only.';

-- the API server learns of the new argument now, not at its next reload
notify pgrst, 'reload schema';

-- rollback: drop function public.presence_health_counts(text); then run 0306's create or replace
--   function public.presence_health_counts() again (the code reads the new counts as unknown and
--   judges without them). The version column can stay; nothing reads it then.

select public.presence_ledger_note(343, 'crash_versions');
