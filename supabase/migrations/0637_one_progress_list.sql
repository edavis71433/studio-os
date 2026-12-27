-- rollback: delete from public.presence_tasks where source = 'milestone';
--   delete from public.presence_change_ledger where number = 637;   -- takes 0637 out of the change ledger, so the next release stops and asks for it
-- Builder item 810 (round ten, Dec 19 2026): one progress list on a project. The Dec 15 whole-app
-- trace found three on one page: the ten standard steps, the free tasks and the milestones, with
-- "Mark milestone complete" and "Mark complete" in different places. Each row of the one list is
-- now a step (lib/project_steps.ts progressSteps):
--   - a milestone with steps of its own is their PHASE; the last of them done completes it
--     (routes/projects.ts followPhase), so the client's portal, the customer page and the board
--     read the same thing. A tick never reopens a phase (review of PR 716, S2);
--   - a milestone with NO step of its own (one added by hand on the old Milestones card) becomes
--     one step here, in its own phase: the same title, date and state, after the project's
--     existing steps, in the milestones' own order. It is the studio's step and hidden from the
--     client (review of PR 716, S4): their portal doesn't change, the milestone stays on their path
--     as it was and follows its step from now on, and their task list and progress don't move.
-- Nothing is removed, and it runs once: a milestone that already has a live step, or whose step
-- from an earlier run was removed since, is left alone, so running this again adds nothing. A
-- deleted project's milestones are left as they are. tests/rehearsal/0637_one_progress_list.sql
-- runs the pack on seeded rows on the scratch database and checks each of these.
insert into public.presence_tasks
  (site_id, project_id, milestone_id, title, detail, status, priority, client_visible, client_action_required, due_date, sort_order, source, completed_at)
select m.site_id, m.project_id, m.id, m.title, '',
       case when m.status = 'complete' then 'done' else 'todo' end,
       'normal', false, false, m.due_date,
       coalesce((select max(t.sort_order) from public.presence_tasks t where t.project_id = m.project_id and t.deleted_at is null), 0)
         + row_number() over (partition by m.project_id order by m.sort_order, m.created_at, m.id)::integer,
       'milestone',
       case when m.status = 'complete' then coalesce(m.completed_at, m.updated_at) else null end
from public.presence_milestones m
join public.presence_projects p on p.id = m.project_id and p.deleted_at is null
where m.deleted_at is null
  and not exists (select 1 from public.presence_tasks t where t.milestone_id = m.id and (t.deleted_at is null or t.source = 'milestone'));

select public.presence_ledger_note(637, 'one_progress_list');
