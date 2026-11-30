-- ===========================================================================
--  APPLY PACK - migration 0307  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 520 (the release refuses to go out until production's ledger has 307).
--  It can run before or after APPLY-0305 and APPLY-0306: the kind list is rebuilt from what is
--  there, so neither pack takes away the other's kinds. SAFE TO RE-RUN: a second run finds every
--  kind already there and rebuilds the same list.
--
--  Why: a client's upload ('client_upload') and a client's ticked to-do ('task_done') are written
--  as project events, and that row is the studio's Inbox feed for them, but the kind CHECK never
--  listed either, so both were refused (Nov 29: 8 uploads and 12 ticks, 0 feed rows). The
--  studio's "standard steps added" history line ('checklist_steps_added') was refused the same way.
--  This keeps every kind there and adds the three. It writes no rows: nothing is backfilled.
--
--  Covers: supabase/migrations/0307_client_event_kinds.sql
-- ===========================================================================

do $$
declare
  want text[] := array[
    'project_created', 'status_change', 'task_created', 'task_status_change',
    'milestone_created', 'milestone_completed', 'note', 'client_action',
    'deliverable_added', 'approval_requested', 'approval_decided', 'message',
    'survey_requested', 'survey_submitted', 'support_opened', 'support_message', 'support_resolved',
    'client_reminded', 'client_upload', 'task_done', 'checklist_steps_added'];
  have text[];
begin
  select coalesce(array_agg(distinct m[1]), '{}') into have
    from pg_constraint c
    cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
   where c.conrelid = 'public.presence_project_events'::regclass and c.conname = 'presence_project_events_kind_check';
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.presence_project_events drop constraint if exists presence_project_events_kind_check;
  -- an IN list, which Postgres keeps as ARRAY['kind'::text, …]: one quoted word per kind, so the
  -- next pack that rebuilds this list can read every kind back the same way
  execute format('alter table public.presence_project_events add constraint presence_project_events_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k));
end $$;

-- Verify (expect true, true, true, and every kind there before still there):
select pg_get_constraintdef(oid) like '%''client_upload''%' as allows_client_upload,
       pg_get_constraintdef(oid) like '%''task_done''%' as allows_task_done,
       pg_get_constraintdef(oid) like '%''checklist_steps_added''%' as allows_checklist_steps_added,
       pg_get_constraintdef(oid) as kinds
  from pg_constraint where conrelid = 'public.presence_project_events'::regclass and conname = 'presence_project_events_kind_check';

select public.presence_ledger_note(307, 'client_event_kinds');
