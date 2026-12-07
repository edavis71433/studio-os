-- ===========================================================================
--  APPLY PACK - migration 0450  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships sales item 236 (the release refuses to go out until production's ledger has 450).
--  SAFE TO RE-RUN: the check reads only, and the index is made only if it isn't there.
--
--  Why: a retainer charge is one row on its deal, and writing it emails the client a receipt.
--  The server looked for the row and then wrote it, with nothing in the database to stop a
--  second write of the same charge. Now a deal holds a given Stripe invoice's charge once, and
--  a second write is read as "already recorded": no second row, no second receipt.
--  Expect: the check passes (no charge is recorded twice today), then one new index.
--  If it stops with "Stopped: N retainer charge(s) are already recorded twice", nothing changed:
--  tell the coordinator.
--
--  Covers: supabase/migrations/0450_retainer_charge_once.sql
-- ===========================================================================

do $$
declare doubled integer;
begin
  select count(*) into doubled from (
    select deal_id, detail->>'stripe_invoice'
      from public.presence_deal_events
     where kind = 'invoice_paid' and detail ? 'stripe_invoice'
     group by 1, 2 having count(*) > 1
  ) d;
  if doubled > 0 then
    raise exception 'Stopped: % retainer charge(s) are already recorded twice on a deal. Nothing changed. Tell the coordinator before running this again.', doubled;
  end if;
end $$;

create unique index if not exists presence_deal_events_charge_once
  on public.presence_deal_events (deal_id, (detail->>'stripe_invoice'))
  where kind = 'invoice_paid' and detail ? 'stripe_invoice';

-- Verify (expect one row, the index):
select indexname, indexdef from pg_indexes where schemaname = 'public' and indexname = 'presence_deal_events_charge_once';

select public.presence_ledger_note(450, 'retainer_charge_once');
