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
--  server fills from this release on with the commit it runs, and a new read-only
--  function, presence_health_counts_for(version), answers the health counts with
--  a repeated crash counted only for the version running now, so a crash a
--  release fixed stops counting once that release is out. Nothing existing is
--  changed or deleted: old crash rows keep no version, and the counts function
--  the server uses now is left as it is, so nothing changes until the release.
--
--  Who can read it: only the server's own key, as before.
--
--  Order: it needs nothing from 0321 to 0342 and they need nothing from it.
--
--  Rollback (only if ever needed):
--    drop function if exists public.presence_health_counts_for(text);
--    The column can stay.
--    delete from public.presence_change_ledger where number = 343;   -- takes 0343 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0343_crash_versions.sql
-- ===========================================================================

alter table public.ops_errors add column if not exists version text;

comment on column public.ops_errors.version is
  'Builder item 564: the server version (release commit) the crash happened on; null before 0343.';

create or replace function public.presence_health_counts_for(p_version text)
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select public.presence_health_counts() || jsonb_build_object(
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

revoke all on function public.presence_health_counts_for(text) from public, anon, authenticated;
grant execute on function public.presence_health_counts_for(text) to service_role;

comment on function public.presence_health_counts_for(text) is
  'Builder item 564: presence_health_counts() with the repeated crashes counted for the version running now (crash_repeats_24h, crash_routes_now, crash_version). Read-only; service role only.';

-- the API server learns of the new function now, not at its next reload
notify pgrst, 'reload schema';

-- check: the column is there, the new function answers for a version and without one, the old one is untouched
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ops_errors' and column_name = 'version') as version_column,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'presence_health_counts') as old_function,
       (public.presence_health_counts_for('check') ->> 'crash_version') as counts_for,
       (public.presence_health_counts_for(null) ? 'crash_repeats_24h') as without_a_version,
       has_function_privilege('anon', 'public.presence_health_counts_for(text)', 'execute') as anon_can_call,
       has_function_privilege('service_role', 'public.presence_health_counts_for(text)', 'execute') as server_can_call;

select public.presence_ledger_note(343, 'crash_versions');
