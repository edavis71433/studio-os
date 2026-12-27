-- ── Two bookings can never overlap (the sixth full review, Dec 13 2026: report 22, finding 1) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS IT (the release refuses to go out until production's change
-- ledger has this number). Until it lands, the booking routes work as before: they check the times
-- themselves, and the database refuses only a second booking at the very same start.
--
-- WHY
--   The booking route reads what is taken, checks the time is free, then saves, with four more
--   database trips in between. The database's own guard (0383, presence_appointments_slot_taken_uq)
--   refuses only the same site AND the same start. So with a 60-minute service on 30-minute steps,
--   one visitor booking 10:00 and another booking 10:30 in the same second or two both passed the
--   check, both starts differed, and both saved: two customers in one chair.
--
-- WHAT THIS DOES
--   One rule on presence_appointments: for one site, no two bookings that are waiting for the
--   owner, confirmed, or held while their deposit is paid (the three that take a time, as 0383's
--   index counts them) may share a minute. Times are [start, end): a booking ending at 11:00 and one
--   starting at 11:00 don't meet. A cancelled, finished or no-show booking holds nothing. A save the
--   rule refuses is answered 400 with code 23P01 by the database's API, which every booking route reads as
--   "that time was just taken", as it reads the same-start index's 409 (a visitor's booking, the customer's own move, the owner's Add a
--   booking and Move).
--   btree_gist lets one rule hold the site (=) and the time range (&&) together; Supabase ships it,
--   in its extensions schema.
--
-- IF BOOKINGS ALREADY OVERLAP
--   The rule can't be made while two active bookings overlap, so this stops first, naming how many,
--   and changes nothing. Cancel or move one of each pair in Bookings, or mark a past one done, then
--   run it again. docs/presence/APPLY-0560-prod.sql lists the pairs (site, times; no names).

create extension if not exists btree_gist with schema extensions;

do $$
declare pairs integer;
begin
  select count(*) into pairs
    from public.presence_appointments a
    join public.presence_appointments b
      on a.site_id = b.site_id and a.id < b.id
     and a.status in ('pending', 'confirmed', 'held') and b.status in ('pending', 'confirmed', 'held')
     and tstzrange(a.slot_start, a.slot_end, '[)') && tstzrange(b.slot_start, b.slot_end, '[)');
  if pairs > 0 then
    raise exception 'Bookings already overlap (% pairs), so the rule that stops overlaps was not added. Cancel, move or mark done one booking of each pair, then run this again.', pairs;
  end if;
end $$;

alter table public.presence_appointments drop constraint if exists presence_appointments_no_overlap;
alter table public.presence_appointments
  add constraint presence_appointments_no_overlap
  exclude using gist (site_id with =, tstzrange(slot_start, slot_end, '[)') with &&)
  where (status in ('pending', 'confirmed', 'held'));
comment on constraint presence_appointments_no_overlap on public.presence_appointments is
  'Review Dec 13 2026 (22 #1): no two waiting, confirmed or held bookings of one site share a minute. A refused save is 400 with code 23P01 to the booking routes, which say "that time was just taken".';

-- the API server learns of the new rule now, not at its next reload
notify pgrst, 'reload schema';

select public.presence_ledger_note(560, 'booking_no_overlap');
-- rollback: alter table public.presence_appointments drop constraint if exists presence_appointments_no_overlap;
--   (the routes' own checks and 0383's same-start index remain; btree_gist can stay)
--   delete from public.presence_change_ledger where number = 560;   -- takes 0560 out of the change ledger, so the next release stops and asks for it
