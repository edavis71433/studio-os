-- rollback: delete from public.suppressed_emails where scope <> 'all';
--           alter table public.suppressed_emails drop constraint if exists suppressed_emails_hard_is_all;
--           alter table public.suppressed_emails drop constraint if exists suppressed_emails_scope_ok;
--           alter table public.suppressed_emails drop constraint if exists suppressed_emails_pkey;
--           alter table public.suppressed_emails add constraint suppressed_emails_pkey primary key (email);
--           alter table public.suppressed_emails drop column if exists scope;
--           delete from public.presence_change_ledger where number = 331;   -- takes 0331 out of the change ledger, so the next release stops and asks for it
--           -- A later change built on this: after its own pack, run 0556's again too. Its number stays in the ledger.
--
-- ── Each business keeps its own unsubscribe list (builder list item 532) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 532 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, an unsubscribe is still saved
-- the old way, which stops every business's mail, never fewer.
--
-- WHY (Nov 29 2026 whole-product check, 18-holistic-platform.md gap 5)
--   The do-not-email list was one table keyed by the address alone. Someone who unsubscribed
--   from the plumber's updates was silently dropped from the bakery's list, its review requests
--   and its follow-ups too, for good, though they signed up there, and no page could tell the
--   bakery why. "Start emails again" on one business's email started all of them again.
--
-- WHAT CHANGES
--   suppressed_emails.scope says whose mail an address stopped:
--     'all'       every business: a bounce or a spam report (they protect the one sending
--                 address everyone shares), or an unsubscribe from a link sent before this
--                 change, which didn't say whose mail it came from;
--     'platform'  the platform's own mail;
--     <site id>   that business's mail only.
--   The key becomes (email, scope), so one address can be on several businesses' lists.
--   Every row there now becomes 'all', exactly what it meant. Production holds no rows today.
--   A bounce or a spam report may only sit on 'all'. Row security stays on with no rules:
--   only the server's own key reads or writes it, as before.

alter table public.suppressed_emails add column if not exists scope text not null default 'all';

alter table public.suppressed_emails drop constraint if exists suppressed_emails_pkey;
alter table public.suppressed_emails add constraint suppressed_emails_pkey primary key (email, scope);

alter table public.suppressed_emails drop constraint if exists suppressed_emails_scope_ok;
alter table public.suppressed_emails add constraint suppressed_emails_scope_ok
  check (scope in ('all', 'platform') or scope ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

alter table public.suppressed_emails drop constraint if exists suppressed_emails_hard_is_all;
alter table public.suppressed_emails add constraint suppressed_emails_hard_is_all
  check (coalesce(reason, 'opt_out') = 'opt_out' or scope = 'all');

comment on column public.suppressed_emails.scope is
  'Builder item 532: whose mail this address stopped: all (bounces, spam reports, old links), platform (the platform''s own mail) or a site id (that business only). _shared/email_infra.ts.';

select public.presence_ledger_note(331, 'unsubscribe_per_business');
