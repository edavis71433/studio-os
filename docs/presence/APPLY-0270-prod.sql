-- ===========================================================================
--  APPLY PACK - migration 0270  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder items 391, 393 and 395 (the release refuses to go
--  out until the change ledger has 0270). IDEMPOTENT, safe to re-run, also on a database
--  with later changes in it. Order with its siblings: 0268, then 0269, then 0270.
--
--  Why: three new kinds of notice need room in presence_plan_notices' kind check:
--    auto_reply_ceiling  a site sent its 200 automatic replies for the day (item 391)
--    email_not_sent      an important email couldn't be sent after a day of tries (item 393)
--    upload_refused      a file that wasn't what it said it was, taken out of Files (item 395)
--  Every kind on the list stays, whichever change put it there; nothing is removed.
--
--  The migration writes the whole list out, as it was then. This adds to the list it finds
--  (builder item 1109): later changes have put kinds of their own on it since, and the
--  database refuses a list without them once a notice of such a kind is there.
--
--  Check first that the editor's top bar says davis-digital-studio (production).
--
--  Rollback (only if ever needed). In one step it takes the list off, deletes the notices of
--  these three kinds, and puts the list back without them. Every other kind and notice stays:
--    do $$ declare have text[]; begin
--      select array_agg(distinct m[1]) into have from pg_constraint c
--        cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m
--       where c.conrelid = 'public.presence_plan_notices'::regclass and c.conname = 'presence_plan_notices_kind_check';
--      if have is null then raise exception 'the list of kinds was not found, so nothing was changed'; end if;
--      alter table public.presence_plan_notices drop constraint presence_plan_notices_kind_check;
--      delete from public.presence_plan_notices where kind in ('auto_reply_ceiling', 'email_not_sent', 'upload_refused');
--      execute format('alter table public.presence_plan_notices add constraint presence_plan_notices_kind_check check (kind in (%s))',
--        (select string_agg(quote_literal(k), ', ' order by k) from unnest(have) as k where k not in ('auto_reply_ceiling', 'email_not_sent', 'upload_refused')));
--    end $$;
--    delete from public.presence_change_ledger where number = 270;   -- takes 0270 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0270_notice_kinds_safety.sql
-- ===========================================================================

do $$
declare
  want text[] := array['auto_reply_ceiling', 'email_not_sent', 'upload_refused'];
  have text[];
begin
  select coalesce(array_agg(distinct m[1]), '{}') into have
    from pg_constraint c
    cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m
   where c.conrelid = 'public.presence_plan_notices'::regclass and c.conname = 'presence_plan_notices_kind_check';
  -- a list this can't read is left as it is: rebuilt from nothing, it would refuse every kind but these three
  if cardinality(have) = 0 then
    raise exception 'presence_plan_notices_kind_check was not found, so its list of kinds was not touched';
  end if;
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.presence_plan_notices drop constraint presence_plan_notices_kind_check;
  execute format('alter table public.presence_plan_notices add constraint presence_plan_notices_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k));
end $$;

select public.presence_ledger_note(270, 'notice_kinds_safety');

-- check: expect true, true, true, and 45 or more kinds
select pg_get_constraintdef(oid) like '%''auto_reply_ceiling''%' as auto_reply_ceiling_added,
       pg_get_constraintdef(oid) like '%''email_not_sent''%' as email_not_sent_added,
       pg_get_constraintdef(oid) like '%''upload_refused''%' as upload_refused_added,
       (select count(*) from regexp_matches(pg_get_constraintdef(oid), '''([^'']+)''', 'g')) as kinds
  from pg_constraint where conrelid = 'public.presence_plan_notices'::regclass and conname = 'presence_plan_notices_kind_check';
