-- 0427 — The 15-minute job: one "what is due" read, money chores hourly, housekeeping daily (builder item 502).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 427 in the ledger. Until it lands,
-- the job's one read finds no function and every chore runs every time, exactly as today.
--
-- WHY
--   The Nov 29 review (file 15, finding 11): the 15-minute job ran all its chores every run, about
--   120 database trips to learn there was nothing to do, and the hourly and daily split was written
--   and never switched on.
--
-- WHAT CHANGES
--   presence_chore_runs (new, one row per hourly or daily chore, made on first use): the slot each
--   last finished (a UTC hour, or the day that starts at 16:00 UTC), the slot it is claimed for and
--   since when, whether its last run was clean, and how many runs it has had.
--   presence_chores_claim(slots, lease): the job's one read a run. It claims the chores whose slot
--   hasn't finished and that no other run holds (a claim holds 20 minutes), and returns their names.
--   presence_chore_done(chore, slot, ok): marks a slot done after a clean run, or lets the claim go
--   after a failed one, so the next run tries again.
--   The table has row-level security on and no policy, and only the service role may read, write or
--   call either function, like the change ledger. No cron job changes: the one job stays every 15
--   minutes, and the cadences are kept in the code (ops/chore_cadence.ts).

create table if not exists public.presence_chore_runs (
  chore         text primary key,
  claimed_slot  text,
  claimed_at    timestamptz,
  finished_slot text,
  finished_at   timestamptz,
  last_ok       boolean,
  runs          integer not null default 0
);
alter table public.presence_chore_runs enable row level security;   -- deny-all; the service role passes RLS
revoke all on table public.presence_chore_runs from public, anon, authenticated;
grant select, insert, update on table public.presence_chore_runs to service_role;
comment on table public.presence_chore_runs is
  'Builder item 502: each hourly or daily chore of the 15-minute job, the slot it last finished and the one it is claimed for. presence_chores_claim and presence_chore_done write it; the service role only.';

-- The one read a run makes: given each hourly and daily chore's slot now ({"chore": "slot"}), claim
-- the ones whose slot hasn't finished and that no other run holds, and return their names. A claim
-- holds for p_lease_seconds (at least a minute); after that a run that died has let go of it.
create or replace function public.presence_chores_claim(p_slots jsonb, p_lease_seconds int default 1200)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claimed text[];
begin
  insert into public.presence_chore_runs (chore)
  select s.key from jsonb_each_text(coalesce(p_slots, '{}'::jsonb)) as s
  on conflict (chore) do nothing;
  with want as (
    select s.key as chore, s.value as slot from jsonb_each_text(coalesce(p_slots, '{}'::jsonb)) as s
  ), took as (
    update public.presence_chore_runs r
       set claimed_slot = w.slot, claimed_at = now()
      from want w
     where r.chore = w.chore
       and r.finished_slot is distinct from w.slot
       and (r.claimed_slot is distinct from w.slot
            or r.claimed_at is null
            or r.claimed_at < now() - make_interval(secs => greatest(60, coalesce(p_lease_seconds, 1200))))
    returning r.chore
  )
  select coalesce(array_agg(t.chore order by t.chore), '{}'::text[]) into v_claimed from took t;
  return v_claimed;
end;
$$;
revoke all on function public.presence_chores_claim(jsonb, int) from public, anon, authenticated;
grant execute on function public.presence_chores_claim(jsonb, int) to service_role;

-- After a claimed chore ran: clean, its slot is done; not clean, the claim is let go, so the next run
-- tries it again. Only the run holding the claim for that slot changes anything.
create or replace function public.presence_chore_done(p_chore text, p_slot text, p_ok boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.presence_chore_runs
     set finished_slot = case when p_ok then p_slot else finished_slot end,
         finished_at   = case when p_ok then now() else finished_at end,
         last_ok       = p_ok,
         runs          = runs + 1,
         claimed_slot  = case when p_ok then claimed_slot else null end,
         claimed_at    = case when p_ok then claimed_at else null end
   where chore = p_chore and claimed_slot = p_slot;
$$;
revoke all on function public.presence_chore_done(text, text, boolean) from public, anon, authenticated;
grant execute on function public.presence_chore_done(text, text, boolean) to service_role;

-- rollback: drop function if exists public.presence_chore_done(text, text, boolean);
--   drop function if exists public.presence_chores_claim(jsonb, int); drop table if exists public.presence_chore_runs;
--   the job then finds no function and runs every chore every time, as before.
--   delete from public.presence_change_ledger where number = 427;   -- takes 0427 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(427, 'chore_cadence');
