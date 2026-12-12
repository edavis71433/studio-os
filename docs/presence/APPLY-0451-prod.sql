-- ===========================================================================
--  APPLY PACK - migration 0451  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships sales items 237 and 239 (the release refuses to go out until production's ledger
--  has 451). SAFE TO RE-RUN: every statement checks first, and each check is dropped and re-added.
--
--  Why: 237, a money email that waited in the outbox is checked against its invoice before a later
--  try, and dropped when its link, its amount or the invoice's state changed meanwhile; 239, the four
--  invoice reminders can be in the owner's own words, as the enquiry follow-ups are.
--  Expect: one new outbox column, the outbox's status check with 'dropped', four new settings
--  columns, all '' (nothing changes until someone writes words in Settings, Automations).
--
--  Covers: supabase/migrations/0451_invoice_mail.sql
-- ===========================================================================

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

-- Verify (expect the outbox column, the status check with 'dropped', then the four settings columns):
select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'email_outbox' and column_name = 'about';
select conname, pg_get_constraintdef(oid) from pg_constraint where conname = 'email_outbox_status_check';
select column_name, column_default from information_schema.columns where table_schema = 'public' and table_name = 'presence_settings' and column_name like 'invoice_reminder_%_message' order by 1;

select public.presence_ledger_note(451, 'invoice_mail');
