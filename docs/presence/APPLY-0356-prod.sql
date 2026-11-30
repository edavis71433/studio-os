-- ===========================================================================
--  APPLY PACK - migration 0356  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships builder item 551 (the release refuses to go out until production's ledger has 356).
--  SAFE TO RE-RUN: each column is added only if it isn't there, and both functions are replaced
--  as they are. It can run before or after APPLY-0355: neither touches the other's columns. If a
--  lower number is merged after this one, the release gate (which reads the newest number) can't
--  see it, so run that pack by hand before its release.
--
--  Why: hosting credits, the email service's monthly allowance and the database's monthly calls
--  each stop every client at once, and only hosting had a card on Health. This keeps the email
--  service's own count for the month, the database's sizes and the app's calls on the platform's
--  ops row, for two new Health cards and a daily watch that emails the platform once per level a
--  month. And it keeps who last changed a studio's site limit, which the platform's owner now does
--  on the Usage page. No grant changes on either table: both stay service-role only. The two new
--  functions are closed to everyone but the service role. Nothing is written.
--
--  Covers: supabase/migrations/0356_limits_in_one_place.sql
-- ===========================================================================

alter table public.presence_ops_state
  add column if not exists email_use jsonb,
  add column if not exists calls_month jsonb,
  add column if not exists db_use jsonb,
  add column if not exists limits_checked_at timestamptz,
  add column if not exists limits_told jsonb;
comment on column public.presence_ops_state.email_use is
  'Builder item 551: the email service''s own count for the month, from its answer to the newest email: {used, daily, at}.';
comment on column public.presence_ops_state.calls_month is
  'Builder item 551: the presence function''s calls this month, added up every few minutes by each worker: {month, calls, since, at}.';
comment on column public.presence_ops_state.db_use is
  'Builder item 551: the database''s size and the files'' size, read once a day: {db_bytes, files_bytes, at}.';

alter table public.presence_agencies add column if not exists client_limit_set jsonb;
comment on column public.presence_agencies.client_limit_set is
  'Builder item 551: the last change to client_limit, made by the platform''s owner on the Usage page: {from, to, by, at}.';

-- A worker's calls since it last wrote them down, added to this month's count (a new month starts
-- again from zero), and the email service's newest figure. The one row is made if it isn't there.
create or replace function public.presence_usage_note(p_calls integer default 0, p_email jsonb default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_month text := to_char(timezone('utc', now()), 'YYYY-MM');
  v_calls bigint := greatest(coalesce(p_calls, 0), 0);
  v_email jsonb := null;
begin
  if p_email is not null and jsonb_typeof(p_email) = 'object' and (p_email->>'used') ~ '^[0-9]{1,12}$' then
    v_email := jsonb_build_object('used', (p_email->>'used')::bigint,
      'daily', case when (p_email->>'daily') ~ '^[0-9]{1,12}$' then to_jsonb((p_email->>'daily')::bigint) else 'null'::jsonb end,
      'at', now());
  end if;
  insert into public.presence_ops_state (id) values (1) on conflict (id) do nothing;
  update public.presence_ops_state s set
    calls_month = case
      when v_calls = 0 then s.calls_month
      when s.calls_month is null or s.calls_month->>'month' is distinct from v_month
        then jsonb_build_object('month', v_month, 'calls', v_calls, 'since', now(), 'at', now())
      else s.calls_month || jsonb_build_object('calls', coalesce((s.calls_month->>'calls')::bigint, 0) + v_calls, 'at', now())
    end,
    email_use = coalesce(v_email, s.email_use)
  where s.id = 1;
end;
$$;
revoke all on function public.presence_usage_note(integer, jsonb) from public, anon, authenticated;
grant execute on function public.presence_usage_note(integer, jsonb) to service_role;

-- The database's size and the files' size, as the database counts them. Read-only.
create or replace function public.presence_usage_sizes()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'db_bytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'files_bytes', coalesce((select sum(coalesce((o.metadata->>'size')::bigint, 0)) from storage.objects o), 0));
$$;
revoke all on function public.presence_usage_sizes() from public, anon, authenticated;
grant execute on function public.presence_usage_sizes() to service_role;

-- Verify (expect 5 and 1 new columns, both functions the service role's alone, and the sizes):
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_ops_state'
          and column_name in ('email_use', 'calls_month', 'db_use', 'limits_checked_at', 'limits_told')) as ops_columns,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_agencies' and column_name = 'client_limit_set') as agency_column,
       has_function_privilege('anon', 'public.presence_usage_note(integer, jsonb)', 'execute') as anon_can_note,
       has_function_privilege('authenticated', 'public.presence_usage_sizes()', 'execute') as signed_in_can_size,
       has_function_privilege('service_role', 'public.presence_usage_sizes()', 'execute') as service_can_size,
       public.presence_usage_sizes() as sizes_now;

select public.presence_ledger_note(356, 'limits_in_one_place');
