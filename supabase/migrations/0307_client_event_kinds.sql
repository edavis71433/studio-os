-- 0307 — A client's upload and a client's ticked to-do reach the studio's Inbox (builder item 520,
--        found Nov 29 2026 while building item 437).
-- APPLY THIS BEFORE (OR WITH) THE RELEASE. The release waits for 307 in the ledger. No code changes
-- with it: the code has written these events all along, and the database refused them.
--
-- WHY
--   The client door (routes/client_delivery.ts clientEvent) writes a project event when a client
--   uploads a file ('client_upload') or ticks their to-do ('task_done'). That row IS the studio's
--   Inbox feed for it (routes/workspace.ts reads both kinds into the client's conversation row).
--   presence_project_events' kind CHECK never listed either kind, so both inserts were refused,
--   retried and logged as "LOST an Inbox feed row". On production on Nov 29: 8 client uploads and
--   12 client to-dos ticked, 0 feed rows. The upload's email to the studio still went.
--   The studio's own "standard steps added" history line ('checklist_steps_added',
--   routes/projects.ts) was refused the same way, so it is allowed too.
--
-- WHAT CHANGES
--   The kind CHECK keeps every kind it has and adds these. It is rebuilt from what is there now,
--   never from a fixed list, so this pack and 0305 (which adds 'client_reminded') can run in
--   either order and neither takes away the other's kinds.
--
-- NOT DONE
--   No backfill. The 8 uploads and 12 ticks are not written in after the fact: as new rows they
--   would show in the studio's Inbox as activity waiting on it, weeks late.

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

-- rollback: put back the kind list as it was before (0305's, or the 17 kinds production had on
--   Nov 29), after deleting any rows of the three kinds; the client door then loses those rows again.
--   delete from public.presence_change_ledger where number = 307;   -- takes 0307 out of the change ledger, so the next release stops and asks for it
--   -- A later change built on this: after its own pack, run 0685's again too. Its number stays in the ledger.

select public.presence_ledger_note(307, 'client_event_kinds');
