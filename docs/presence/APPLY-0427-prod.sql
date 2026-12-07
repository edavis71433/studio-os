-- ===========================================================================
--  APPLY PACK - migration 0427  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 502 (the release refuses to go out until production's ledger has 427).
--  SAFE TO RE-RUN: the table is made only if it isn't there, and the two functions are replaced
--  with the same text. It touches no other pack's tables or columns, so it can run before or after
--  the other packs of the Dec 6 wave. If a lower number is merged after this one, the release gate
--  (which reads the newest number) can't see it, so run that pack by hand before its release.
--
--  Why: the 15-minute job ran all its 51 chores every run, about 120 database trips to learn there
--  was nothing to do. Now it reads once which hourly and daily chores are due, claims them, and
--  skips the rest; the money chores run once an hour and housekeeping once a day (from 8 am
--  Pacific). Until this runs, every chore runs every time, as before. No cron job changes.
--  Lock: a new table and two new functions; nothing existing is locked or rewritten.
--  No grants to signed-in people: service role only, like the change ledger.
--
--  Covers: supabase/migrations/0427_chore_cadence.sql
-- ===========================================================================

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

-- The check: the table with row security and no open grants, and both functions callable only by the service role.
select (select relrowsecurity from pg_class where oid = 'public.presence_chore_runs'::regclass) as row_security,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'presence_chore_runs' and grantee in ('anon', 'authenticated')) as open_grants,
       has_function_privilege('anon', 'public.presence_chores_claim(jsonb, int)', 'execute') as anon_can_claim,
       has_function_privilege('authenticated', 'public.presence_chore_done(text, text, boolean)', 'execute') as signed_in_can_finish;

select public.presence_ledger_note(427, 'chore_cadence');
