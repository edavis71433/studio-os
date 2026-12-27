-- ===========================================================================
--  APPLY PACK - migration 0575  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships round nine's tests and database fixes (the release refuses to go out until the
--  change ledger has 575). IDEMPOTENT (each rule is dropped before it is made; a revoke of a grant
--  that is gone is a no-op), safe to re-run. No row changes.
--
--  Why: review 07 finding 12 and 23 finding 7 (builder item 693). Sixteen old portal tables still
--  let a signed-in person (and for seven, a signed-out one) write straight into the database. This
--  takes the write rules and grants away; reads stay exactly as they are.
--
--  Before: read on production Dec 13, select only. No page or server function writes to these
--  tables with a person's sign-in, so nothing the app does loses access.
--
--  Check after:
--    select table_name, grantee, privilege_type from information_schema.role_table_grants
--     where table_schema = 'public' and grantee in ('anon','authenticated')
--       and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE')
--       and table_name in ('activity_log', 'approvals', 'client_growth_tasks', 'client_onboarding', 'clients', 'dp_events', 'dp_feedback', 'email_templates', 'files', 'growth_messages', 'growth_quotes', 'growth_tasks', 'intake_forms', 'messages', 'notifications', 'recommendations');
--    -- expect no rows
--
--  Rollback (only if ever needed): grant insert, update, delete on the table back to authenticated
--  and re-create its old rule from supabase/migrations (the rules are in the early migrations).
--    delete from public.presence_change_ledger where number = 575;   -- takes 0575 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0575_old_tables_no_browser_writes.sql
-- ===========================================================================

