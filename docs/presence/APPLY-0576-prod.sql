-- ===========================================================================
--  APPLY PACK - migration 0576  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE, AFTER APPLY-0575, and only once that day's daily database copy has finished:
--  GitHub Actions, "Database copy (daily, encrypted)" (.github/workflows/database-copy.yml). It is set
--  for 1:11 am Pacific every day (cron 11 9 * * * UTC), but GitHub starts schedules late here (a median
--  of about 13 hours on Dec 13, so often mid-afternoon), so look for that day's green run rather than
--  the clock; it can also be started by hand there (Run workflow). That copy holds the structure and
--  every row of these tables. Then run this BEFORE the deploy.yml run that ships round nine's tests and
--  database fixes (the release refuses to go out until the change ledger has 576). IDEMPOTENT (if
--  exists), safe to re-run.
--
--  What it removes: 29 old tables nothing reads (review 23 finding 7, builder item 693), with their
--  rules and indexes. On Dec 13 they held 233 rows in all, the newest from July: activity_log 114,
--  sync_log 73, email_templates 12, raw_ingestions 9, opportunity_events 7, client_integrations 4,
--  client_onboarding 4, ai_calls 3, and one each in client_reports, intake_forms, monitored_sites,
--  scheduler_runs, site_checks, studio_documents and studio_tasks; the other 13 were empty. It locks
--  nothing (0575 did that) and changes no other table.
--
--  It also drops ai_log() (0013), the one function that wrote to one of them (ai_calls): it would
--  outlive the table and fail if anything called it; nothing does (production, Dec 13).
--
--  No cascade: if anything still hangs on one of them, the table drop stops with an error and drops no
--  table, and the function drop after it doesn't run. Then tell the coordinator which table it named.
--
--  Check after:
--    select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
--     where n.nspname = 'public' and c.relname in ('activity_log', 'ai_calls', 'client_audit_log', 'client_growth_tasks', 'client_integrations', 'client_notes', 'client_onboarding', 'client_renewals', 'client_reports', 'client_requests', 'content_calendar', 'discovery_intake', 'email_templates', 'file_comments', 'growth_messages', 'growth_quotes', 'health_metrics', 'intake_forms', 'message_templates', 'monitored_sites', 'opportunity_events', 'pi_reports', 'project_surveys', 'raw_ingestions', 'scheduler_runs', 'site_checks', 'studio_documents', 'studio_tasks', 'sync_log');
--    -- expect 0
--    select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--     where n.nspname = 'public' and p.proname = 'ai_log';
--    -- expect 0
--
--  Undo (only if a table is ever wanted back; nothing in the app reads them, so nothing waits on it):
--    1. Actions, "Database copy (daily, encrypted)": open the run from before this pack ran and download
--       its artifact, database-encrypted, which holds database-YYYY-MM-DD.sql.gz.enc (kept 35 days).
--    2. On a trusted machine, open it with the backup passphrase, as the restore drill does:
--       openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE \
--         -in database-YYYY-MM-DD.sql.gz.enc | gunzip > copy.sql
--       copy.sql holds every row of the database: keep it off shared folders and delete it after.
--    3. For each table wanted back, run its CREATE TABLE (with its indexes and rules) from copy.sql, or
--       from the migration that first made it, then its COPY public.<table> … FROM stdin section.
--       ai_log() comes back from 0013_ai_calls.sql, after ai_calls.
--    4. Leave its number in the change ledger. Nothing in the app waits on these tables, and without the
--       number the next release would stop and ask for this pack, which drops them again, rows and all.
--    docs/RUN-SHEET.md, "Restore", has the whole-database version.
--
--  Covers: supabase/migrations/0576_old_tables_dropped.sql
-- ===========================================================================

drop table if exists
  public.activity_log,
  public.ai_calls,
  public.client_audit_log,
  public.client_growth_tasks,
  public.client_integrations,
  public.client_notes,
  public.client_onboarding,
  public.client_renewals,
  public.client_reports,
  public.client_requests,
  public.content_calendar,
  public.discovery_intake,
  public.email_templates,
  public.file_comments,
  public.growth_messages,
  public.growth_quotes,
  public.health_metrics,
  public.intake_forms,
  public.message_templates,
  public.monitored_sites,
  public.opportunity_events,
  public.pi_reports,
  public.project_surveys,
  public.raw_ingestions,
  public.scheduler_runs,
  public.site_checks,
  public.studio_documents,
  public.studio_tasks,
  public.sync_log;

-- the function from 0013_ai_calls.sql that wrote to ai_calls: it would outlive the table and fail if
-- anything called it (nothing does; checked on production Dec 13). After the drop above, so a drop that
-- stops leaves it too.
drop function if exists public.ai_log(text,text,text,text,text,boolean,boolean,integer,integer,integer,integer,integer,integer,boolean,text,uuid);

select public.presence_ledger_note(576, 'old_tables_dropped');
