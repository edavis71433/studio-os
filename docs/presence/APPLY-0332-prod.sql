-- ===========================================================================
--  APPLY PACK - migration 0332  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 533 (the release refuses to go out until
--  the change ledger has 332). IDEMPOTENT ("if not exists", "create or replace"),
--  safe to re-run. Adds one new, empty table and one counting function; no
--  existing row is touched.
--
--  Why: builder list item 533. Every email leaves through one account at the email
--  service with one monthly allowance, shared by clients' websites, the studio's
--  invoices and every sign-in code. This counts each email the server sends, by
--  whose it is (the platform's own, a studio's own, a client's website), so Health
--  shows the month against the plan.
--
--  Who can read it: only the server's own key. Row security is on with no rules,
--  the public roles have no grants, and only the server's key may call the function.
--
--  If the deploy went first it would still be safe: each count would be refused and
--  ignored, no email waits on it, and Health would say the month couldn't be counted.
--  The release gate stops that order anyway.
--
--  Rollback (only if ever needed):
--    drop function if exists public.presence_email_count(text);
--    drop table if exists public.presence_email_months;
--    delete from public.presence_change_ledger where number = 332;   -- takes 0332 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0332_email_month_count.sql
-- ===========================================================================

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

-- check: the table is there and empty, row security on, the public roles can't touch either
select (select count(*) from public.presence_email_months) as rows,
       (select relrowsecurity from pg_class where oid = 'public.presence_email_months'::regclass) as row_security,
       has_table_privilege('anon', 'public.presence_email_months', 'select') as anon_can_read,
       has_table_privilege('authenticated', 'public.presence_email_months', 'select') as signed_in_can_read,
       has_function_privilege('anon', 'public.presence_email_count(text)', 'execute') as anon_can_count,
       has_function_privilege('authenticated', 'public.presence_email_count(text)', 'execute') as signed_in_can_count,
       has_function_privilege('service_role', 'public.presence_email_count(text)', 'execute') as server_can_count;

select public.presence_ledger_note(332, 'email_month_count');
