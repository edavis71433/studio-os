-- rollback: delete from public.presence_tasks where source = 'milestone';
-- Builder item 810 (round ten, Dec 19 2026): one progress list on a project. The Dec 15 whole-app
-- trace found three on one page: the ten standard steps, the free tasks and the milestones, with
-- "Mark milestone complete" and "Mark complete" in different places. Each row of the one list is
-- now a step (lib/project_checklist.ts progressSteps):
--   - a milestone with steps of its own is their PHASE, done when they are (routes/projects.ts
--     followPhase keeps its status in step, so the client's portal, the customer page and the
--     board read the same thing);
--   - a milestone with NO step of its own (one added by hand on the old Milestones card) becomes
--     one step here, in its own phase: the same title, state, date and who may see it. It then
--     counts in the project's progress like every other step, in the studio's numbers and in the
--     client's portal alike. The milestone itself stays, and follows its one step from now on.
-- Nothing is removed, and it runs once: a milestone that already has a live step is left alone,
-- so running this twice adds nothing. The new steps go after the project's existing ones, in the
-- milestones' own order. A deleted project's milestones are left as they are.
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
