-- ===========================================================================
--  APPLY PACK - migration 0389  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 514 (the release refuses to go out until
--  the change ledger has 389). IDEMPOTENT (column "if not exists"), safe to re-run.
--  Adds one empty column to the site settings; no existing row changes.
--
--  Why: builder list item 514. A small "Message us" button on a client's site opens a
--  short form that lands in the Inbox. A choice per site, off by default, never a live
--  chat. This column keeps whether it is on and the words it says.
--
--  Who can read it: the same as every site setting, only through the server.
--
--  If the deploy went first: Settings wouldn't show the switch, and a version restore
--  would fail on the missing column. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_settings drop column if exists message_bubble;
--    delete from public.presence_change_ledger where number = 389;   -- takes 0389 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0389_message_bubble.sql
-- ===========================================================================

alter table public.presence_settings add column if not exists message_bubble jsonb;

comment on column public.presence_settings.message_bubble is
  'Builder item 514: the site''s "Message us" button, {on, label}; null = off. Made safe at publish by lib/message_bubble.ts.';

-- check: the column is there and empty everywhere
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_settings' and column_name = 'message_bubble') as column_added,
       (select count(*) from public.presence_settings where message_bubble is not null) as switched_on;

select public.presence_ledger_note(389, 'message_bubble');
