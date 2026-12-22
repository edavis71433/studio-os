-- 0705 — two notices the studio never got are allowed on the notices' list (builder item 905).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 705 in the ledger.
--
-- WHY
--   The server tells the owner two things this list never had a word for, so the database refused every one (23514)
--   and nobody heard:
--     'update_held'            an update set to go out was put back in the drafts, because there was no mailing address
--                              for its foot (lib/broadcast.ts, builder item 738) or its time had passed long ago (905);
--     'reminder_email_failed'  the emails about their to-dos couldn't be sent, and were given up on
--                              (commerce/lifecycle.ts, sales item 359).
--
-- WHAT CHANGES
--   The kind CHECK on presence_plan_notices keeps every kind it has and adds these two. It is rebuilt from what is there
--   now, never from a fixed list, as 0307 and 0555 do. Those read a kind as small letters and underscores only, so one
--   with a number in it would have been dropped without a word; this reads whatever stands between the quotes.
--   No row changes, and no column or table is added.
--
-- NOT DONE
--   No backfill: nothing says which ones were refused.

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

-- rollback (the server from before builder item 905 goes back FIRST: run "Rollback Functions", rollback.yml, on GitHub with the
--   commit of the release before it and rollback-production typed; docs/RUN-SHEET.md, "Undo a release"). Check it is live, then
--   run the undo written out in docs/presence/APPLY-0705-prod.sql. In one step it deletes the notices of these two kinds
--   and puts the list back without them, so a notice written meanwhile can't stop it; every other kind and row stays.
--   Then take the number out, or a later release goes out thinking the two are allowed:
--   delete from public.presence_change_ledger where number = 705;

select public.presence_ledger_note(705, 'two_notice_kinds');
