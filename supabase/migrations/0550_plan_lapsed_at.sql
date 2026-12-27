-- ── The day a plan lapsed, in its own column (Dec 13 2026 review, L03 #2) ─────────────
-- APPLY BEFORE THE RELEASE THAT SHIPS IT (the release refuses to go out until production's
-- change ledger has this number). Until it lands, the plan sweep and the billing check read and
-- write plans as before (they try without the column when it isn't there).
--
-- WHY
--   A plan that lapses keeps its website up for 60 days, then the hosting comes down. The sweep
--   counted those days from the row's updated_at. But the same sweep stamps last_swept_at on every
--   row each hour (0091), the billing check stamps last_synced_at every 15 minutes, and the touch
--   trigger (0015) moves updated_at with every update. So the count was always about zero: the
--   client got "Your subscription has ended" every month for good, never the win-back or the "two
--   weeks left", and the hosting never came down (the studio kept paying for it). On Dec 13 no
--   plan on production was lapsed, so nobody has been sent those emails yet.
--
-- WHAT
--   presence_entitlements.lapsed_at: when the plan lapsed. Written once by the sweep or the billing
--   check when the status becomes lapsed, and cleared when it comes back. A plan already lapsed
--   when this runs starts its 60 days today: its updated_at says nothing, and today is never early.

alter table public.presence_entitlements add column if not exists lapsed_at timestamptz;
comment on column public.presence_entitlements.lapsed_at is
  'Dec 13 2026 review, L03 #2: when the plan lapsed. The 60-day wind-down and the lapse emails count from it, not from updated_at (which the hourly sweep stamp moves). Cleared when the plan is active again.';
update public.presence_entitlements set lapsed_at = now() where status = 'lapsed' and lapsed_at is null;

-- the API server learns of the new column now, not at its next reload
notify pgrst, 'reload schema';

select public.presence_ledger_note(550, 'plan_lapsed_at');
-- rollback: alter table public.presence_entitlements drop column if exists lapsed_at;
--   (the sweep then counts from updated_at again, the old fault)
--   delete from public.presence_change_ledger where number = 550;   -- takes 0550 out of the change ledger, so the next release stops and asks for it
