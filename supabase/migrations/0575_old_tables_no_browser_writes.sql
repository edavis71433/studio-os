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

-- 1. The write rules go. Each table's read rule stays as it is.
drop policy if exists activity_log_delete on public.activity_log;
drop policy if exists activity_log_insert on public.activity_log;
drop policy if exists activity_log_update on public.activity_log;
drop policy if exists approvals_update on public.approvals;
drop policy if exists client_onboarding_delete on public.client_onboarding;
drop policy if exists client_onboarding_insert on public.client_onboarding;
drop policy if exists client_onboarding_update on public.client_onboarding;
drop policy if exists clients_delete on public.clients;
drop policy if exists clients_insert on public.clients;
drop policy if exists clients_update on public.clients;
drop policy if exists dp_events_insert on public.dp_events;
drop policy if exists dp_feedback_insert on public.dp_feedback;
drop policy if exists files_delete on public.files;
drop policy if exists files_insert on public.files;
drop policy if exists files_update on public.files;
drop policy if exists intake_forms_delete on public.intake_forms;
drop policy if exists intake_forms_insert on public.intake_forms;
drop policy if exists intake_forms_update on public.intake_forms;
drop policy if exists messages_insert on public.messages;
drop policy if exists notifications_delete on public.notifications;
drop policy if exists notifications_insert on public.notifications;
drop policy if exists notifications_update on public.notifications;
drop policy if exists recommendations_delete on public.recommendations;
drop policy if exists recommendations_insert on public.recommendations;
drop policy if exists recommendations_update on public.recommendations;

-- 2. Five rules allowed everything (read and write) to the same people: each becomes a read-only
--    rule with the same condition, so what can be read doesn't change.
drop policy if exists client_growth_tasks_client_rw on public.client_growth_tasks;
drop policy if exists client_growth_tasks_client_rw_read on public.client_growth_tasks;
create policy client_growth_tasks_client_rw_read on public.client_growth_tasks for select to authenticated using (partnership_id in (select p.id from public.partnerships p join public.contacts ct on ct.id = p.contact_id where lower(ct.email) = lower((select auth.jwt()) ->> 'email')));
drop policy if exists email_templates_staff on public.email_templates;
drop policy if exists email_templates_staff_read on public.email_templates;
create policy email_templates_staff_read on public.email_templates for select to authenticated using (tenant_id in (select public.current_tenant_ids()));
drop policy if exists growth_messages_client_rw on public.growth_messages;
drop policy if exists growth_messages_client_rw_read on public.growth_messages;
create policy growth_messages_client_rw_read on public.growth_messages for select to authenticated using (partnership_id in (select p.id from public.partnerships p join public.contacts ct on ct.id = p.contact_id where lower(ct.email) = lower((select auth.jwt()) ->> 'email')));
drop policy if exists growth_quotes_client_rw on public.growth_quotes;
drop policy if exists growth_quotes_client_rw_read on public.growth_quotes;
create policy growth_quotes_client_rw_read on public.growth_quotes for select to authenticated using (partnership_id in (select p.id from public.partnerships p join public.contacts ct on ct.id = p.contact_id where lower(ct.email) = lower((select auth.jwt()) ->> 'email')));
drop policy if exists growth_tasks_all on public.growth_tasks;
drop policy if exists growth_tasks_all_read on public.growth_tasks;
create policy growth_tasks_all_read on public.growth_tasks for select to authenticated using ((partnership_id in (select p.id from public.partnerships p join public.contacts ct on ct.id = p.contact_id where lower(ct.email) = lower((select auth.jwt()) ->> 'email'))) or tenant_id in (select public.current_tenant_ids()));

-- 3. Signed-out and signed-in people lose every write grant on them. Reads stay; the server's
--    own key (service_role) is untouched.
revoke insert, update, delete, truncate on public.activity_log, public.approvals, public.client_growth_tasks, public.client_onboarding, public.clients, public.dp_events, public.dp_feedback, public.email_templates, public.files, public.growth_messages, public.growth_quotes, public.growth_tasks, public.intake_forms, public.messages, public.notifications, public.recommendations from anon, authenticated;

select public.presence_ledger_note(575, 'old_tables_no_browser_writes');
