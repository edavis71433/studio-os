-- ===========================================================================
--  APPLY PACK - migration 0382  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 312's pay link (the release refuses to go
--  out until the change ledger has 382). IDEMPOTENT ("if not exists", the rule added
--  only when it is missing), safe to re-run. Adds one column with an empty default;
--  no existing row is changed.
--
--  Why: builder list item 312, part one. A bookable service can carry a link where its
--  customers pay (the business's own Stripe, Square or PayPal payment link). The
--  customer sees it once the booking is confirmed: on the "you're booked" screen, on
--  their booking page and in the confirmation email.
--
--  Who can read it: only the server's own key, as before (the table's row security
--  is on with no rules).
--
--  If the deploy went first, saving a service would fail with "Online booking needs a
--  one-time database update" and the booking widget would say booking isn't available.
--  The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_appointment_types drop column if exists pay_url;
--    delete from public.presence_change_ledger where number = 382;   -- takes 0382 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0382_service_pay_link.sql
-- ===========================================================================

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
