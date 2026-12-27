-- ===========================================================================
--  APPLY PACK - migration 0440  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 471 (the release refuses to go out until
--  the change ledger has 440). IDEMPOTENT ("if not exists", the check dropped
--  before it is added), safe to re-run. Adds one column with an empty default to
--  the bookings; no row changes in a way anyone sees.
--
--  Why: builder item 471. A business that goes to its customers (a plumber, a
--  gardener) took bookings with no address for the visit. The booking form now
--  asks for it, and the booking keeps it.
--
--  If the deploy went first: a booking saves as before, with the address kept in
--  its note. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_appointments drop constraint if exists presence_appointments_customer_address_len;
--    alter table public.presence_appointments drop column if exists customer_address;
--    delete from public.presence_change_ledger where number = 440;   -- takes 0440 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0440_booking_address.sql
-- ===========================================================================

alter table public.presence_appointments
  add column if not exists customer_address text not null default '';
alter table public.presence_appointments drop constraint if exists presence_appointments_customer_address_len;
alter table public.presence_appointments
  add constraint presence_appointments_customer_address_len check (char_length(customer_address) <= 300);

comment on column public.presence_appointments.customer_address is
  'Builder item 471: where to come, typed by the customer when the business goes to its customers. 300 characters at most; empty otherwise.';

-- check: the column is there, and no booking has an address yet
select count(*) filter (where customer_address <> '') as with_an_address,
       count(*) as bookings
  from public.presence_appointments;

select public.presence_ledger_note(440, 'booking_address');
