-- ── A customer can have many deals (Dec 13 2026 review, L15 #1) ─────────────────────────
-- APPLY BEFORE THE RELEASE THAT SHIPS IT (the release refuses to go out until production's
-- change ledger has this number). Nothing in the code waits for it: until it runs, Convert on a
-- returning customer's second deal is refused as before.
--
-- WHY
--   Migration 0074 let one customer be the customer of one deal only (a unique index on
--   presence_deals.converted_client_id, across every studio). Repeat work is the normal case for a
--   web studio, and Convert on a returning customer's second deal found them, was refused, and said
--   "That customer is already linked to another deal." The deal could still reach Won by signature,
--   but it stayed unlinked: its invoices were saved with no customer, so the client never saw them in
--   their portal; no project was made for the work; and their statement left the job out.
--   The claim on converted_at (sales item 66) is what stops a deal being converted twice; this index
--   never did that.
--
-- WHAT
--   The unique index goes; a plain index on the same column stays for the reads by customer (the
--   portal's retainers, the statement). A deal already left unlinked is linked by pressing Convert on
--   it again after this runs.

drop index if exists public.presence_deals_converted_client_uq;
create index if not exists presence_deals_converted_client_idx
  on public.presence_deals (converted_client_id) where converted_client_id is not null;

select public.presence_ledger_note(551, 'deals_many_per_customer');
-- rollback (only if no customer has two deals yet, or it fails):
--   drop index if exists public.presence_deals_converted_client_idx;
--   create unique index if not exists presence_deals_converted_client_uq
--     on public.presence_deals (converted_client_id) where converted_client_id is not null;
--   delete from public.presence_change_ledger where number = 551;   -- takes 0551 out of the change ledger, so the next release stops and asks for it
