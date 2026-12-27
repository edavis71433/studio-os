-- ===========================================================================
--  APPLY PACK - migration 0637  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), just BEFORE the deploy.yml
--  run that ships round ten's projects work, builder item 810 (the release refuses to go out
--  until the change ledger has 637). Safe to re-run: a milestone that already has a step of its
--  own, or whose step from an earlier run was removed since, is left alone.
--
--  What it does: one progress list on a project. A milestone with no step of its own (one added
--  by hand on the old Milestones card) becomes one step, in its own phase, with the same title,
--  date and state, after the project's existing steps. The step is the studio's and hidden from
--  the client, so nothing in any client's portal changes: the milestone stays on their path as it
--  was, and their task list and progress numbers don't move. Adds rows to presence_tasks only;
--  changes and removes nothing.
--
--  Why: the Dec 15 whole-app trace found three progress lists on a project page (the ten
--  standard steps, the tasks, the milestones). The page now draws one.
--
--  If the deploy went first: nothing breaks. The page still shows such a milestone as a step,
--  ticked as the milestone it is; only the studio's own progress count leaves it out until this runs.
--
--  To look first (read only):
--    1. Phases whose status disagrees with their steps (a milestone with steps, marked complete with
--       a step still open, or open with every step done). This pack leaves them as they are; the
--       new page completes an open one when one of its steps is next ticked done, and never
--       reopens a completed one:
--    select count(*) filter (where m.status = 'complete' and s.open > 0) as complete_with_open_steps,
--           count(*) filter (where m.status = 'open' and s.open = 0) as open_with_every_step_done
--      from public.presence_milestones m
--      join public.presence_projects p on p.id = m.project_id and p.deleted_at is null
--      join (select milestone_id, count(*) filter (where status <> 'done') as open
--              from public.presence_tasks where deleted_at is null and milestone_id is not null
--             group by milestone_id) s on s.milestone_id = m.id
--     where m.deleted_at is null;
--    2. How many steps it will add:
--    select count(*) from public.presence_milestones m
--      join public.presence_projects p on p.id = m.project_id and p.deleted_at is null
--     where m.deleted_at is null
--       and not exists (select 1 from public.presence_tasks t where t.milestone_id = m.id and (t.deleted_at is null or t.source = 'milestone'));
--
--  Rollback (only if ever needed):
--    delete from public.presence_tasks where source = 'milestone';
--    delete from public.presence_change_ledger where number = 637;   -- takes 0637 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0637_one_progress_list.sql
-- ===========================================================================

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
