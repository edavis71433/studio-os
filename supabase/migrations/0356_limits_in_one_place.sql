-- 0356 — The limits that stop every client at once, in one place (builder item 551, whole-product
-- check of Nov 29 2026, operations gap 15 and platform gap 15).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 356 in the ledger. Until it
-- lands, Health's two new cards say their readings couldn't be loaded, the limits watch does
-- nothing, the app's call count waits in each worker, and changing the site limit saves the
-- number without who changed it. Nothing else changes.
--
-- WHY
--   Hosting credits, the email service's monthly allowance and the database's monthly calls each
--   stop every client at once, and only hosting had a card on Health. Now the email service's own
--   count for the month (it says it on its answer to every email), the database's size and the
--   files' size, and the app's own calls this month are kept on the platform's one ops row, shown
--   on Health beside hosting, and watched once a day: one email to the platform the first time in
--   a month a pool turns amber (75%) or red (90%) (lib/usage_meters.ts, ops/limits_watch.ts).
--   And the studio's own plan stopped at 25 sites, set once by hand, with no warning and no screen
--   to change it. The Usage page now warns from 80% in use, and the platform's owner changes the
--   number there (agency/routes.ts PUT /agency/site-limit), never below the sites in use.
--
-- WHAT CHANGES
--   presence_ops_state (the platform's one row, id 1):
--     email_use          the email service's figure: {used, daily, at} (daily only on its free plan)
--     calls_month        the app's calls this month: {month, calls, since, at}
--     db_use             the database's size and the files' size: {db_bytes, files_bytes, at}
--     limits_checked_at  when the limits watch last looked
--     limits_told        what it last emailed, per pool: {email: {period, level, at}, database: …}
--   presence_agencies.client_limit_set   the last change to the site limit: {from, to, by, at}
--   Two functions, closed to everyone but the service role:
--     presence_usage_note(p_calls, p_email)   adds a worker's calls to the month's count and keeps
--                                             the newest email figure, on the one row
--     presence_usage_sizes()                  the database's size and the files' size, read-only
--   Both tables keep their grants: row-level security on and no policy, the service role only
--   (checked on production Nov 30 2026). Nothing is backfilled.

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

-- rollback: drop function if exists public.presence_usage_note(integer, jsonb); drop function if exists public.presence_usage_sizes();
--   alter table public.presence_ops_state drop column if exists email_use, drop column if exists calls_month,
--   drop column if exists db_use, drop column if exists limits_checked_at, drop column if exists limits_told;
--   alter table public.presence_agencies drop column if exists client_limit_set;
--   Health's two cards then say their readings couldn't be loaded, and the watch does nothing.
--   delete from public.presence_change_ledger where number = 356;   -- takes 0356 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(356, 'limits_in_one_place');
