-- rollback: alter table public.presence_appointment_types drop column if exists pay_url;
--   delete from public.presence_change_ledger where number = 382;   -- takes 0382 out of the change ledger, so the next release stops and asks for it
--
-- ── A pay link on a bookable service (builder list item 312, part one) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS BUILDER ITEM 312's PAY LINK (the release refuses to go
-- out until production's change ledger has this number).
--
-- WHY (Squarespace and Wix review, Nov 2026, item 312)
--   A client's site couldn't take money when someone booked: Acuity, Wix and Squarespace all take
--   payment at booking. Until a business connects its own Stripe (the deposit, part two), each
--   bookable service can carry a link where its customers pay: the business's own Stripe, Square
--   or PayPal payment link. The customer sees it once the booking is confirmed, on the "you're
--   booked" screen, on their booking page and in the confirmation email.
--
-- WHAT CHANGES
--   presence_appointment_types.pay_url: '' for none, else a web address that starts with
--   https:// (lib/booking.ts payLinkCheck is the full check; the database keeps the two rules
--   it can: the start, and a length of at most 500). Every service starts with none. No row is
--   changed, and the table keeps its rules: row security on, server key only.

alter table public.presence_appointment_types
  add column if not exists pay_url text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.presence_appointment_types'::regclass and conname = 'presence_appointment_types_pay_url_check') then
    alter table public.presence_appointment_types
      add constraint presence_appointment_types_pay_url_check
      check (pay_url = '' or (pay_url like 'https://%' and char_length(pay_url) <= 500));
  end if;
end $$;

comment on column public.presence_appointment_types.pay_url is
  'Builder item 312: where customers pay for this service (a Stripe, Square or PayPal payment link), shown once a booking is confirmed. Empty for none.';

select public.presence_ledger_note(382, 'service_pay_link');
