-- 0302 — What deleting a deal now does, for deals deleted before this release (sales item 221,
-- Nov 29 2026 review).
-- Deleting a deal now withdraws what is still out on it (routes/sales.ts withdrawOpenDocs, with
-- withdrawn_why 'deal_deleted'), and Restore puts exactly those back (restoreDeletedDocs). Deals
-- deleted before kept theirs 'sent': the automatic reminder emailed their clients links that no
-- longer opened, and an estimate's could still be approved. This does once what the delete
-- does: on deals that are deleted, a sent proposal or estimate becomes 'withdrawn' and a sent
-- (so unsigned) agreement 'voided', each with withdrawn_at now() and withdrawn_why
-- 'deal_deleted', so restoring one of those deals puts them back too. A signed agreement is
-- never touched. Safe to run twice: the second run finds nothing still sent and changes nothing.
-- It reports what it changed.
-- Production on Nov 29 2026: 1 sent proposal and 1 sent agreement, on 1 of the 3 deleted deals.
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

-- rollback: none needed for the data's meaning (a withdrawn document on a deleted deal is what
--   the delete does today, and Restore puts it back); to put one back by hand: update ... set
--   status = 'sent', withdrawn_at = null, withdrawn_why = '' where withdrawn_why = 'deal_deleted'
--   and id = '<id>'.
--   Either way the change has run, so its number stays in the change ledger.

select public.presence_ledger_note(302, 'withdraw_deleted_deals_docs');
