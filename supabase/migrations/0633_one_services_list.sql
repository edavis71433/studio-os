-- rollback: drop index if exists public.presence_appointment_types_offering_uidx; alter table public.presence_appointment_types drop column if exists offering_id;   (the hidden services made below stay: each is is_visible = false and can be removed from the Services tab)
--   delete from public.presence_change_ledger where number = 633;   -- takes 0633 out of the change ledger, so the next release stops and asks for it
-- Builder item 740 (sixth full review, Dec 13 2026: reports 11 #7, 12 K7, 11 #12, 11 d4, 12 K8), built in round ten by
-- site-r10: one services list. Services were typed three times (the site's list, the booking services, the Book a visit
-- cards) and a rename followed none of them. A booking service is now a service of the site's own list, ticked "Can be
-- booked online": presence_appointment_types.offering_id names it. Its name, price, length and order follow the service;
-- unticking stops new bookings and keeps the ones made. Past bookings keep their own name, length and price
-- (presence_appointments copies them at booking, 0099).
set local lock_timeout = '3s';   -- house habit for a foreign key; both tables are small
alter table public.presence_appointment_types add column if not exists offering_id uuid references public.presence_offerings(id) on delete set null;
create unique index if not exists presence_appointment_types_offering_uidx
  on public.presence_appointment_types (offering_id) where offering_id is not null and deleted_at is null;

-- The booking services there are today: each is linked to the site's service of the same name (case and extra spaces
-- aside), the first in the list's order that no other booking service has; one with no such service becomes a hidden
-- service of its own (never published, never flagged), so nothing a client's site shows appears or disappears. A hidden
-- one is filed under the site's own word for its services, the section most of its shown services are in (a restaurant's
-- "Menu"), else "Services", and says why it is there (review of PR 720, S3).
-- Production on Dec 13: 9 booking services on 5 sites; 5 would link, 4 would become hidden services, none match twice.
do $$
declare t record; o uuid;
begin
  for t in select id, site_id, name, price_cents, sort_order from public.presence_appointment_types
           where offering_id is null and deleted_at is null order by site_id, sort_order, created_at loop
    o := null;
    select f.id into o from public.presence_offerings f
      where f.site_id = t.site_id and f.deleted_at is null
        and lower(regexp_replace(btrim(f.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(t.name), '\s+', ' ', 'g'))
        and not exists (select 1 from public.presence_appointment_types x where x.offering_id = f.id and x.deleted_at is null)
      order by f.sort_order, f.created_at limit 1;
    if o is null then
      insert into public.presence_offerings (site_id, name, category, description, price_text, is_visible, sort_order)
        values (t.site_id, left(coalesce(nullif(btrim(t.name), ''), 'Booking'), 120),
                coalesce((select f2.category from public.presence_offerings f2
                          where f2.site_id = t.site_id and f2.deleted_at is null and f2.is_visible and btrim(f2.category) <> ''
                          group by f2.category order by count(*) desc, min(f2.sort_order) limit 1), 'Services'),
                'Kept so online booking has this service. It isn’t shown on your site.',
                case when t.price_cents is null then ''
                     when t.price_cents % 100 = 0 then '$' || (t.price_cents / 100)::text
                     else '$' || to_char(t.price_cents / 100.0, 'FM999999990.00') end,
                false, 1000 + coalesce(t.sort_order, 0))
        returning id into o;
    end if;
    update public.presence_appointment_types set offering_id = o where id = t.id;
  end loop;
end $$;

select public.presence_ledger_note(633, 'one_services_list');
