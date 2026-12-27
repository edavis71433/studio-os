-- ===========================================================================
--  APPLY PACK - migration 0339  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships it (the release refuses to go out until the change
--  ledger has 339). Safe to re-run: a job already gone is left gone, and a
--  database without pg_cron (the rehearsal's scratch database) is left as it is.
--
--  What it does: switches off presence-keep-awake, the every-minute call that
--  builder item 404 added on Nov 22 2026 (docs/presence/APPLY-keep-awake-prod.sql).
--  It keeps nothing warm: 1,440 calls a day at about 0.7 s each, most of them a
--  fresh start themselves; fresh starts in Oregon went from 123 a day to 455 since
--  it came (the Nov 30 speed test, builder item 498). Nothing else changes: the
--  15-minute job, the Google syncs and the watchdog keep running, and the server
--  still answers the ping task.
--
--  Check afterwards: Integrations -> Cron lists no presence-keep-awake, or
--    select jobname, schedule, active from cron.job order by jobname;
--
--  Rollback (only if ever needed): run docs/presence/APPLY-keep-awake-prod.sql again.
--    delete from public.presence_change_ledger where number = 339;   -- takes 0339 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0339_keep_awake_off.sql
-- ===========================================================================

do $pack$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_namespace where nspname = 'cron') then
    execute $q$select cron.unschedule(jobid) from cron.job where jobname = 'presence-keep-awake'$q$;
  end if;
end
$pack$;

select public.presence_ledger_note(339, 'keep_awake_off');
