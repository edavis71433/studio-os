-- ── A payment plan's later parts can go by themselves (sales item 238) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS SALES ITEM 238 (the release refuses to go out until
-- production's change ledger has this number). Until it lands nothing goes by itself: the parts
-- wait for the studio's Send, as before, and the switch saves nothing.
--
-- WHY (Nov 29 2026 review, file 04 finding 18)
--   A plan's later parts are made unsent, when the client signs a proposal paid in parts or when a
--   plan is set up on the deal. Nothing sent them: a few days before each date the studio was asked
--   "Send it?", and nothing went until it pressed Send. HoneyBook and Squarespace both send on a
--   schedule.
--
-- WHAT CHANGES
--   presence_invoices.send_on_due: this unsent part goes by itself a few days before its date
--   (commerce/lifecycle.ts runPlanPartsByThemselves). Off for every invoice there is; the plan's
--   switch sets it on the parts it makes, and Change on an invoice turns it on or off. A small index
--   serves the scheduled run's read. No row changes.

alter table public.presence_invoices add column if not exists send_on_due boolean not null default false;
comment on column public.presence_invoices.send_on_due is
  'Sales item 238: this unsent payment plan part goes by itself a few days before its due date, once (the pay link is the claim).';
create index if not exists presence_invoices_send_on_due_idx
  on public.presence_invoices (due_date)
  where send_on_due and status = 'open' and stripe_url is null and deleted_at is null;

select public.presence_ledger_note(452, 'plan_parts_by_themselves');
-- rollback: drop index if exists public.presence_invoices_send_on_due_idx; alter table public.presence_invoices drop column if exists send_on_due;
--   delete from public.presence_change_ledger where number = 452;   -- takes 0452 out of the change ledger, so the next release stops and asks for it
