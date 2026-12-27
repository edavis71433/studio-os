-- ===========================================================================
--  APPLY PACK - migration 0555  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round eight's safety fixes (the release refuses to go out until the change
--  ledger has 555). IDEMPOTENT (the kind is added only once), safe to re-run. Adds one kind to the
--  notices' list of kinds; no row changes.
--
--  Why: review 07 finding 1. A client the studio lets run their own site can buy, renew or move in
--  a domain on the studio's Name.com account. Now each one puts a line on the studio's Needs you
--  (kind domain_spend). Buying domains is off today (the studio's Name.com account isn't set up).
--
--  If the deploy went first: the line would be refused and the studio not told; nothing else
--  changes. The release gate stops that order.
--
--  Rollback: none needed. The kind may stay on the list; it holds nothing on its own. Its number stays in the change ledger.
--
--  Covers: supabase/migrations/0555_domain_spend_notice.sql
-- ===========================================================================

do $$
declare
  want text[] := array['domain_spend'];
  have text[];
begin
  select coalesce(array_agg(distinct m[1]), '{}') into have
    from pg_constraint c
    cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
   where c.conrelid = 'public.presence_plan_notices'::regclass and c.conname = 'presence_plan_notices_kind_check';
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.presence_plan_notices drop constraint if exists presence_plan_notices_kind_check;
  execute format('alter table public.presence_plan_notices add constraint presence_plan_notices_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k));
end $$;

select public.presence_ledger_note(555, 'domain_spend_notice');
