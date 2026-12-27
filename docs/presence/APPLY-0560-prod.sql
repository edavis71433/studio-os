-- ===========================================================================
--  APPLY PACK - migration 0560  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships the round-eight sites fixes (the release refuses to go out until the change
--  ledger has 560). IDEMPOTENT: the rule is dropped and made again, so it is safe to re-run.
--  Adds one rule to presence_appointments and the btree_gist extension; changes no row.
--
--  Why: the sixth full review (Dec 13 2026), report 22 finding 1. Two visitors could book times
--  that overlap: a 60-minute booking at 10:00 and another at 10:30, made a second or two apart,
--  both saved, because the database refused only a second booking at the very same start.
--  Now the database refuses any two waiting, confirmed or held bookings of one site that share
--  a minute (its API answers 400 with code 23P01), and every booking route answers such a refusal
--  with "that time was just taken".
--
--  If bookings already overlap: step 1 stops with an error that lists up to ten pairs (the site,
--  and each booking's id and start, no names) and changes nothing. Cancel, move or mark done one
--  booking of each pair in Bookings, then run the pack again.
--
--  If the deploy went first: nothing breaks. The routes check the times themselves, as before,
--  and only the narrow race stays open until this runs. The release gate stops that order anyway.
--
--  Rollback (only if ever needed):
--    alter table public.presence_appointments drop constraint if exists presence_appointments_no_overlap;
--    delete from public.presence_change_ledger where number = 560;   -- takes 0560 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0560_booking_no_overlap.sql
-- ===========================================================================

create extension if not exists btree_gist with schema extensions;

-- 1. stop, changing nothing, if two active bookings already overlap
do $$
declare pairs integer; list text;
begin
  select count(*), string_agg(format('site %s: %s at %s and %s at %s', a.site_id, a.id, a.slot_start_local, b.id, b.slot_start_local), '; ' order by a.slot_start)
    into pairs, list
    from public.presence_appointments a
    join public.presence_appointments b
      on a.site_id = b.site_id and a.id < b.id
     and a.status in ('pending', 'confirmed', 'held') and b.status in ('pending', 'confirmed', 'held')
     and tstzrange(a.slot_start, a.slot_end, '[)') && tstzrange(b.slot_start, b.slot_end, '[)');
  if pairs > 0 then
    raise exception 'Bookings already overlap (% pairs), so nothing was changed. Cancel, move or mark done one booking of each pair, then run this again. %', pairs, left(list, 1500);
  end if;
end $$;

-- 2. the rule
alter table public.presence_appointments drop constraint if exists presence_appointments_no_overlap;
alter table public.presence_appointments
  add constraint presence_appointments_no_overlap
  exclude using gist (site_id with =, tstzrange(slot_start, slot_end, '[)') with &&)
  where (status in ('pending', 'confirmed', 'held'));
comment on constraint presence_appointments_no_overlap on public.presence_appointments is
  'Review Dec 13 2026 (22 #1): no two waiting, confirmed or held bookings of one site share a minute. A refused save is 400 with code 23P01 to the booking routes, which say "that time was just taken".';

notify pgrst, 'reload schema';

-- check: the rule is there, as written, and the extension it needs
select conname as rule,
       pg_get_constraintdef(oid) as holds,
       (select extversion from pg_extension where extname = 'btree_gist') as btree_gist
  from pg_constraint
 where conrelid = 'public.presence_appointments'::regclass and conname = 'presence_appointments_no_overlap';

select public.presence_ledger_note(560, 'booking_no_overlap');
