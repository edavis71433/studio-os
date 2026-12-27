-- ── A sharing switch is one row, and the newest one counts (builder 691, review L10 #4) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ROUND NINE'S PORTAL AND SIGN-IN FIXES (the release refuses
-- to go out until production's change ledger has this number). Safe before or after the deploy:
-- the new code writes '*' and reads the newest row of either kind.
--
-- WHY
--   A whole-surface switch on Sharing ("what a reviewer sees") was saved with item_id null and
--   "merge on (site_id, surface, item_id)". In Postgres two nulls never clash on a plain unique
--   rule, so every press added a new row, and the read kept whichever came last in storage order.
--   A "Hidden" could read back "Visible": internal notes shown to a client reviewer.
--
-- WHAT CHANGES
--   For each site and surface, of its whole-surface rows (item_id null, or '*' written by the new
--   code) only the newest is kept, and it is stored as item_id '*', which the unique rule does
--   match. Per-item switches are untouched.

with ranked as (
  select id, row_number() over (partition by site_id, surface order by updated_at desc, created_at desc, id desc) as n
  from public.presence_item_shares
  where item_id is null or item_id = '*'
)
delete from public.presence_item_shares s using ranked r where s.id = r.id and r.n > 1;

update public.presence_item_shares set item_id = '*' where item_id is null;

-- rollback: update public.presence_item_shares set item_id = null where item_id = '*';
--           (the spare rows it removed were older presses of the same switch)
--           delete from public.presence_change_ledger where number = 580;   -- takes 0580 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(580, 'item_shares_one_row');
