-- ===========================================================================
-- APPLY-0437 (production): emails sent, counted per website too (builder item 373)
-- Run in the Supabase SQL editor for production before the release that ships item 373.
-- Covers: supabase/migrations/0437_email_site_months.sql
-- ===========================================================================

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


-- check: the table and the function are there, and only the server may call it
select count(*) = 1 as email_site_months_table from information_schema.tables where table_schema = 'public' and table_name = 'presence_email_site_months';
select has_function_privilege('anon', 'public.presence_site_email_count(uuid)', 'execute') = false as anon_cannot_count;

select public.presence_ledger_note(437, 'email_site_months');
