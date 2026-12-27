-- ── A "Message us" button on a client's site (builder item 514) ─────────────────
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 514 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, Settings doesn't show the
-- switch and no site carries the button. A version restore writes the setting back like
-- the pop-up's, so the column must be there first.
--
-- WHY (Nov 29 2026 full review, item 514; Eric, Nov 30: "yes, queued")
--   A client's site had no quick way to send a message from any page. A small button at the
--   bottom corner opens a short form that lands in the Inbox like any enquiry. Never a live
--   chat: nobody waits on the other end, and the form says so.
--
-- WHAT CHANGES
--   presence_settings.message_bubble: the button's setting as one small JSON value, whether it
--   is on and the words it says ("Message us", "Ask a question" or "Get in touch"). Null (the
--   default, and every site today) is off. The code makes it safe at publish
--   (lib/message_bubble.ts normalizeBubble). Read and written only through the server, as
--   every other setting (row security as before).

alter table public.presence_settings add column if not exists message_bubble jsonb;

comment on column public.presence_settings.message_bubble is
  'Builder item 514: the site''s "Message us" button, {on, label}; null = off. Made safe at publish by lib/message_bubble.ts.';

select public.presence_ledger_note(389, 'message_bubble');
-- rollback: alter table public.presence_settings drop column if exists message_bubble;
--   delete from public.presence_change_ledger where number = 389;   -- takes 0389 out of the change ledger, so the next release stops and asks for it
