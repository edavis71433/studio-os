-- rollback:
--   alter table public.presence_appointments drop constraint if exists presence_appointments_customer_address_len;
--   alter table public.presence_appointments drop column if exists customer_address;
--   delete from public.presence_change_ledger where number = 440;   -- takes 0440 out of the change ledger, so the next release stops and asks for it
--
-- ── Where to come, on a booking for a business that goes to its customers (builder item 471) ──
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS ITEM 471 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, a booking saves as before, with
-- the address kept in its note.
--
-- WHY (Nov 29 2026 review, files 13 and 14; Nov 30 test, file 01)
--   A plumber, a gardener or a mobile groomer goes to the customer, but the booking form never
--   asked where. The owner had to ring back for the address of every visit.
--
-- WHAT CHANGES
--   presence_appointments.customer_address: the address the customer typed for the visit, 300
--     characters at most. '' for every booking made so far and for a business with a place of its own.
alter table public.presence_appointments
  add column if not exists customer_address text not null default '';
alter table public.presence_appointments drop constraint if exists presence_appointments_customer_address_len;
alter table public.presence_appointments
  add constraint presence_appointments_customer_address_len check (char_length(customer_address) <= 300);

comment on column public.presence_appointments.customer_address is
  'Builder item 471: where to come, typed by the customer when the business goes to its customers. 300 characters at most; empty otherwise.';

select public.presence_ledger_note(440, 'booking_address');
