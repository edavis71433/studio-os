-- rollback: drop table if exists public.presence_portal_asks;
--           (the questions and answers go with it; Ask a question says it isn't ready yet)
--           delete from public.presence_change_ledger where number = 378;   -- takes 0378 out of the change ledger, so the next release stops and asks for it
--
-- ── "Ask a question" in the client portal (builder list item 235) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 235 (the release refuses to go out until production's
-- change ledger has this number). Until it lands, Ask a question says it isn't ready yet and
-- nothing else changes.
--
-- WHY (Eric, Nov 30 2026: "yes, queued", with every limit)
--   A client can ask "when is my next invoice due?" or "what's left on my website?" in their
--   portal and get an answer at once, from AI that reads only what their own portal already shows
--   them: their projects, invoices, papers and files. Every answer says it is from AI; there is a
--   daily limit for each client and one for the whole studio; it is off until the studio turns it
--   on, for one client or for all; and the portal lists what it can never see. When it can't tell,
--   it says "I don't know, ask your studio" and offers to send the question to the studio's Inbox.
--
-- WHAT CHANGES
--   presence_portal_asks: one row each time a client asks, kept for the studio to read.
--     studio_site_id   the studio's own site: it pays, its limits count it, and only it reads it
--     client_site_id   the client's own site, whose portal the question was asked in
--     asked_by         who asked (their sign-in), so each person sees only their own questions
--     question         what they asked, as they wrote it
--     answer           what they were shown (null when the call failed)
--     outcome          'answered', 'unknown' (it said "I don't know, ask your studio") or 'failed'
--     cost_cents       what the call cost, from the tokens Claude reports (the sales AI help's own
--                      count), for the studio's Usage page
--     sent_at, sent_request_id   when the client sent it on to the studio's Inbox, and as which
--                      conversation
--   The rows also give each day's count for the two limits. Only the server's own key reads or
--   writes it: row security on, no rules, no grants to the public roles. No existing row is touched.

create table if not exists public.presence_portal_asks (
  id uuid primary key default gen_random_uuid(),
  studio_site_id uuid not null references public.presence_sites(id) on delete cascade,
  client_site_id uuid not null references public.presence_sites(id) on delete cascade,
  asked_by text not null default '' check (char_length(asked_by) <= 320),
  question text not null check (char_length(question) between 1 and 600),
  answer text check (answer is null or char_length(answer) <= 1200),
  outcome text not null check (outcome in ('answered', 'unknown', 'failed')),
  cost_cents numeric(8,3) not null default 0,
  sent_at timestamptz,
  sent_request_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists presence_portal_asks_studio_idx on public.presence_portal_asks (studio_site_id, created_at desc);
create index if not exists presence_portal_asks_client_idx on public.presence_portal_asks (client_site_id, created_at desc);

alter table public.presence_portal_asks enable row level security;
revoke all on table public.presence_portal_asks from anon, authenticated, public;
grant all on table public.presence_portal_asks to service_role;

comment on table public.presence_portal_asks is
  'Builder item 235 (0378): one row per question a client asked in their portal, with the AI answer they were shown, what it cost, and whether they sent it on to the studio. Server key only.';

select public.presence_ledger_note(378, 'portal_ask');
