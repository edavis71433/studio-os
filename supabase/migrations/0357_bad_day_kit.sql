-- 0357 — A kit for a bad day: one notice on every client's portal, and "If I can't work"
-- (builder item 548, whole-product check of Nov 29 2026, the operations and trust check).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 357 in the ledger. Until it
-- lands, the Health page's two new parts show with nothing written and say a save couldn't save,
-- and the portal shows no notice. Nothing else changes.
--
-- WHY
--   When something goes wrong for every client at once, the only way to tell them was email,
--   which may be the thing that's down. Now the platform's owner writes one short notice on the
--   Health page and every client's portal shows it at the top (lib/portal_notice.ts).
--   And every account Studio OS runs on was in one person's name with no second key. Health's
--   "If I can't work" part now lists each account, what stops without it, the second person who
--   can get in and where the recovery codes are kept: the owner's words, never the codes, and a
--   line that looks like a code is refused (lib/outside_accounts.ts).
--
-- WHAT CHANGES
--   presence_ops_state.portal_notice   the notice: {text, tone, until, set_by, set_at}, or empty
--   platform_account_backups           one row per account: the second person, where the codes are
--                                      kept, when and by whom. Row-level security on, no policy and
--                                      no grant to the public roles: the server's key only, as
--                                      platform_account_checks (0267).
--   presence_ops_state keeps its grants (row-level security on, no policy, the service role only).
--   No function is added. Nothing is backfilled.

alter table public.presence_ops_state add column if not exists portal_notice jsonb;
comment on column public.presence_ops_state.portal_notice is
  'Builder item 548: the notice at the top of every client''s portal, set on the Health page: {text, tone, until, set_by, set_at}. Empty: none.';

create table if not exists public.platform_account_backups (
  account text primary key check (account ~ '^[a-z][a-z0-9_]{1,30}$'),
  second_person text not null default '' check (char_length(second_person) <= 200),
  codes_kept text not null default '' check (char_length(codes_kept) <= 200),
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
alter table public.platform_account_backups enable row level security;
revoke all on table public.platform_account_backups from anon, authenticated, public;
comment on table public.platform_account_backups is
  'Builder item 548: for each account Studio OS runs on, the second person who can get in and where the recovery codes are kept, in the owner''s words. Never the codes. Server key only.';

-- rollback: drop table if exists public.platform_account_backups;
--   alter table public.presence_ops_state drop column if exists portal_notice;
--   The Health page's two parts then show with nothing written, and the portal shows no notice.
--   delete from public.presence_change_ledger where number = 357;   -- takes 0357 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(357, 'bad_day_kit');
