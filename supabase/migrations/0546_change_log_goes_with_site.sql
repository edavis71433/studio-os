-- ── A site can be deleted, and its change log goes with it (Dec 13 review, report 23 finding 2) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ROUND EIGHT'S DATA-SAFETY FIXES (the release refuses to go
-- out until production's change ledger has this number). Until it lands, nothing changes: a site,
-- or a customer record that owns one, still can't be deleted.
--
-- WHY
--   The change log, presence_change_events, can't be edited by hand: a trigger
--   (presence_change_events_immutable, 0015) stops every update and delete of its rows. The log
--   hangs off its site with "delete with the site", and the site off its customer record the same
--   way. A delete that cascades fires that trigger too, so deleting a site, or a customer record
--   that owns one, was refused whole. 17 of production's 18 sites have a log row within seconds of
--   being made, so this bit from the start: no site was ever deleted. Five undo steps count on that
--   delete when a half-finished step is taken back (+ New site, Create website for a customer, a new
--   customer account rolled back three ways). Each failed without a word, and left the site, its
--   customer record and its plan unlinked, so a second try made a second set.
--
-- WHAT CHANGES
--   The trigger fires only for a change made directly to the log (pg_trigger_depth() = 0). A row
--   deleted because its site was deleted is deleted with it; an update or delete aimed at the log
--   itself is still refused, as before. No row changes.
--   tests/isolation/db_rules_test.mjs proves both on the scratch database before every release.

drop trigger if exists presence_change_events_immutable on public.presence_change_events;
create trigger presence_change_events_immutable
  before update or delete on public.presence_change_events
  for each row when (pg_trigger_depth() = 0)
  execute function public.presence_block_update();

comment on trigger presence_change_events_immutable on public.presence_change_events is
  'Round eight (Dec 13 2026): the log can''t be edited or deleted directly; a row goes only with its site (a cascade runs inside a trigger, depth 1 or more).';

select public.presence_ledger_note(546, 'change_log_goes_with_site');
-- rollback (the log blocks every delete again, cascades included, so no site can be deleted):
--   drop trigger if exists presence_change_events_immutable on public.presence_change_events;
--   create trigger presence_change_events_immutable before update or delete on public.presence_change_events
--     for each row execute function public.presence_block_update();
--   delete from public.presence_change_ledger where number = 546;   -- takes 0546 out of the change ledger, so the next release stops and asks for it
