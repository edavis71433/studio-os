-- 0685 — "Ask for a review" on a finished project is remembered (builder item 883).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 685 in the ledger.
--
-- WHY
--   Wrap up's "Ask for a review" sends the email and then writes a project event of the kind 'review_asked': when it
--   was asked, and at which address. The table's list of allowed kinds never had it, so the database refused every one
--   (23514) and nobody heard. The page never remembers asking, and an answer to "How did it go?" lands on the client's
--   newest project instead of the one that was asked about.
--
-- WHAT CHANGES
--   The kind CHECK on presence_project_events keeps every kind it has and adds this one. It is rebuilt from what is
--   there now, never from a fixed list, as 0307 does. No row changes, and no column or table is added.
--
-- NOT DONE
--   No backfill: nothing says when the lost ones were sent.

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

-- rollback (the server from before builder item 883 goes back FIRST, with "Rollback Functions",
-- rollback.yml, that release's commit and rollback-production typed: the new one would send the email and then say it
--   couldn't save that it asked): delete from public.presence_project_events where kind = 'review_asked'; then put the
--   list back without 'review_asked', the way above builds it. Then take the number out, or a later release goes out
--   thinking the kind is allowed: delete from public.presence_change_ledger where number = 685;

select public.presence_ledger_note(685, 'review_asked');
