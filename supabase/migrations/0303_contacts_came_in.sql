-- 0303 — How a contact came in, so "All contacts" leaves out people who came in cold (sales item
-- 230, Nov 29 2026 review).
--
-- presence_contacts
--   came_in   '' (added by hand, an enquiry, a booking, a customer), 'import' (a file of people,
--             lib/contact_row.ts via routes/contacts_more.ts and an import's rows in
--             routes/sales.ts) or 'prospect' (made from the Prospects page, routes/prospects.ts).
--             lib/broadcast.ts allContactsAudience leaves 'import' and 'prospect' out of "All
--             contacts" until they reply, write in, book or buy, and says how many it left out.
-- The two updates mark the people already here the same way: those an import added (its rows,
-- presence_contact_import_rows, action 'added') and those Prospects made (their notes begin
-- "Found on Prospects"). Production on Nov 29 2026: 9 contacts, none of either, so they change 0.
-- No status list, deal-event kind or notice kind changes.

alter table public.presence_contacts add column if not exists came_in text not null default '';
alter table public.presence_contacts drop constraint if exists presence_contacts_came_in_check;
alter table public.presence_contacts add constraint presence_contacts_came_in_check check (came_in in ('', 'import', 'prospect'));

update public.presence_contacts c set came_in = 'import'
  from public.presence_contact_import_rows r
 where r.contact_id = c.id and r.site_id = c.site_id and r.action = 'added' and c.came_in = '';
update public.presence_contacts set came_in = 'prospect'
 where came_in = '' and notes like 'Found on Prospects%';

comment on column public.presence_contacts.came_in is
  'Sales item 230: how they came in when it was not by hand: import or prospect. "All contacts" leaves those out until they reply, book or buy.';

-- rollback:
--   alter table public.presence_contacts drop constraint if exists presence_contacts_came_in_check;
--   alter table public.presence_contacts drop column if exists came_in;
--   delete from public.presence_change_ledger where number = 303;   -- takes 0303 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(303, 'contacts_came_in');
