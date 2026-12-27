-- ===========================================================================
--  APPLY PACK - migration 0546  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round eight's data-safety fixes (the release refuses to go out until the
--  change ledger has 546). Run APPLY-0545 first. IDEMPOTENT (the trigger is dropped and made
--  again), safe to re-run. Changes one trigger on the change log; no row changes.
--
--  Why: the Dec 13 review, report 23 finding 2. The change log can't be edited by hand: a
--  trigger refuses every update and delete of its rows. It also fired when a site was deleted
--  and its log went with it, so no site, and no customer record that owns one, could ever be
--  deleted. Five undo steps count on that delete when a half-finished step is taken back, and
--  each failed without a word, leaving a site, its customer record and its plan unlinked.
--
--  What it does: the trigger fires only for a change made directly to the log. A log row
--  deleted because its site was deleted goes with it; an update or delete aimed at the log
--  itself is refused, as before.
--
--  If the deploy went first: the undo steps say "part of it couldn't be cleared away" each time
--  they run, as the delete is still refused. The release gate stops that order.
--
--  Rollback (only if ever needed; no site can be deleted again):
--    drop trigger if exists presence_change_events_immutable on public.presence_change_events;
--    create trigger presence_change_events_immutable before update or delete on public.presence_change_events
--      for each row execute function public.presence_block_update();
--    delete from public.presence_change_ledger where number = 546;   -- takes 0546 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0546_change_log_goes_with_site.sql
-- ===========================================================================

drop trigger if exists presence_change_events_immutable on public.presence_change_events;
create trigger presence_change_events_immutable
  before update or delete on public.presence_change_events
  for each row when (pg_trigger_depth() = 0)
  execute function public.presence_block_update();

comment on trigger presence_change_events_immutable on public.presence_change_events is
  'Round eight (Dec 13 2026): the log can''t be edited or deleted directly; a row goes only with its site (a cascade runs inside a trigger, depth 1 or more).';

-- check: the trigger now names the depth, and is on
select tgname, tgenabled, pg_get_triggerdef(oid) as trigger_now from pg_trigger where tgname = 'presence_change_events_immutable';

select public.presence_ledger_note(546, 'change_log_goes_with_site');
