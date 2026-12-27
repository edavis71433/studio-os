-- 0305 — Client reminders count from the day a to-do or questionnaire was put to the client
--        (builder item 437, the full review of Nov 29 2026).
-- APPLY THIS BEFORE DEPLOYING THE FUNCTION. The release waits for 305 in the ledger, and until
-- this lands the daily reminder step reads nothing for to-dos and questionnaires.
--
-- WHY
--   The daily client reminders (lib/client_reminders.ts, item 336) counted a to-do's age from
--   the day the row was made. A studio to-do made weeks ago and put to the client today got the
--   "last reminder" email the next morning. On Nov 23 the first run sent 12 "last reminder"
--   emails about to-dos and questionnaires nobody had sent anyone a week before.
--
-- WHAT CHANGES
--   1. presence_tasks.asked_at and presence_surveys.asked_at: when it was put to the client.
--   2. A trigger on each table stamps it whenever a row becomes something the client is asked
--      for: a to-do that needs the client and is shared with them (made that way, flagged later,
--      reopened or brought back), a questionnaire that is open and shared. Every way in (the
--      routes, a template, the checklist seed, the starter questionnaire) gets the same stamp.
--   3. What is already out gets its stamp once: the latest time the studio flagged the to-do for
--      the client, else the day it was made. On Nov 29 that was 6 to-dos and 6 questionnaires,
--      all reminded on Nov 23. None is reminded again: the reminders now stop 14 days after the
--      ask, and these are older.
--   4. A project's history can record that a reminder went ('client_reminded').
--   5. The partial indexes the daily step reads follow asked_at.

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

-- rollback:
--   alter table public.presence_project_events drop constraint if exists presence_project_events_kind_check;
--   alter table public.presence_project_events add constraint presence_project_events_kind_check check (kind in (
--     'project_created','status_change','task_created','task_status_change','milestone_created','milestone_completed',
--     'note','client_action','deliverable_added','approval_requested','approval_decided','message','survey_requested',
--     'survey_submitted','support_opened','support_message','support_resolved'));   -- delete the client_reminded rows first
--   drop trigger if exists presence_tasks_asked on public.presence_tasks; drop function if exists public.presence_tasks_stamp_asked();
--   drop trigger if exists presence_surveys_asked on public.presence_surveys; drop function if exists public.presence_surveys_stamp_asked();
--   drop index if exists public.presence_tasks_client_asked_idx; drop index if exists public.presence_surveys_client_asked_idx;
--   alter table public.presence_tasks drop column if exists asked_at; alter table public.presence_surveys drop column if exists asked_at;
--   (with the columns gone the daily step reads nothing for to-dos and questionnaires and sends nothing)
--   delete from public.presence_change_ledger where number = 305;   -- takes 0305 out of the change ledger, so the next release stops and asks for it
--   -- Later changes built on this: after its own pack, run 0307's and 0685's again too, in that order. Their numbers stay in the ledger.

select public.presence_ledger_note(305, 'client_asked_at');
