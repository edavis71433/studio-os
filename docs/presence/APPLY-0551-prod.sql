-- ===========================================================================
--  APPLY PACK - migration 0551  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships the money fixes of Dec 13 (finding L15 #1). Run APPLY-0550 first. IDEMPOTENT (each
--  statement checks first), safe to re-run. No rows change.
--
--  Why: one customer could be the customer of one deal only, so Convert on a returning customer's
--  second deal was refused ("That customer is already linked to another deal"): its invoices never
--  reached their portal, no project was made, and their statement left the job out.
--
--  What it changes: the unique index on presence_deals.converted_client_id goes; a plain index on
--  the same column stays for reads. The claim on converted_at still stops a double convert.
--
--  After it runs: a deal that was left unlinked is linked by pressing Convert on it again.
--
--  Rollback (only if no customer has two deals yet, or it fails):
--    drop index if exists public.presence_deals_converted_client_idx;
--    create unique index if not exists presence_deals_converted_client_uq
--      on public.presence_deals (converted_client_id) where converted_client_id is not null;
--    delete from public.presence_change_ledger where number = 551;   -- takes 0551 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0551_deals_many_per_customer.sql
-- ===========================================================================

drop index if exists public.presence_deals_converted_client_uq;
create index if not exists presence_deals_converted_client_idx
  on public.presence_deals (converted_client_id) where converted_client_id is not null;

select public.presence_ledger_note(551, 'deals_many_per_customer');
