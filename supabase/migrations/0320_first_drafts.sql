-- rollback: drop table if exists public.presence_first_drafts;
--   delete from public.presence_change_ledger where number = 320;   -- takes 0320 out of the change ledger, so the next release stops and asks for it
--
-- ── One first draft per new site (builder list item 453) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 453 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, the first draft still checks
-- for a draft already accepted, so only two tries at the very same moment could both write.
--
-- WHY (Nov 29 2026 review, file 01 finding 10, verified in file 16-verification-b claim 31)
--   + New site's first draft takes about half a minute. When the connection dropped, Try again
--   wrote a second set: every service and question twice, a second welcome post and photo, and
--   a second AI charge. The route kept no mark that a draft was under way or written.
--
-- WHAT CHANGES
--   presence_first_drafts: one row per site that has been sent for a first draft, keyed by the
--   site, so a second try can't take the same site at the same moment (the key refuses it).
--   `state` is writing while the draft is written, written once it landed, failed when it
--   didn't (then Try again may write it). `result` keeps what it holds, for the "already
--   written" answer. Only the server's own key reads or writes it: row security on, no rules,
--   no grants to the public roles. No row exists today, so no site changes.

create table if not exists public.presence_first_drafts (
  site_id uuid primary key references public.presence_sites(id) on delete cascade,
  state text not null default 'writing' check (state in ('writing', 'written', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result jsonb not null default '{}'::jsonb check (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 2048)
);

alter table public.presence_first_drafts enable row level security;
revoke all on table public.presence_first_drafts from anon, authenticated, public;

comment on table public.presence_first_drafts is
  'Builder item 453: + New site''s first draft, one per site: writing, written or failed, and what it wrote (presence/agency/first_draft.ts). Server key only.';

select public.presence_ledger_note(320, 'first_drafts');
