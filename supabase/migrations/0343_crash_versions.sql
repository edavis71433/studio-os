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
--   presence_health_counts_for(p_version) answers everything 0306's presence_health_counts() does, in
--   the same one trip, with the repeats counted for the version running now only, so a crash fixed by a
--   release stops counting the moment that release is out:
--     crash_repeats_24h  routes that crashed twice or more in the last day, on this version (the alarm)
--     crash_routes_now   the last day's crashes by route on this version, the 20 busiest (names the part)
--     crash_version      the version it counted for
--   crash_routes_24h stays every version's (the Health page lists what crashed). 0306's function is left
--   as it is, so the code before this release, and a re-run of 0306's pack, go on as before (a second
--   function of the same name would leave both unable to choose). Read-only; the service role only.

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

-- rollback: drop function if exists public.presence_health_counts_for(text); (the code then reads the
--   counts the old way, judged without the repeats). The version column can stay; nothing else reads it.
--   delete from public.presence_change_ledger where number = 343;   -- takes 0343 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(343, 'crash_versions');
