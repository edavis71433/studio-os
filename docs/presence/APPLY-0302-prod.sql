-- ===========================================================================
--  APPLY PACK - migration 0302  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), AFTER APPLY-0292
--  and BEFORE the deploy.yml run that ships sales item 221 (the release refuses to go
--  out until production's ledger has 302).
--  Safe to re-run: the second run finds nothing still sent and changes nothing.
--
--  Why: deleting a deal now withdraws what is still out on it, and Restore puts it back.
--  Deals deleted before kept theirs 'sent', so the automatic reminder could email their
--  clients links that no longer open. This does once what the delete does, marked
--  'deal_deleted' so restoring one of those deals puts them back too. A signed agreement
--  is never touched. No table, column or check changes.
--  Production on Nov 29 2026: 1 sent proposal and 1 sent agreement on 1 deleted deal.
--
--  Covers: supabase/migrations/0302_withdraw_deleted_deals_docs.sql
-- ===========================================================================

with p as (
  update public.presence_proposals x
     set status = 'withdrawn', withdrawn_at = now(), withdrawn_why = 'deal_deleted'
    from public.presence_deals d
   where x.deal_id = d.id and x.site_id = d.site_id and d.deleted_at is not null
     and x.status = 'sent' and x.deleted_at is null
  returning x.id
), e as (
  update public.presence_estimates x
     set status = 'withdrawn', withdrawn_at = now(), withdrawn_why = 'deal_deleted'
    from public.presence_deals d
   where x.deal_id = d.id and x.site_id = d.site_id and d.deleted_at is not null
     and x.status = 'sent' and x.deleted_at is null
  returning x.id
), c as (
  update public.presence_contracts x
     set status = 'voided', withdrawn_at = now(), withdrawn_why = 'deal_deleted'
    from public.presence_deals d
   where x.deal_id = d.id and x.site_id = d.site_id and d.deleted_at is not null
     and x.status = 'sent' and x.deleted_at is null
  returning x.id
)
select (select count(*) from p) as proposals_withdrawn,
       (select count(*) from e) as estimates_withdrawn,
       (select count(*) from c) as agreements_taken_back;

-- Verify right away (expect 0 0 0: nothing on a deleted deal is still sent; the ledger line follows):
select (select count(*) from public.presence_proposals x join public.presence_deals d on d.id = x.deal_id and d.site_id = x.site_id where d.deleted_at is not null and x.status = 'sent' and x.deleted_at is null) as proposals_still_sent,
       (select count(*) from public.presence_estimates x join public.presence_deals d on d.id = x.deal_id and d.site_id = x.site_id where d.deleted_at is not null and x.status = 'sent' and x.deleted_at is null) as estimates_still_sent,
       (select count(*) from public.presence_contracts x join public.presence_deals d on d.id = x.deal_id and d.site_id = x.site_id where d.deleted_at is not null and x.status = 'sent' and x.deleted_at is null) as agreements_still_sent;

select public.presence_ledger_note(302, 'withdraw_deleted_deals_docs');
