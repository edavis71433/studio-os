-- ── The studio hears when a client spends its money on a domain (round eight, review 07 #1) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ROUND EIGHT'S SAFETY FIXES (the release refuses to go out
-- until production's change ledger has this number). Until it lands, the notice below is refused
-- by the database and the studio is not told; the purchase itself is not affected.
--
-- WHY
--   A client the studio lets run their own site can buy, renew or move in a domain on the studio's
--   Name.com account (builder item 519). Nothing told the studio: the only trace was a line in that
--   site's history. Now each one puts a line on the studio's Needs you, kind domain_spend, on the
--   studio's own site (routes/domain_shop.ts tellStudio).
--
-- WHAT CHANGES
--   One more kind on the notices' list of kinds. Every kind already on the list stays. No row
--   changes.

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

-- rollback: none needed (the kind 'domain_spend' may stay on the list: it holds nothing on its own). Its number stays in the change ledger.

select public.presence_ledger_note(555, 'domain_spend_notice');
