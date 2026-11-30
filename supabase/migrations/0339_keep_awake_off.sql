-- ── 0339: the keep-awake job is switched off (the Nov 30 speed test; builder item 498) ──
-- Builder item 404 (Nov 22 2026) added presence-keep-awake: every minute, a call to the main
-- server that touches nothing, so the next person would meet a warm worker. Two reviews measured
-- it doing nothing of the kind: 1,440 calls a day at about 0.7 s each, most of them a fresh start
-- themselves, and fresh starts in Oregon went from 123 a day to 379 (Nov 29) and 455 (Nov 30). It
-- was 29% of all the server's calls. Unscheduled here; the server still answers its 'ping' task,
-- so nothing fails while this waits to be applied.
--
-- Only where pg_cron is (production, staging); the scratch database the rehearsal runs on has
-- none, and nothing happens there. Safe to run again.
do $off$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_namespace where nspname = 'cron') then
    execute $q$select cron.unschedule(jobid) from cron.job where jobname = 'presence-keep-awake'$q$;
  end if;
end
$off$;

select public.presence_ledger_note(339, 'keep_awake_off');
