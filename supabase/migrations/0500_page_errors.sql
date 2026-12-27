-- ── A page's script errors are kept beside the server's crashes (builder item 510) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 510 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, a page's report is answered and
-- not kept, and the Health page's crash list shows the server's crashes only.
--
-- WHY (Nov 29 2026 review, file 07, section 16)
--   The server's crash list catches a request that crashes. A script error in a browser was kept
--   nowhere: a page that breaks for a client on an old phone was never seen.
--
-- WHAT CHANGES
--   ops_page_errors: one row per script error a page reported (routes/page_errors.ts): which page
--   (its path alone), what the error said and where (file and line), whether it was a promise
--   left unanswered, a coarse browser name ("Safari 18") and the server's version. Nothing
--   personal: no person, no address, no link's query, no email, no long number, no id. Kept 30
--   days (ops/retention.ts). Its own table, not ops_errors, so a browser that throws never sounds
--   the server's crash alarm, whose counts read ops_errors alone. Read and written by the server
--   only: row level security on, with no policy, so no signed-in person or visitor reads it.

create table if not exists public.ops_page_errors (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  page text not null,
  what text not null,
  source text,
  line integer,
  col integer,
  kind text not null default 'error' check (kind in ('error', 'rejection')),
  browser text,
  version text
);
create index if not exists ops_page_errors_created_at_idx on public.ops_page_errors (created_at desc);
alter table public.ops_page_errors enable row level security;
revoke all on table public.ops_page_errors from anon, authenticated;
comment on table public.ops_page_errors is
  'Builder item 510: script errors the app''s pages reported (routes/page_errors.ts), scrubbed of anything personal; kept 30 days; the server reads and writes it, nobody else.';

-- the API server learns of the new table now, not at its next reload
notify pgrst, 'reload schema';

select public.presence_ledger_note(500, 'page_errors');
-- rollback: drop table if exists public.ops_page_errors; (the server then keeps no page errors and lists the server's crashes only)
--   delete from public.presence_change_ledger where number = 500;   -- takes 0500 out of the change ledger, so the next release stops and asks for it
