-- 0576: the old tables nothing reads are dropped (builder item 693)
--
-- Review Dec 13 (report 23 finding 7). These tables have no reference in any server function, page,
-- script or test (checked Dec 13), their newest rows are from July, and every daily copy and every
-- restore still carries them, while "erase" and "close this account" skip them. Each daily copy up to
-- Dec 13 holds their rows, if one is ever wanted back.
--
-- Nine more old tables stay for now, each for a reason read on production Dec 13:
--   growth_tasks, partnership_goals, monthly_reviews and work_log: the old admin-growth.html page
--     still names work_log, and a view (v_partnership_overview) and a link (work_log.task_id) hang on
--     the others; they go with that page, when Eric says it is no longer used (builder item 769);
--   dp_events and dp_feedback: fourteen dp_* views are built on them;
--   presence_regions: presence_sites.region_id links to it;
--   presence_notes and presence_ai_usage_events: commerce/erase.ts still names them.
-- 0575 already took every browser write away from the ones that had any.
--
-- No cascade: a view or a link this list missed stops the drop with an error, and nothing else goes.
-- The one function that wrote to one of them, ai_log() (0013), goes after the tables.
-- tests/presence/old_tables_locked_693_test.mjs checks no code names these tables.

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
