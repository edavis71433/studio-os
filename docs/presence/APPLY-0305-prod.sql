-- ===========================================================================
--  APPLY PACK - migration 0305  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), AFTER every pack up to
--  0304 that has run, and BEFORE the deploy.yml run that ships builder item 437 (the release
--  refuses to go out until production's ledger has 305). SAFE TO RE-RUN: the columns, triggers
--  and indexes are made only once, the one-time stamp fills only rows still without one, and
--  the kind list is rebuilt from what is there (it keeps every kind, so it can run before or
--  after APPLY-0307).
--
--  Why: client reminders counted a to-do's age from the day it was made, not the day it was
--  put to the client, so an old studio to-do flagged for the client today got the "last
--  reminder" the next morning (12 such emails went on Nov 23). This adds asked_at to to-dos and
--  questionnaires, stamps it in the database whenever one is put to the client, stamps what is
--  out now once, and lets a project's history say "Reminder sent". Expect on Nov 29: 6 to-dos
--  and 6 questionnaires stamped; none of them is reminded again.
--
--  Covers: supabase/migrations/0305_client_asked_at.sql
-- ===========================================================================

alter table public.presence_tasks add column if not exists asked_at timestamptz;
alter table public.presence_surveys add column if not exists asked_at timestamptz;
comment on column public.presence_tasks.asked_at is
  'Item 437: when this to-do was last put to the client (needs the client, shared, open). The client reminders count from it. Stamped by presence_tasks_asked.';
comment on column public.presence_surveys.asked_at is
  'Item 437: when this questionnaire was last put to the client (open and shared). The client reminders count from it. Stamped by presence_surveys_asked.';

create or replace function public.presence_tasks_stamp_asked() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.client_action_required is true and new.client_visible is true and new.deleted_at is null
     and new.status in ('todo', 'in_progress', 'blocked') then
    if tg_op = 'INSERT' then
      new.asked_at := coalesce(new.asked_at, now());
    elsif not (old.client_action_required is true and old.client_visible is true and old.deleted_at is null
               and old.status in ('todo', 'in_progress', 'blocked')) then
      new.asked_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists presence_tasks_asked on public.presence_tasks;
create trigger presence_tasks_asked before insert or update of client_action_required, client_visible, status, deleted_at
  on public.presence_tasks for each row execute function public.presence_tasks_stamp_asked();
revoke all on function public.presence_tasks_stamp_asked() from public, anon, authenticated;   -- a trigger's own; nobody calls it

create or replace function public.presence_surveys_stamp_asked() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.client_visible is true and new.status = 'active' and new.deleted_at is null then
    if tg_op = 'INSERT' then
      new.asked_at := coalesce(new.asked_at, now());
    elsif not (old.client_visible is true and old.status = 'active' and old.deleted_at is null) then
      new.asked_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists presence_surveys_asked on public.presence_surveys;
create trigger presence_surveys_asked before insert or update of client_visible, status, deleted_at
  on public.presence_surveys for each row execute function public.presence_surveys_stamp_asked();
revoke all on function public.presence_surveys_stamp_asked() from public, anon, authenticated;   -- a trigger's own; nobody calls it

-- what is already out: the latest time the studio flagged the to-do for the client, else the day it was made
update public.presence_tasks t
   set asked_at = greatest(t.created_at, coalesce((
         select max(e.created_at) from public.presence_project_events e
          where e.project_id = t.project_id and e.site_id = t.site_id and e.kind = 'client_action'
            and e.detail->>'task_id' = t.id::text), t.created_at))
 where t.asked_at is null and t.client_action_required is true and t.client_visible is true
   and t.deleted_at is null and t.status in ('todo', 'in_progress', 'blocked');
update public.presence_surveys s
   set asked_at = s.created_at
 where s.asked_at is null and s.client_visible is true and s.status = 'active' and s.deleted_at is null;

-- the daily step reads what is open, by when it was asked
drop index if exists public.presence_tasks_client_remind_idx;
drop index if exists public.presence_surveys_client_remind_idx;
create index if not exists presence_tasks_client_asked_idx on public.presence_tasks (asked_at)
  where client_action_required = true and client_visible = true and deleted_at is null and status in ('todo', 'in_progress', 'blocked');
create index if not exists presence_surveys_client_asked_idx on public.presence_surveys (asked_at)
  where status = 'active' and client_visible = true and deleted_at is null;

-- a project's history may say a reminder went: every kind it already had, and 'client_reminded'.
-- The list is rebuilt from what is there now, never from a fixed list, so this pack and 0307
-- (builder item 520, which adds the client's upload and ticked to-do) can run in either order and
-- neither takes away the other's kinds.
do $$
declare
  want text[] := array[
    'project_created', 'status_change', 'task_created', 'task_status_change',
    'milestone_created', 'milestone_completed', 'note', 'client_action',
    'deliverable_added', 'approval_requested', 'approval_decided', 'message',
    'survey_requested', 'survey_submitted', 'support_opened', 'support_message', 'support_resolved',
    'client_reminded'];
  have text[];
begin
  select coalesce(array_agg(distinct m[1]), '{}') into have
    from pg_constraint c
    cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
   where c.conrelid = 'public.presence_project_events'::regclass and c.conname = 'presence_project_events_kind_check';
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.presence_project_events drop constraint if exists presence_project_events_kind_check;
  -- an IN list, which Postgres keeps as ARRAY['kind'::text, ...]: one quoted word per kind, so the
  -- next pack that rebuilds this list can read every kind back the same way
  execute format('alter table public.presence_project_events add constraint presence_project_events_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k));
end $$;

-- Verify (expect tasks 6 and surveys 6 on Nov 29, and 0 open asks without a stamp):
select 'tasks' as what, count(*) filter (where asked_at is not null) as stamped,
       count(*) filter (where asked_at is null) as open_without_stamp
  from public.presence_tasks
 where client_action_required and client_visible and deleted_at is null and status in ('todo', 'in_progress', 'blocked')
union all
select 'surveys', count(*) filter (where asked_at is not null), count(*) filter (where asked_at is null)
  from public.presence_surveys
 where client_visible and status = 'active' and deleted_at is null;

select public.presence_ledger_note(305, 'client_asked_at');
