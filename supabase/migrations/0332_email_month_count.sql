-- rollback: drop function if exists public.presence_email_count(text); drop table if exists public.presence_email_months;
--   delete from public.presence_change_ledger where number = 332;   -- takes 0332 out of the change ledger, so the next release stops and asks for it
--
-- ── The month's emails, counted against the email plan (builder list item 533) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 533 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, each count is refused and
-- ignored, and Health says the month couldn't be counted. No email waits on it.
--
-- WHY (Nov 29 2026 whole-product check, 18-holistic-platform.md gap 6)
--   Every email leaves through one account at the email service with one monthly allowance:
--   a client's update, a booking confirmation, Eric's invoices and every sign-in code. On a
--   paid plan with pay-as-you-go switched off, sending stops for everyone at the allowance,
--   and one busy site can use it up in ten days. Nothing showed how much of it was used.
--
-- WHAT CHANGES
--   presence_email_months: one row per month (its first day, UTC), with how many emails went
--   out that month from the platform's own mail, from studios' own business mail and from
--   clients' websites. presence_email_count(kind) adds one to this month's row; the server
--   calls it after the email service takes an email. Only the server's own key reads, writes
--   or calls them: row security on, no rules, no grants to the public roles.

create table if not exists public.presence_email_months (
  month date primary key,
  platform_sent integer not null default 0 check (platform_sent >= 0),
  studio_sent integer not null default 0 check (studio_sent >= 0),
  client_sent integer not null default 0 check (client_sent >= 0),
  updated_at timestamptz not null default now()
);

alter table public.presence_email_months enable row level security;
revoke all on table public.presence_email_months from anon, authenticated, public;

create or replace function public.presence_email_count(p_kind text)
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_kind is null or p_kind not in ('platform', 'studio', 'client') then return; end if;
  insert into public.presence_email_months as m (month, platform_sent, studio_sent, client_sent)
  values (date_trunc('month', now() at time zone 'utc')::date,
          (p_kind = 'platform')::int, (p_kind = 'studio')::int, (p_kind = 'client')::int)
  on conflict (month) do update set
    platform_sent = m.platform_sent + excluded.platform_sent,
    studio_sent = m.studio_sent + excluded.studio_sent,
    client_sent = m.client_sent + excluded.client_sent,
    updated_at = now();
end;
$$;

revoke all on function public.presence_email_count(text) from public, anon, authenticated;
grant execute on function public.presence_email_count(text) to service_role;

comment on table public.presence_email_months is
  'Builder item 533: emails sent each month, by whose they are (platform, studio, client sites), for Health''s count against the email plan. Server key only.';

select public.presence_ledger_note(332, 'email_month_count');
