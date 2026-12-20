-- ===========================================================================
--  APPLY PACK - migration 0637  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round ten's projects work, builder item 810 (the release refuses to go out
--  until the change ledger has 637). Safe to re-run: a milestone that already has a step of
--  its own is left alone, so a second run adds nothing.
--
--  What it does: one progress list on a project. A milestone with no step of its own (one
--  added by hand on the old Milestones card) becomes one step, in its own phase, with the
--  same title, state, date and who may see it, after the project's existing steps. The
--  milestone itself stays, and from now on follows its step. Adds rows to presence_tasks
--  only; changes and removes nothing.
--
--  Why: the Dec 15 whole-app trace found three progress lists on a project page (the ten
--  standard steps, the tasks, the milestones). The page now draws one, and a step that was a
--  milestone counts in the project's progress for the studio and in the client's portal alike.
--
--  If the deploy went first: nothing breaks. The page still shows such a milestone as a step,
--  ticked as the milestone it is; only its progress counts leave it out until this runs.
--
--  To look first (read only), how many steps it will add:
--    select count(*) from public.presence_milestones m
--      join public.presence_projects p on p.id = m.project_id and p.deleted_at is null
--     where m.deleted_at is null
--       and not exists (select 1 from public.presence_tasks t where t.milestone_id = m.id and t.deleted_at is null);
--
--  Rollback (only if ever needed):
--    delete from public.presence_tasks where source = 'milestone';
--
--  Covers: supabase/migrations/0637_one_progress_list.sql
-- ===========================================================================

insert into public.presence_tasks
  (site_id, project_id, milestone_id, title, detail, status, priority, client_visible, client_action_required, due_date, sort_order, source, completed_at)
select m.site_id, m.project_id, m.id, m.title, '',
       case when m.status = 'complete' then 'done' else 'todo' end,
       'normal', m.client_visible, false, m.due_date,
       coalesce((select max(t.sort_order) from public.presence_tasks t where t.project_id = m.project_id and t.deleted_at is null), 0)
         + row_number() over (partition by m.project_id order by m.sort_order, m.created_at, m.id)::integer,
       'milestone',
       case when m.status = 'complete' then coalesce(m.completed_at, m.updated_at) else null end
from public.presence_milestones m
join public.presence_projects p on p.id = m.project_id and p.deleted_at is null
where m.deleted_at is null
  and not exists (select 1 from public.presence_tasks t where t.milestone_id = m.id and t.deleted_at is null);

select public.presence_ledger_note(637, 'one_progress_list');
