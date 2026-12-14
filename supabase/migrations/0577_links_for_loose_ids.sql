-- 0577: ids that point at something get a link, so they go with it (builder item 759)
--
-- Review Dec 13 (report 23 finding 6). 40 id columns have no link. The ones that matter: a deal's
-- to-dos outlive the deal when the 30-day sweep deletes it for good; the emails sent from a record and
-- a person's other addresses outlive a contact or customer deleted for good (who was emailed, the
-- subject, the files); a prospect keeps saying "made into a deal" after the deal is gone; a photo
-- deleted for good can leave the logo, cover, share picture or icon pointing nowhere.
-- A deal's to-dos go with the deal. The emails sent from a record and a person's other addresses go
-- with the contact or customer they were for; a deal deleted for good only empties the email's deal
-- link, since what was sent to a person outlives the deal (the coordinator's review of PR 701). A
-- prospect's deal and the four picture ids are emptied. Read on production Dec 13: all twelve columns are uuid with no
-- link, and the review counted no orphans among them.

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
