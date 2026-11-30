-- ===========================================================================
--  APPLY PACK - migration 0343  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 564 (the release refuses to go out until
--  the change ledger has 343). Safe to re-run. It runs as one piece: if any part
--  fails, nothing changes.
--
--  Why: builder item 564. One part of the server crashing twice in a day kept the
--  health check at "not well" for hours on Nov 30 over photo crashes already fixed
--  the night before, and the outside check blamed "more than 5 crashes in the last
--  hour" for an hour with none.
--
--  What it does: the crash list (ops_errors) gains a `version` column, which the
--  server fills from this release on with the commit it runs. The health counts
--  then count a repeated crash only for the version running now, so a crash a
--  release fixed stops counting once that release is out. Nothing existing is
--  changed or deleted: old crash rows keep no version. Called the old way (no
--  version), the counts answer exactly as before, so the server running now is
--  unaffected until the release.
--
--  Who can read it: only the server's own key, as before.
--
--  Order: it needs nothing from 0321 to 0342 and they need nothing from it.
--
--  Rollback (only if ever needed):
--    drop function if exists public.presence_health_counts(text);
--    then run the function from APPLY-0306-prod.sql again. The column can stay.
--
--  Covers: supabase/migrations/0343_crash_versions.sql
-- ===========================================================================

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

-- check: the column is there, the old function is gone, the new one answers for a version and without one
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ops_errors' and column_name = 'version') as version_column,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'presence_health_counts') as functions_named_so,
       (public.presence_health_counts('check') ->> 'crash_version') as counts_for,
       (public.presence_health_counts() ? 'crash_repeats_24h') as old_call_still_answers,
       has_function_privilege('anon', 'public.presence_health_counts(text)', 'execute') as anon_can_call,
       has_function_privilege('service_role', 'public.presence_health_counts(text)', 'execute') as server_can_call;

select public.presence_ledger_note(343, 'crash_versions');