-- Each table's statements run only while the table is there: 0576 drops some of these old tables,
-- and a pack must run cleanly again on a database that already has every change.
-- 1. The write rules go; each table's read rule stays as it is. Five rules allowed everything
--    (read and write) to the same people: each becomes a read-only rule with the same condition.
-- 2. Signed-out and signed-in people lose every write grant. Reads stay; the server's own key
--    (service_role) is untouched.
do $$
begin
  if to_regclass('public.activity_log') is not null then
    drop policy if exists activity_log_delete on public.activity_log;
    drop policy if exists activity_log_insert on public.activity_log;
    drop policy if exists activity_log_update on public.activity_log;
    revoke insert, update, delete, truncate on public.activity_log from anon, authenticated;
  end if;
  if to_regclass('public.approvals') is not null then
    drop policy if exists approvals_update on public.approvals;
    revoke insert, update, delete, truncate on public.approvals from anon, authenticated;
  end if;
  if to_regclass('public.client_growth_tasks') is not null then
    drop policy if exists client_growth_tasks_client_rw on public.client_growth_tasks;
    drop policy if exists client_growth_tasks_client_rw_read on public.client_growth_tasks;
    create policy client_growth_tasks_client_rw_read on public.client_growth_tasks for select to authenticated using (partnership_id in (select p.id from public.partnerships p join public.contacts ct on ct.id = p.contact_id where lower(ct.email) = lower((select auth.jwt()) ->> 'email')));
    revoke insert, update, delete, truncate on public.client_growth_tasks from anon, authenticated;
  end if;
  if to_regclass('public.client_onboarding') is not null then
    drop policy if exists client_onboarding_delete on public.client_onboarding;
    drop policy if exists client_onboarding_insert on public.client_onboarding;
    drop policy if exists client_onboarding_update on public.client_onboarding;
    revoke insert, update, delete, truncate on public.client_onboarding from anon, authenticated;
  end if;
  if to_regclass('public.clients') is not null then
    drop policy if exists clients_delete on public.clients;
    drop policy if exists clients_insert on public.clients;
    drop policy if exists clients_update on public.clients;
    revoke insert, update, delete, truncate on public.clients from anon, authenticated;
  end if;
  if to_regclass('public.dp_events') is not null then
    drop policy if exists dp_events_insert on public.dp_events;
    revoke insert, update, delete, truncate on public.dp_events from anon, authenticated;
  end if;
  if to_regclass('public.dp_feedback') is not null then
    drop policy if exists dp_feedback_insert on public.dp_feedback;
    revoke insert, update, delete, truncate on public.dp_feedback from anon, authenticated;
  end if;
  if to_regclass('public.email_templates') is not null then
    drop policy if exists email_templates_staff on public.email_templates;
    drop policy if exists email_templates_staff_read on public.email_templates;
    create policy email_templates_staff_read on public.email_templates for select to authenticated using (tenant_id in (select public.current_tenant_ids()));
    revoke insert, update, delete, truncate on public.email_templates from anon, authenticated;
  end if;
  if to_regclass('public.files') is not null then
    drop policy if exists files_delete on public.files;
    drop policy if exists files_insert on public.files;
    drop policy if exists files_update on public.files;
    revoke insert, update, delete, truncate on public.files from anon, authenticated;
  end if;
  if to_regclass('public.growth_messages') is not null then
    drop policy if exists growth_messages_client_rw on public.growth_messages;
    drop policy if exists growth_messages_client_rw_read on public.growth_messages;
    create policy growth_messages_client_rw_read on public.growth_messages for select to authenticated using (partnership_id in (select p.id from public.partnerships p join public.contacts ct on ct.id = p.contact_id where lower(ct.email) = lower((select auth.jwt()) ->> 'email')));
    revoke insert, update, delete, truncate on public.growth_messages from anon, authenticated;
  end if;
  if to_regclass('public.growth_quotes') is not null then
    drop policy if exists growth_quotes_client_rw on public.growth_quotes;
    drop policy if exists growth_quotes_client_rw_read on public.growth_quotes;
    create policy growth_quotes_client_rw_read on public.growth_quotes for select to authenticated using (partnership_id in (select p.id from public.partnerships p join public.contacts ct on ct.id = p.contact_id where lower(ct.email) = lower((select auth.jwt()) ->> 'email')));
    revoke insert, update, delete, truncate on public.growth_quotes from anon, authenticated;
  end if;
  if to_regclass('public.growth_tasks') is not null then
    drop policy if exists growth_tasks_all on public.growth_tasks;
    drop policy if exists growth_tasks_all_read on public.growth_tasks;
    create policy growth_tasks_all_read on public.growth_tasks for select to authenticated using ((partnership_id in (select p.id from public.partnerships p join public.contacts ct on ct.id = p.contact_id where lower(ct.email) = lower((select auth.jwt()) ->> 'email'))) or tenant_id in (select public.current_tenant_ids()));
    revoke insert, update, delete, truncate on public.growth_tasks from anon, authenticated;
  end if;
  if to_regclass('public.intake_forms') is not null then
    drop policy if exists intake_forms_delete on public.intake_forms;
    drop policy if exists intake_forms_insert on public.intake_forms;
    drop policy if exists intake_forms_update on public.intake_forms;
    revoke insert, update, delete, truncate on public.intake_forms from anon, authenticated;
  end if;
  if to_regclass('public.messages') is not null then
    drop policy if exists messages_insert on public.messages;
    revoke insert, update, delete, truncate on public.messages from anon, authenticated;
  end if;
  if to_regclass('public.notifications') is not null then
    drop policy if exists notifications_delete on public.notifications;
    drop policy if exists notifications_insert on public.notifications;
    drop policy if exists notifications_update on public.notifications;
    revoke insert, update, delete, truncate on public.notifications from anon, authenticated;
  end if;
  if to_regclass('public.recommendations') is not null then
    drop policy if exists recommendations_delete on public.recommendations;
    drop policy if exists recommendations_insert on public.recommendations;
    drop policy if exists recommendations_update on public.recommendations;
    revoke insert, update, delete, truncate on public.recommendations from anon, authenticated;
  end if;
end $$;

select public.presence_ledger_note(575, 'old_tables_no_browser_writes');
