-- ===========================================================================
--  APPLY PACK - migration 0580  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round nine's portal and sign-in fixes (the release refuses to go out until
--  the change ledger has 580). IDEMPOTENT: a second run finds one row per switch and changes
--  nothing. Safe before or after the deploy.
--
--  Why: builder 691 (review L10 #4). A whole-surface sharing switch added a new row on every
--  press, and which row counted was luck, so a "Hidden" could read back "Visible". This keeps
--  the newest row of each switch, stored as item_id '*', and removes the older presses.
--
--  Covers: supabase/migrations/0580_item_shares_one_row.sql
--
--  Check after: this returns no rows.
--    select site_id, surface, count(*) from public.presence_item_shares
--    where item_id is null or item_id = '*' group by 1, 2 having count(*) > 1;
-- ===========================================================================

with ranked as (
  select id, row_number() over (partition by site_id, surface order by updated_at desc, created_at desc, id desc) as n
  from public.presence_item_shares
  where item_id is null or item_id = '*'
)
delete from public.presence_item_shares s using ranked r where s.id = r.id and r.n > 1;

update public.presence_item_shares set item_id = '*' where item_id is null;

select public.presence_ledger_note(580, 'item_shares_one_row');
