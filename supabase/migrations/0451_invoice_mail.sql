-- ── Invoice emails: what waits is checked again, and the four reminders in the owner's words (sales items 237, 239) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS SALES ITEMS 237 AND 239 (the release refuses to go out until
-- production's change ledger has this number). Until it lands the server works as before: a kept
-- email is written without what it says about its invoice, and the reminders use our own words.
--
-- WHY (Nov 29 2026 review, file 04 findings 11 and 19)
--   237: a money email the sending service didn't take waited in the outbox (0268) and was tried
--   again for nearly a day with no second look. An invoice email could arrive hours later with a
--   pay link that was switched off meanwhile, an amount that had changed, or after the client paid.
--   239: the four invoice reminders were fixed sentences, where the enquiry follow-ups take the
--   owner's own words (0175).
--
-- WHAT CHANGES
--   email_outbox.about: what a kept email says about one invoice (its id, the state it must still be
--   in, and for a request to pay the link and the amount it carries), checked again before a later
--   try. email_outbox.status also takes 'dropped': an email no longer true, never sent. The Health
--   page counts 'failed' rows as failures, and a dropped one is not a failure of the email service.
--   presence_settings: four words columns, one per reminder, '' for our own words, at most 1,200
--   characters each, as the follow-ups' are. No row changes.

alter table public.email_outbox add column if not exists about jsonb;
comment on column public.email_outbox.about is
  'Sales item 237: what this email says about one invoice ({invoice_id, status, url, amount_cents}). Before a later try the invoice is read again; an email no longer true is dropped.';
alter table public.email_outbox drop constraint if exists email_outbox_status_check;
alter table public.email_outbox add constraint email_outbox_status_check check (status in ('queued', 'sent', 'failed', 'dropped'));

alter table public.presence_settings
  add column if not exists invoice_reminder_before_message text not null default '',
  add column if not exists invoice_reminder_due_message text not null default '',
  add column if not exists invoice_reminder_after_message text not null default '',
  add column if not exists invoice_reminder_again_message text not null default '';
alter table public.presence_settings drop constraint if exists presence_settings_reminder_words_len;
alter table public.presence_settings
  add constraint presence_settings_reminder_words_len
  check (char_length(invoice_reminder_before_message) <= 1200 and char_length(invoice_reminder_due_message) <= 1200
     and char_length(invoice_reminder_after_message) <= 1200 and char_length(invoice_reminder_again_message) <= 1200);

select public.presence_ledger_note(451, 'invoice_mail');
-- rollback: alter table public.email_outbox drop column if exists about; update public.email_outbox set status = 'failed' where status = 'dropped';
--           alter table public.email_outbox drop constraint if exists email_outbox_status_check; alter table public.email_outbox add constraint email_outbox_status_check check (status in ('queued', 'sent', 'failed'));
--           alter table public.presence_settings drop constraint if exists presence_settings_reminder_words_len;
--           alter table public.presence_settings drop column if exists invoice_reminder_before_message, drop column if exists invoice_reminder_due_message, drop column if exists invoice_reminder_after_message, drop column if exists invoice_reminder_again_message;
--           delete from public.presence_change_ledger where number = 451;   -- takes 0451 out of the change ledger, so the next release stops and asks for it
