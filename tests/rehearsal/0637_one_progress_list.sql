-- ── APPLY-0637 on real rows (builder item 810; review of PR 716, S6) ──────────────────────────
-- scripts/rehearse-changes.sh runs the part above the marker line, then the pack twice, then the part
-- below it, on the scratch database. Made-up rows only; they stay in that throwaway database (a pack numbered
-- after this one would find a studio with no website and three projects, which changes nothing it does).
-- One studio, one project: two milestones with no step of their own (one open and dated, one complete),
-- a phase with a step of its own, a milestone whose step from an earlier run was removed since, a
-- removed milestone, and a milestone in a removed project. The project already holds steps up to 60.
-- every client row points at the DDS tenant and its agency (the walls seed, tests/isolation/scratch_seed.mjs, adds the same)
insert into public.tenants (id, name, slug) values ('00000000-0000-0000-0000-000000000001', 'Davis Digital Studio (scratch)', 'dds-scratch') on conflict (id) do nothing;
insert into public.agencies (id, slug, name) values ('00000000-0000-0000-0000-000000000001', 'dds-scratch', 'Davis Digital Studio (scratch)') on conflict (id) do nothing;
insert into public.clients (id, name, email) values ('86370000-0000-4000-8000-000000000001', 'Rehearsal 0637', 'rehearsal-0637@example.com');
insert into public.presence_sites (id, client_id) values ('86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000001');
insert into public.presence_projects (id, site_id, name) values
  ('86370000-0000-4000-8000-000000000003', '86370000-0000-4000-8000-000000000002', 'Rehearsal project'),
  ('86370000-0000-4000-8000-000000000004', '86370000-0000-4000-8000-000000000002', 'Removed project');
update public.presence_projects set deleted_at = now() where id = '86370000-0000-4000-8000-000000000004';
insert into public.presence_milestones (id, site_id, project_id, title, status, due_date, sort_order, client_visible, completed_at) values
  ('86370000-0000-4000-8000-000000000020', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000003', 'Logo approved', 'open', '2026-12-30', 10, true, null),
  ('86370000-0000-4000-8000-000000000021', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000003', 'Kickoff call held', 'complete', null, 0, true, '2026-12-01T00:00:00Z'),
  ('86370000-0000-4000-8000-000000000022', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000003', 'Design and build', 'open', null, 20, true, null),
  ('86370000-0000-4000-8000-000000000023', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000003', 'Old milestone', 'open', null, 30, true, null),
  ('86370000-0000-4000-8000-000000000024', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000003', 'Removed milestone', 'open', null, 40, true, null),
  ('86370000-0000-4000-8000-000000000025', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000004', 'In a removed project', 'open', null, 0, true, null);
update public.presence_milestones set deleted_at = now() where id = '86370000-0000-4000-8000-000000000024';
insert into public.presence_tasks (id, site_id, project_id, milestone_id, title, status, sort_order, source, deleted_at) values
  ('86370000-0000-4000-8000-000000000010', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000003', null, 'Agreement signed', 'done', 30, 'manual', null),
  ('86370000-0000-4000-8000-000000000011', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000003', null, 'First draft', 'todo', 50, 'manual', null),
  ('86370000-0000-4000-8000-000000000012', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000003', '86370000-0000-4000-8000-000000000022', 'Home page', 'todo', 60, 'manual', null),
  ('86370000-0000-4000-8000-000000000013', '86370000-0000-4000-8000-000000000002', '86370000-0000-4000-8000-000000000003', '86370000-0000-4000-8000-000000000023', 'Old milestone', 'todo', 70, 'milestone', now());
-- the pack runs here
do $$
declare
  n int;
  logo record;
  kick record;
begin
  -- one step each for the two milestones with none, though the pack ran twice
  select count(*) into n from public.presence_tasks where milestone_id = '86370000-0000-4000-8000-000000000020' and deleted_at is null;
  if n <> 1 then raise exception '0637: "Logo approved" has % steps after two runs, not 1', n; end if;
  select count(*) into n from public.presence_tasks where milestone_id = '86370000-0000-4000-8000-000000000021' and deleted_at is null;
  if n <> 1 then raise exception '0637: "Kickoff call held" has % steps after two runs, not 1', n; end if;
  select count(*) into n from public.presence_tasks where project_id = '86370000-0000-4000-8000-000000000003' and source = 'milestone' and deleted_at is null;
  if n <> 2 then raise exception '0637: the project has % new steps, not 2', n; end if;
  -- each keeps its milestone's title, date and state, is the studio's and hidden from the client, and comes
  -- after the project's own steps (up to 60), in the milestones' order
  select * into logo from public.presence_tasks where milestone_id = '86370000-0000-4000-8000-000000000020' and deleted_at is null;
  select * into kick from public.presence_tasks where milestone_id = '86370000-0000-4000-8000-000000000021' and deleted_at is null;
  if logo.title <> 'Logo approved' or logo.due_date is distinct from '2026-12-30'::date or logo.status <> 'todo' or logo.completed_at is not null then
    raise exception '0637: "Logo approved" became % / % / % / %', logo.title, logo.due_date, logo.status, logo.completed_at;
  end if;
  if kick.status <> 'done' or kick.completed_at is distinct from '2026-12-01T00:00:00Z'::timestamptz then
    raise exception '0637: the complete milestone''s step is % (done at %), not done on Dec 1', kick.status, kick.completed_at;
  end if;
  if logo.client_visible or kick.client_visible or logo.client_action_required or kick.client_action_required then
    raise exception '0637: a new step shows to the client or asks them for something';
  end if;
  if kick.sort_order <= 60 or logo.sort_order <= kick.sort_order then
    raise exception '0637: the new steps sit at % and %, not after the project''s own steps (60) in the milestones'' order', kick.sort_order, logo.sort_order;
  end if;
  -- a phase keeps only its own steps; a step removed since an earlier run isn't put back; removed rows get none
  select count(*) into n from public.presence_tasks where milestone_id = '86370000-0000-4000-8000-000000000022';
  if n <> 1 then raise exception '0637: the phase "Design and build" has % steps, not its own 1', n; end if;
  select count(*) into n from public.presence_tasks where milestone_id = '86370000-0000-4000-8000-000000000023' and deleted_at is null;
  if n <> 0 then raise exception '0637: a step removed since an earlier run came back (% live)', n; end if;
  select count(*) into n from public.presence_tasks where milestone_id in ('86370000-0000-4000-8000-000000000024', '86370000-0000-4000-8000-000000000025');
  if n <> 0 then raise exception '0637: a removed milestone, or one in a removed project, got % steps', n; end if;
  -- the milestones themselves are untouched
  select count(*) into n from public.presence_milestones where project_id = '86370000-0000-4000-8000-000000000003' and status = 'complete';
  if n <> 1 then raise exception '0637: % milestones are complete now, not the 1 that was', n; end if;
end $$;
