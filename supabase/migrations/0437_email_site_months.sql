-- rollback:
--   drop function if exists public.presence_site_email_count(uuid);
--   drop table if exists public.presence_email_site_months;
--   delete from public.presence_change_ledger where number = 437;   -- takes 0437 out of the change ledger, so the next release stops and asks for it
--
-- ── Emails sent, counted per website too (builder item 373) ──
-- Safe to apply before or after the release that ships item 373; the release gate waits for it.
-- Until it is applied, the count per website is skipped (the server ignores the missing
-- function) and Usage says the emails aren't counted yet.
--
-- WHY (the Nov 29 review, file 06)
--   Usage shows what each client costs: publishes, AI, map scans. Emails were counted only for
--   the whole platform each month (0332, presence_email_months), so a client's emails had no
--   number, and nothing set the cost beside what the client pays.
--
-- WHAT CHANGES
--   presence_email_site_months: one row per website per month, how many emails went out for it.
--     Written only by presence_site_email_count (the email sender, service role); row rules on,
--     nothing granted to anon or signed-in people.
--   presence_site_email_count(p_site): adds one to this month's row (UTC month).

create table if not exists public.presence_email_site_months (
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  month date not null,
  sent integer not null default 0 check (sent >= 0),
  primary key (site_id, month)
);
alter table public.presence_email_site_months enable row level security;
revoke all on public.presence_email_site_months from anon, authenticated;
comment on table public.presence_email_site_months is
  'Builder item 373: emails sent for each website each month (UTC), for Usage''s cost per client. Written by presence_site_email_count only.';

create or replace function public.presence_site_email_count(p_site uuid)
returns void
language sql
security definer
set search_path = public
as $count$
  insert into public.presence_email_site_months (site_id, month, sent)
  values (p_site, date_trunc('month', now() at time zone 'utc')::date, 1)
  on conflict (site_id, month) do update set sent = public.presence_email_site_months.sent + 1;
$count$;
revoke all on function public.presence_site_email_count(uuid) from public, anon, authenticated;
grant execute on function public.presence_site_email_count(uuid) to service_role;

select public.presence_ledger_note(437, 'email_site_months');
