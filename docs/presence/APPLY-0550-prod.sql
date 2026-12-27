-- ===========================================================================
--  APPLY PACK - migration 0550  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships the money fixes of Dec 13 (finding L03 #2). IDEMPOTENT (the column is added only
--  once; the fill only touches lapsed plans with no date), safe to re-run.
--
--  Why: a lapsed plan's 60 days counted from updated_at, which the sweep's own hourly stamp moves
--  through the touch trigger, so the count never passed a day: "Your subscription has ended" every
--  month for good, and the hosting never came down. The lapse now has its own date.
--
--  What it changes: one new empty column on presence_entitlements. A plan already lapsed gets
--  today as its date (none was lapsed on Dec 13). Nothing else.
--
--  If the deploy went first: the sweep and the billing check try without the column and behave as
--  before (the old fault stays until this runs). The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_entitlements drop column if exists lapsed_at;
--    delete from public.presence_change_ledger where number = 550;   -- takes 0550 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0550_plan_lapsed_at.sql
-- ===========================================================================

alter table public.presence_entitlements add column if not exists lapsed_at timestamptz;
comment on column public.presence_entitlements.lapsed_at is
  'Dec 13 2026 review, L03 #2: when the plan lapsed. The 60-day wind-down and the lapse emails count from it, not from updated_at (which the hourly sweep stamp moves). Cleared when the plan is active again.';
update public.presence_entitlements set lapsed_at = now() where status = 'lapsed' and lapsed_at is null;

notify pgrst, 'reload schema';

select public.presence_ledger_note(550, 'plan_lapsed_at');
