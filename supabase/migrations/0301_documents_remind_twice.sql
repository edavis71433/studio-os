-- 0301 — Remind on the Documents page: one, then one more a week later (sales item 218,
-- Nov 29 2026 review).
--
-- presence_proposals, presence_estimates, presence_contracts
--   remind_count   how many reminders the studio sent by hand from the Documents page (0, 1 or
--                  2). The guard rides the write (remind_count=eq.<what it was>), so two presses
--                  at once send one reminder. reminded_at (0291) stays the day of the latest one.
-- A document reminded before this ran has reminded_at and no count: it counts as one (the
-- update below, and remindCount in routes/documents_list.ts for any row it misses).
-- Production on Nov 29 2026: no document had been reminded yet, so the update changes nothing.
-- No status list, deal-event kind or notice kind changes: history lines ride kind='note' rows.

alter table public.presence_proposals add column if not exists remind_count smallint not null default 0;
alter table public.presence_estimates add column if not exists remind_count smallint not null default 0;
alter table public.presence_contracts add column if not exists remind_count smallint not null default 0;

alter table public.presence_proposals drop constraint if exists presence_proposals_remind_count_check;
alter table public.presence_proposals add constraint presence_proposals_remind_count_check check (remind_count between 0 and 9);
alter table public.presence_estimates drop constraint if exists presence_estimates_remind_count_check;
alter table public.presence_estimates add constraint presence_estimates_remind_count_check check (remind_count between 0 and 9);
alter table public.presence_contracts drop constraint if exists presence_contracts_remind_count_check;
alter table public.presence_contracts add constraint presence_contracts_remind_count_check check (remind_count between 0 and 9);

update public.presence_proposals set remind_count = 1 where reminded_at is not null and remind_count = 0;
update public.presence_estimates set remind_count = 1 where reminded_at is not null and remind_count = 0;
update public.presence_contracts set remind_count = 1 where reminded_at is not null and remind_count = 0;

comment on column public.presence_proposals.remind_count is
  'Sales item 218: reminders sent by hand from the Documents page; two at most, a week apart.';
comment on column public.presence_estimates.remind_count is
  'Sales item 218: reminders sent by hand from the Documents page; two at most, a week apart.';
comment on column public.presence_contracts.remind_count is
  'Sales item 218: reminders sent by hand from the Documents page; two at most, a week apart.';

-- rollback:
--   alter table public.presence_proposals drop constraint if exists presence_proposals_remind_count_check, drop column if exists remind_count;
--   alter table public.presence_estimates drop constraint if exists presence_estimates_remind_count_check, drop column if exists remind_count;
--   alter table public.presence_contracts drop constraint if exists presence_contracts_remind_count_check, drop column if exists remind_count;
--   delete from public.presence_change_ledger where number = 301;   -- takes 0301 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(301, 'documents_remind_twice');
