-- ===========================================================================
--  APPLY PACK - migration 0685  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 883 (the release refuses to go out until
--  the change ledger has 685). IDEMPOTENT, safe to re-run.
--  Adds one word to the list of kinds a project event may be. No row changes.
--
--  Why: builder item 883. "Ask for a review" sends its email and then writes down
--  when it asked and whom. The database refused that line, so it was never kept.
--
--  Rollback (only if ever needed). PUT THE OLD SERVER BACK FIRST: run "Rollback Functions"
--  (.github/workflows/rollback.yml) with the commit of the release before builder item 883,
--  and type rollback-production (docs/RUN-SHEET.md, "Undo a release"; deploy.yml ships main only).
--  Check the old server is live, and only then run this. The
--  new server would send the email and then say it couldn't save that it asked.
--  This deletes the notes of who was asked and when:
--    delete from public.presence_project_events where kind = 'review_asked';
--    do $$ declare have text[]; begin
--      select array_agg(distinct m[1]) into have from pg_constraint c
--        cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
--       where c.conrelid = 'public.presence_project_events'::regclass and c.conname = 'presence_project_events_kind_check';
--      alter table public.presence_project_events drop constraint presence_project_events_kind_check;
--      execute format('alter table public.presence_project_events add constraint presence_project_events_kind_check check (kind in (%s))',
--        (select string_agg(quote_literal(k), ', ' order by k) from unnest(have) as k where k <> 'review_asked'));
--    end $$;
--  Take its number out of the ledger too, or a later release goes out thinking the kind is allowed:
--    delete from public.presence_change_ledger where number = 685;
--
--  Covers: supabase/migrations/0685_review_asked.sql
-- ===========================================================================

do $$
declare
  want text[] := array['review_asked'];
  have text[];
begin
  select coalesce(array_agg(distinct m[1]), '{}') into have
    from pg_constraint c
    cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
   where c.conrelid = 'public.presence_project_events'::regclass and c.conname = 'presence_project_events_kind_check';
  -- a list this can't read is left as it is: rebuilt from nothing, it would refuse every kind but this one
  if cardinality(have) = 0 then
    raise exception 'presence_project_events_kind_check was not found, so its list of kinds was not touched';
  end if;
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.presence_project_events drop constraint presence_project_events_kind_check;
  -- an IN list, which Postgres keeps as ARRAY['kind'::text, …]: one quoted word per kind, so the
  -- next pack that rebuilds this list can read every kind back the same way
  execute format('alter table public.presence_project_events add constraint presence_project_events_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k));
end $$;

-- check: expect true, and 22 or more kinds
select pg_get_constraintdef(oid) like '%review_asked%' as kind_added,
       (select count(*) from regexp_matches(pg_get_constraintdef(oid), '''([a-z_]+)''', 'g')) as kinds
  from pg_constraint where conrelid = 'public.presence_project_events'::regclass and conname = 'presence_project_events_kind_check';

select public.presence_ledger_note(685, 'review_asked');
