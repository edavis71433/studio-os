-- ===========================================================================
--  APPLY PACK - migration 0339  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships it (the release refuses to go out until the change
--  ledger has 339). Safe to re-run: a job already gone is left gone.
--
--  What it does: switches off presence-keep-awake, the every-minute call that
--  builder item 404 added on Nov 22 2026 (docs/presence/APPLY-keep-awake-prod.sql).
--  It keeps nothing warm: 1,440 calls a day at about 0.7 s each, most of them a
--  fresh start themselves; fresh starts in Oregon went from 123 a day to 455 since
--  it came (the Nov 30 speed test, builder item 498). Nothing else changes: the
--  15-minute job, the Google syncs and the watchdog keep running, and the server
--  still answers the ping task.
--
--  Check afterwards: the last select below lists the scheduled jobs; there is no
--  presence-keep-awake among them.
--
--  Rollback (only if ever needed): run docs/presence/APPLY-keep-awake-prod.sql again.
--
--  Covers: supabase/migrations/0339_keep_awake_off.sql
-- ===========================================================================

do $pack$
begin
  if not exists (select 1 from vault.secrets where name = 'presence_scheduler_secret') then
    raise exception 'no Vault entry presence_scheduler_secret here: is this the production project? nothing changed';
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'presence-keep-awake';
end
$pack$;

select public.presence_ledger_note(339, 'keep_awake_off');

select jobname, schedule, active from cron.job order by jobname;
