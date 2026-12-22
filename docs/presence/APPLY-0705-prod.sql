-- ===========================================================================
--  APPLY PACK - migration 0705  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 905 (the release refuses to go out until
--  the change ledger has 705). IDEMPOTENT, safe to re-run.
--  Adds two words to the list of kinds a notice may be. No row changes.
--
--  Why: builder item 905. The server tells the owner when an update didn't go out (no
--  mailing address for its foot, or its time had passed long ago), and when the emails
--  about their to-dos couldn't be sent. The database refused both, so nobody was told.
--
--  If the deploy went first: both would go on being refused, as today; nothing else
--  changes. The release gate stops that order.
--
--  Rollback (only if ever needed). PUT THE OLD SERVER BACK FIRST: on GitHub, Actions,
--  run "Rollback Functions" (rollback.yml) with the commit of the release before builder
--  item 905 and rollback-production typed, as docs/RUN-SHEET.md, "Undo a release", says.
--  Check it is live, and only then run this. The old server writes the same two notices,
--  so the undo is one step: it takes the list off, deletes the notices of these two
--  kinds, and puts the list back without them. Every other kind and notice stays:
--    do $$ declare have text[]; begin
--      select array_agg(distinct m[1]) into have from pg_constraint c
--        cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m
--       where c.conrelid = 'public.presence_plan_notices'::regclass and c.conname = 'presence_plan_notices_kind_check';
--      if have is null then raise exception 'the list of kinds was not found, so nothing was changed'; end if;
--      alter table public.presence_plan_notices drop constraint presence_plan_notices_kind_check;
--      delete from public.presence_plan_notices where kind in ('update_held', 'reminder_email_failed');
--      execute format('alter table public.presence_plan_notices add constraint presence_plan_notices_kind_check check (kind in (%s))',
--        (select string_agg(quote_literal(k), ', ' order by k) from unnest(have) as k where k not in ('update_held', 'reminder_email_failed')));
--    end $$;
--  Take its number out of the ledger too, or a later release goes out thinking the two are allowed:
--    delete from public.presence_change_ledger where number = 705;
--
--  Covers: supabase/migrations/0705_two_notice_kinds.sql
-- ===========================================================================

do $$
declare
  want text[] := array['update_held', 'reminder_email_failed'];
  have text[];
begin
  select coalesce(array_agg(distinct m[1]), '{}') into have
    from pg_constraint c
    cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m
   where c.conrelid = 'public.presence_plan_notices'::regclass and c.conname = 'presence_plan_notices_kind_check';
  -- a list this can't read is left as it is: rebuilt from nothing, it would refuse every kind but these two
  if cardinality(have) = 0 then
    raise exception 'presence_plan_notices_kind_check was not found, so its list of kinds was not touched';
  end if;
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.presence_plan_notices drop constraint presence_plan_notices_kind_check;
  -- an IN list, which Postgres keeps as ARRAY['kind'::text, …]: one quoted word per kind, so the
  -- next pack that rebuilds this list can read every kind back the same way
  execute format('alter table public.presence_plan_notices add constraint presence_plan_notices_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k));
end $$;

-- check: expect true, true, and 50 or more kinds
select pg_get_constraintdef(oid) like '%''update_held''%' as update_held_added,
       pg_get_constraintdef(oid) like '%''reminder_email_failed''%' as reminder_email_failed_added,
       (select count(*) from regexp_matches(pg_get_constraintdef(oid), '''([^'']+)''', 'g')) as kinds
  from pg_constraint where conrelid = 'public.presence_plan_notices'::regclass and conname = 'presence_plan_notices_kind_check';

select public.presence_ledger_note(705, 'two_notice_kinds');
