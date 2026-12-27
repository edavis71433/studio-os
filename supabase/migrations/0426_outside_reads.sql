-- 0426 — The 5-minute alarm check reads the host's and the photo library's answers as a daily chore
-- kept them, instead of asking both on almost every check (builder item 501).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 426 in the ledger. Until it lands,
-- the check asks both services fresh, as it does today, and the daily chore skips its turn.
--
-- WHY
--   The Nov 29 review (file 15, finding 6): the alarm check took 1.7 s though its database part
--   took 10 ms. It asked the host for the plan and the photo library whether its key works on
--   almost every one of its 294 runs a day, because the answers were kept only in the worker that
--   asked, and almost every check meets a new worker.
--
-- WHAT CHANGES
--   presence_ops_state (the platform's one ops row, id 1):
--     outside_reads   the last answers from outside, as one object: when they were read, the
--                     host's plan with the credits used, and whether the photo library takes the
--                     key. The daily chore writes it once a day, and so does each look at the
--                     Health page; the 5-minute check reads it, and asks fresh only when it is
--                     missing or more than 26 hours old. Empty now.
--   Adding a column with no default rewrites nothing: a catalog change, a moment's lock on one row.
--   The table keeps its row-level security with no policy and no grant to signed-in users, so only
--   the service role reads or writes it, as before.

alter table public.presence_ops_state
  add column if not exists outside_reads jsonb;
comment on column public.presence_ops_state.outside_reads is
  'Builder item 501: the host''s plan and the photo library''s answer, read once a day (and on each look at Health), for the 5-minute alarm check.';

-- rollback: alter table public.presence_ops_state drop column if exists outside_reads;
--   the check then asks both services fresh again, as before.
--   delete from public.presence_change_ledger where number = 426;   -- takes 0426 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(426, 'outside_reads');
