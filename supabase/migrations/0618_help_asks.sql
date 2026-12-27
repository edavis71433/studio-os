-- rollback: drop table if exists public.presence_help_asks;
--           (the kept questions go with it; Ask for help still answers from the written help,
--           and says it isn't sure, with Send my question, where it would have asked AI)
--           delete from public.presence_change_ledger where number = 618;   -- takes 0618 out of the change ledger, so the next release stops and asks for it
--
-- ── Ask for help keeps the questions people ask (builder list item 797) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 797 (the release refuses to go out until production's
-- change ledger has this number). Until it lands, Ask for help answers from the written help as
-- before and never calls AI, because it can't count the day's limit.
--
-- WHY (Eric, Dec 15 2026: "Yes, add it")
--   "i want this whole thing to be intuitive and have them not need help as much as possible."
--   Ask for help answers any wording from Studio OS's own written help. When the words alone
--   don't settle which answer is meant, a small AI model picks one of the written answers, never
--   writing one. That costs a little, so each person may have it do so a set number of times a
--   day, counted from these rows. The rows also show Studio OS which questions found no answer,
--   so the missing answers can be written.
--
-- WHAT CHANGES
--   presence_help_asks: one row each time someone presses Ask.
--     asked_by    who asked (their sign-in's id), for their own daily count
--     question    what they asked, as they wrote it
--     page        the page they asked from, such as /invoices.html (no address, no query)
--     answer_id   the written answer given, such as 'hours' or 'howto:logo'; null when none was
--     outcome     'answered', 'unsure' (it said it wasn't sure and offered Send my question) or
--                 'failed' (the AI call failed; the written help's own answer, if any, stood)
--     via         'words' (the written help's own words found it) or 'ai' (AI picked it)
--     cost_cents  what the AI call cost, from the tokens it reports; 0 for 'words'
--   Rows older than 90 days are cleared by the deletion sweep (commerce/deletion.ts). Only the
--   server's own key reads or writes it: row security on, no rules, no grants to the public roles.
--   No existing row is touched.

create table if not exists public.presence_help_asks (
  id uuid primary key default gen_random_uuid(),
  asked_by text not null check (char_length(asked_by) between 1 and 320),
  question text not null check (char_length(question) between 1 and 600),
  page text check (page is null or char_length(page) <= 200),
  answer_id text check (answer_id is null or char_length(answer_id) <= 80),
  outcome text not null check (outcome in ('answered', 'unsure', 'failed')),
  via text not null check (via in ('words', 'ai')),
  cost_cents numeric(8,3) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists presence_help_asks_by_idx on public.presence_help_asks (asked_by, created_at desc);
create index if not exists presence_help_asks_when_idx on public.presence_help_asks (created_at desc);

alter table public.presence_help_asks enable row level security;
revoke all on table public.presence_help_asks from anon, authenticated, public;
grant all on table public.presence_help_asks to service_role;

comment on table public.presence_help_asks is
  'Builder item 797 (0618): one row each time someone presses Ask in Ask for help: the question, the page, the written answer given (if any), whether AI picked it and what that cost. Counts each person''s daily AI limit. Server key only; cleared after 90 days.';

select public.presence_ledger_note(618, 'help_asks');
