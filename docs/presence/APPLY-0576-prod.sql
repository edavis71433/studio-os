-- ===========================================================================
--  APPLY PACK - migration 0576  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE, AFTER APPLY-0575 and after a daily database copy has run since Dec 13 (Actions,
--  "Database copy": a green run on a later day), BEFORE the deploy.yml run that ships round nine's
--  tests and database fixes (the release refuses to go out until the change ledger has 576).
--  IDEMPOTENT (if exists), safe to re-run.
--
--  Why: review 23 finding 7 (builder item 693). 29 old tables no code reads are still copied every
--  day and skipped by erase. Their newest rows are from July. The daily copies up to now hold them.
--
--  No cascade: if anything still hangs on one of them, this stops with an error and drops nothing
--  (the whole pack is one statement). Then tell the coordinator which table it named.
--
--  Check after:
--    select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
--     where n.nspname = 'public' and c.relname in ('activity_log', 'ai_calls', 'client_audit_log', 'client_growth_tasks', 'client_integrations', 'client_notes', 'client_onboarding', 'client_renewals', 'client_reports', 'client_requests', 'content_calendar', 'discovery_intake', 'email_templates', 'file_comments', 'growth_messages', 'growth_quotes', 'health_metrics', 'intake_forms', 'message_templates', 'monitored_sites', 'opportunity_events', 'pi_reports', 'project_surveys', 'raw_ingestions', 'scheduler_runs', 'site_checks', 'studio_documents', 'studio_tasks', 'sync_log');
--    -- expect 0
--
--  Rollback: restore the tables from the newest daily copy that holds them (docs/RUN-SHEET.md,
--  "Restore"). Nothing in the app reads them, so nothing waits on that.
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

select public.presence_ledger_note(576, 'old_tables_dropped');
