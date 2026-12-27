-- ── A retainer charge is recorded once, and the database says so (sales item 236) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS SALES ITEM 236 (the release refuses to go out until
-- production's change ledger has this number). Until it lands the server records a charge the
-- way it always did: it looks for the charge first, then writes it.
--
-- WHY (Nov 29 2026 review, file 04 finding 20)
--   Each monthly or yearly retainer charge is one row on the deal (kind invoice_paid, with the
--   Stripe invoice it came from in detail.stripe_invoice), and writing it sends the client a
--   receipt. The server looked for the row and then wrote it, with nothing in the database to stop
--   a second write. That was safe only because Stripe sends one message per charge. A second
--   listener, or the daily check landing in the same second, could record the charge twice and
--   email two receipts.
--
-- WHAT CHANGES
--   One unique index: a deal holds a given Stripe invoice's charge once. Only the retainer code
--   writes detail.stripe_invoice on an invoice_paid row (commerce/retainers.ts), so nothing else is
--   touched. A second write of the same charge is refused, and the server reads that refusal as
--   "already recorded": no second row and no second receipt. No row changes.
--   If production already held the same charge twice, the index could not be made: the block below
--   stops first, with the count, and changes nothing.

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

select public.presence_ledger_note(450, 'retainer_charge_once');
-- rollback: drop index if exists public.presence_deal_events_charge_once;
--   delete from public.presence_change_ledger where number = 450;   -- takes 0450 out of the change ledger, so the next release stops and asks for it
