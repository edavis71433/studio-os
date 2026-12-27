-- Builder 783b (Dec 19 2026): the studio's home on record, with its two walls.
-- A studio's own website and back office (Pipeline, Customers, Invoices, Inbox: every client's records)
-- live on one site, its home. It was guessed on every request from the studio's oldest Owner's sign-in
-- (lib/studio_home.ts); now the studio's row names it. reports/people-access-plan-2026-12-13.md, 2.2.
--   1. presence_agencies.home_site_id, unique: one home per studio, one studio per home
--   2. the two walls: a studio's home never goes on a studio's client list, and a site on any studio's
--      client list, its own studio's included, never becomes a home. A studio that could open another studio's book as a
--      client would read every one of that studio's clients.
--   3. filled in for each studio whose first active Owner's sign-in owns exactly one site (the rule the
--      code used, lib/studio_home.ts firstOwnerSites: their contact, or their address on the business);
--      anything else stays empty, and APPLY-0610's check lists it.
-- New studios get theirs when they are made (routes/admin.ts, sql/connect-studio-workspace.sql).
-- rollback: drop trigger if exists presence_agency_clients_not_a_home on public.presence_agency_clients;
--   drop trigger if exists presence_agencies_home_not_a_client on public.presence_agencies;
--   drop function if exists public.presence_agency_clients_not_a_home();
--   drop function if exists public.presence_agencies_home_not_a_client();
--   alter table public.presence_agencies drop column if exists home_site_id;
--   delete from public.presence_change_ledger where number = 610;   -- takes 0610 out of the change ledger, so the next release stops and asks for it

alter table public.presence_agencies add column if not exists home_site_id uuid references public.presence_sites(id) on delete set null;
comment on column public.presence_agencies.home_site_id is
  'Builder 783b (Dec 2026): the studio''s own website and back office, its home. Never on a studio''s client list.';
create unique index if not exists presence_agencies_home_site_key on public.presence_agencies (home_site_id) where home_site_id is not null;

-- wall 1: a home is never put on a client list, its own studio's included
create or replace function public.presence_agency_clients_not_a_home() returns trigger
  language plpgsql security definer set search_path = public
  as $$
begin
  if exists (select 1 from public.presence_agencies a where a.home_site_id = new.site_id) then
    raise exception 'presence_home_not_a_client: site % is a studio''s own site, so it can''t be a client', new.site_id
      using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function public.presence_agency_clients_not_a_home() from public, anon, authenticated;
drop trigger if exists presence_agency_clients_not_a_home on public.presence_agency_clients;
create trigger presence_agency_clients_not_a_home before insert or update of site_id, agency_id on public.presence_agency_clients
  for each row execute function public.presence_agency_clients_not_a_home();

-- wall 2: a site on any studio's client list, its own studio's included, never becomes a home (review of PR 711, M2)
create or replace function public.presence_agencies_home_not_a_client() returns trigger
  language plpgsql security definer set search_path = public
  as $$
begin
  if new.home_site_id is not null and exists (
    select 1 from public.presence_agency_clients c where c.site_id = new.home_site_id
  ) then
    raise exception 'presence_client_not_a_home: site % is on a studio''s client list, so it can''t be a studio''s own site', new.home_site_id
      using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function public.presence_agencies_home_not_a_client() from public, anon, authenticated;
drop trigger if exists presence_agencies_home_not_a_client on public.presence_agencies;
create trigger presence_agencies_home_not_a_client before insert or update of home_site_id on public.presence_agencies
  for each row execute function public.presence_agencies_home_not_a_client();

-- the homes there are: the one site each studio's first active Owner's sign-in owns, when it is one
with first_owner as (
  select distinct on (m.agency_id) m.agency_id, m.user_id, lower(trim(m.email)) as email
  from public.presence_agency_members m
  where m.role = 'owner' and m.status = 'active'
  order by m.agency_id, m.created_at asc, m.id asc
),
owned as (
  select f.agency_id, c.id as client_id
  from first_owner f join public.clients c on f.email <> '' and lower(trim(coalesce(c.email, ''))) = f.email
  union
  select f.agency_id, c.id
  from first_owner f join public.contacts k on k.auth_user_id = f.user_id join public.clients c on c.contact_id = k.id
),
sites as (
  select o.agency_id, s.id as site_id from owned o join public.presence_sites s on s.client_id = o.client_id
),
one_site as (
  select agency_id, (array_agg(distinct site_id))[1] as site_id from sites group by agency_id having count(distinct site_id) = 1
),
-- two studios with the same first owner can't share a home: neither is given one
not_shared as (
  select site_id from one_site group by site_id having count(*) = 1
)
update public.presence_agencies a set home_site_id = one_site.site_id
from one_site
where a.id = one_site.agency_id
  and one_site.site_id in (select site_id from not_shared)
  and a.home_site_id is null
  and not exists (select 1 from public.presence_agency_clients c where c.site_id = one_site.site_id)
  and not exists (select 1 from public.presence_agencies x where x.home_site_id = one_site.site_id);

notify pgrst, 'reload schema';

select public.presence_ledger_note(610, 'studio_home_site');
