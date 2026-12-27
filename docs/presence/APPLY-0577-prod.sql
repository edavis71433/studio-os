-- ===========================================================================
--  APPLY PACK - migration 0577  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE, BEFORE the deploy.yml run that ships round nine's tests and database fixes (the
--  release refuses to go out until the change ledger has 577). IDEMPOTENT (each link is dropped
--  before it is made), safe to re-run. No row changes now; later deletes take the rows named below.
--
--  Why: review 23 finding 6 (builder item 759). A deal's to-dos, the emails sent from a record and a
--  person's other addresses outlived what they belonged to; a prospect, the logo, cover, share
--  picture and icon could point at something deleted. Now a deal's to-dos go with the deal; sent
--  emails and other addresses go with the contact or customer they were for, and a deal deleted for
--  good only empties a sent email's deal link (what was sent to a person outlives the deal).
--
--  Check after (expect 12 rows, convalidated true unless a notice named one):
--    select conname, convalidated from pg_constraint
--     where conname like 'presence_%_fk' and conname in (
--       'presence_deal_tasks_deal_fk','presence_deal_tasks_site_fk','presence_sent_emails_deal_fk',
--       'presence_sent_emails_contact_fk','presence_sent_emails_client_fk','presence_person_emails_contact_fk',
--       'presence_person_emails_client_fk','presence_prospects_deal_fk','presence_settings_logo_media_fk',
--       'presence_settings_cover_media_fk','presence_settings_og_media_fk','presence_settings_icon_media_fk');
--
--  Rollback: alter table … drop constraint … for each name above.
--    delete from public.presence_change_ledger where number = 577;   -- takes 0577 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0577_links_for_loose_ids.sql
-- ===========================================================================

-- 1. The links, not checked against old rows yet, so an orphan from before can't stop this.
alter table public.presence_deal_tasks drop constraint if exists presence_deal_tasks_deal_fk;
alter table public.presence_deal_tasks add constraint presence_deal_tasks_deal_fk foreign key (deal_id) references public.presence_deals(id) on delete cascade not valid;
alter table public.presence_deal_tasks drop constraint if exists presence_deal_tasks_site_fk;
alter table public.presence_deal_tasks add constraint presence_deal_tasks_site_fk foreign key (site_id) references public.presence_sites(id) on delete cascade not valid;
alter table public.presence_sent_emails drop constraint if exists presence_sent_emails_deal_fk;
alter table public.presence_sent_emails add constraint presence_sent_emails_deal_fk foreign key (deal_id) references public.presence_deals(id) on delete set null not valid;
alter table public.presence_sent_emails drop constraint if exists presence_sent_emails_contact_fk;
alter table public.presence_sent_emails add constraint presence_sent_emails_contact_fk foreign key (contact_id) references public.presence_contacts(id) on delete cascade not valid;
alter table public.presence_sent_emails drop constraint if exists presence_sent_emails_client_fk;
alter table public.presence_sent_emails add constraint presence_sent_emails_client_fk foreign key (client_id) references public.clients(id) on delete cascade not valid;
alter table public.presence_person_emails drop constraint if exists presence_person_emails_contact_fk;
alter table public.presence_person_emails add constraint presence_person_emails_contact_fk foreign key (contact_id) references public.presence_contacts(id) on delete cascade not valid;
alter table public.presence_person_emails drop constraint if exists presence_person_emails_client_fk;
alter table public.presence_person_emails add constraint presence_person_emails_client_fk foreign key (client_id) references public.clients(id) on delete cascade not valid;
alter table public.presence_prospects drop constraint if exists presence_prospects_deal_fk;
alter table public.presence_prospects add constraint presence_prospects_deal_fk foreign key (deal_id) references public.presence_deals(id) on delete set null not valid;
alter table public.presence_settings drop constraint if exists presence_settings_logo_media_fk;
alter table public.presence_settings add constraint presence_settings_logo_media_fk foreign key (logo_media_id) references public.presence_media(id) on delete set null not valid;
alter table public.presence_settings drop constraint if exists presence_settings_cover_media_fk;
alter table public.presence_settings add constraint presence_settings_cover_media_fk foreign key (cover_media_id) references public.presence_media(id) on delete set null not valid;
alter table public.presence_settings drop constraint if exists presence_settings_og_media_fk;
alter table public.presence_settings add constraint presence_settings_og_media_fk foreign key (og_media_id) references public.presence_media(id) on delete set null not valid;
alter table public.presence_settings drop constraint if exists presence_settings_icon_media_fk;
alter table public.presence_settings add constraint presence_settings_icon_media_fk foreign key (icon_media_id) references public.presence_media(id) on delete set null not valid;

-- 2. Each link checked against the rows already there. One that holds an orphan stays "not valid":
--    it still holds every new row and still deletes with, and the notice names it.
do $$
declare r record;
begin
  for r in select * from (values ('presence_deal_tasks', 'presence_deal_tasks_deal_fk'), ('presence_deal_tasks', 'presence_deal_tasks_site_fk'), ('presence_sent_emails', 'presence_sent_emails_deal_fk'), ('presence_sent_emails', 'presence_sent_emails_contact_fk'), ('presence_sent_emails', 'presence_sent_emails_client_fk'), ('presence_person_emails', 'presence_person_emails_contact_fk'), ('presence_person_emails', 'presence_person_emails_client_fk'), ('presence_prospects', 'presence_prospects_deal_fk'), ('presence_settings', 'presence_settings_logo_media_fk'), ('presence_settings', 'presence_settings_cover_media_fk'), ('presence_settings', 'presence_settings_og_media_fk'), ('presence_settings', 'presence_settings_icon_media_fk')) as v(t, c) loop
    begin
      execute format('alter table public.%I validate constraint %I', r.t, r.c);
    exception when others then
      raise notice 'link % on % kept not valid: an old row points nowhere (%)', r.c, r.t, sqlerrm;
    end;
  end loop;
end $$;

select public.presence_ledger_note(577, 'links_for_loose_ids');
