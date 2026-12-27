-- 0358 — "Deleted" means gone after 30 days, an enquiry can come back, and a person can be erased
-- (builder item 546, whole-product check of Nov 29 2026, the operations and trust check).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 358 in the ledger. Until it
-- lands, deleting an enquiry removes it for good at once as before, Recently deleted says its
-- enquiries couldn't be read, and an erasure leaves no line behind. Nothing else changes.
--
-- WHY
--   An enquiry was deleted at once with no way back, while deals, contacts and to-dos had a
--   30-day Recently deleted; and those, once past 30 days, stayed in the database for good. Every
--   client site's privacy page promises a visitor can ask to have their message, booking or
--   review deleted, and there was no way to do it. Now a deleted enquiry is kept here for 30 days,
--   whole, with its files, and can be restored as it was (lib/deleted_rows.ts); a daily sweep
--   removes what has been deleted for 30 days (lib/deleted_sweep.ts), keeping a deal that carries
--   an invoice or a signed agreement; and "Erase this person" removes a person and what they sent,
--   booked and wrote, for good, leaving one line here that says it happened, with counts only.
--
-- WHAT CHANGES
--   presence_deleted_rows   a deleted enquiry, kept for 30 days: the whole row, the files it
--                           points at, when and by whom. One per enquiry.
--   presence_erasures       one line per "Erase this person": the site, when, by whom, and how
--                           many of each kind went. Never the person's name or details.
--   Both: row-level security on, no policy, no grant to the public roles: the server's key only.
--   Nothing is backfilled. No function is added.

create table if not exists public.presence_deleted_rows (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  kind text not null check (kind in ('enquiry')),
  row_id uuid not null,
  row jsonb not null,
  files jsonb not null default '[]'::jsonb,
  deleted_at timestamptz not null default now(),
  deleted_by text not null default '' check (char_length(deleted_by) <= 200),
  unique (kind, row_id)
);
create index if not exists presence_deleted_rows_site_idx on public.presence_deleted_rows (site_id, kind, deleted_at desc);
create index if not exists presence_deleted_rows_age_idx on public.presence_deleted_rows (deleted_at);
alter table public.presence_deleted_rows enable row level security;
revoke all on table public.presence_deleted_rows from anon, authenticated, public;
comment on table public.presence_deleted_rows is
  'Builder item 546: a deleted enquiry kept whole for 30 days, with its files, so it can be restored as it was; the daily sweep removes it after that. Server key only.';

create table if not exists public.presence_erasures (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  erased_at timestamptz not null default now(),
  erased_by text not null default '' check (char_length(erased_by) <= 200),
  counts jsonb not null default '{}'::jsonb
);
create index if not exists presence_erasures_site_idx on public.presence_erasures (site_id, erased_at desc);
alter table public.presence_erasures enable row level security;
revoke all on table public.presence_erasures from anon, authenticated, public;
comment on table public.presence_erasures is
  'Builder item 546: one line per "Erase this person": when, by whom, and how many of each kind went. Never the person''s details. Server key only.';

-- rollback: drop table if exists public.presence_erasures; drop table if exists public.presence_deleted_rows;
--   (enquiries kept for 30 days are lost with it: restore any first)
--   delete from public.presence_change_ledger where number = 358;   -- takes 0358 out of the change ledger, so the next release stops and asks for it
--   -- A later change built on this: after its own pack, run 0640's again too. Its number stays in the ledger.

select public.presence_ledger_note(358, 'deleted_means_gone');
