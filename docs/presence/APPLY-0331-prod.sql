-- ===========================================================================
--  APPLY PACK - migration 0331  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 532 (the release refuses to go out until
--  the change ledger has 331). IDEMPOTENT (column "if not exists", constraints
--  dropped and added again), safe to re-run. Production's do-not-email list holds
--  no rows today; on a database that has some, each one becomes 'all', exactly
--  what it meant before.
--
--  Why: builder list item 532. The do-not-email list was one table keyed by the
--  address alone, so someone who unsubscribed from one business's updates was
--  dropped from every business's mail. Now each row says whose mail it stops:
--  'all' (bounces, spam reports, and links sent before this change), 'platform'
--  (the platform's own mail) or a site's id (that business only).
--
--  Who can read it: only the server's own key, as before. Row security stays on
--  with no rules, and the public roles have no grants.
--
--  If the deploy went first it would still be safe: an unsubscribe would be saved
--  the old way, which stops every business's mail, never fewer. The release gate
--  stops that order anyway.
--
--  Rollback (only if ever needed, after the code that reads scope is rolled back):
--    delete from public.suppressed_emails where scope <> 'all';
--    alter table public.suppressed_emails drop constraint if exists suppressed_emails_hard_is_all;
--    alter table public.suppressed_emails drop constraint if exists suppressed_emails_scope_ok;
--    alter table public.suppressed_emails drop constraint if exists suppressed_emails_pkey;
--    alter table public.suppressed_emails add constraint suppressed_emails_pkey primary key (email);
--    alter table public.suppressed_emails drop column if exists scope;
--    delete from public.presence_change_ledger where number = 331;   -- takes 0331 out of the change ledger, so the next release stops and asks for it
--    -- A later change built on this: after its own pack, run 0556's again too. Its number stays in the ledger.
--
--  Covers: supabase/migrations/0331_unsubscribe_per_business.sql
-- ===========================================================================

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

-- check: the key is (email, scope), every row has a scope, and the public roles still can't touch it
select (select pg_get_constraintdef(oid) from pg_constraint where conname = 'suppressed_emails_pkey' and conrelid = 'public.suppressed_emails'::regclass) as key,
       (select count(*) from public.suppressed_emails) as rows,
       (select count(*) from public.suppressed_emails where scope = 'all') as rows_for_everyone,
       (select relrowsecurity from pg_class where oid = 'public.suppressed_emails'::regclass) as row_security,
       has_table_privilege('anon', 'public.suppressed_emails', 'select') as anon_can_read,
       has_table_privilege('authenticated', 'public.suppressed_emails', 'select') as signed_in_can_read,
       has_table_privilege('service_role', 'public.suppressed_emails', 'insert') as server_can_write;

select public.presence_ledger_note(331, 'unsubscribe_per_business');
