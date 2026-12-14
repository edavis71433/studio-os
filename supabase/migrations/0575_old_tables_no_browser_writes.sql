-- 0575: the old portal tables take no writes from a browser (builder item 693)
--
-- Review Dec 13 (report 07 finding 12, report 23 finding 7). Sixteen tables from the first portal
-- still let anyone signed in, and for seven of them anyone at all, write straight into the database
-- around the server: a client matched by email could add, change or delete rows in files, change
-- approvals, add messages, write notifications, onboarding, intake forms, the activity log and
-- the growth tables; any signed-in person could add to dp_events and dp_feedback; staff could
-- write clients and recommendations around the server's checks. Not a leak between studios: each
-- rule is tied to the caller's own client or tenant. The newest row in most is from July.
--
-- No page and no server function writes to these tables with a person's own sign-in (checked Dec
-- 13: pages use the server's routes only; the servers use their own key, which this leaves alone).
-- The walls suite (tests/isolation/isolation_test.ts) already expects these writes to be refused.
-- Read access is unchanged. tests/isolation/db_rules_test.mjs checks the grants on a scratch
-- database; tests/presence/old_tables_locked_693_test.mjs holds this file and its pack equal.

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
