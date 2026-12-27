-- ===========================================================================
--  APPLY PACK - migration 0610  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round ten's people work (builder 783b). IDEMPOTENT: the column and index are
--  added only once, the two rules are made again, and the fill-in touches only studios with no
--  home yet, so it is safe to re-run.
--
--  Why: a studio's own website and back office (Pipeline, Customers, Invoices, Inbox, every
--  client's records) live on one site, its home. The code guessed it on every request from the
--  studio's oldest Owner's sign-in, so demoting that Owner, an address kept in capitals, or more
--  than 20 records under it moved or lost the guard on who may add people there (review of PR
--  709). Now the studio's row names it, and two rules keep one studio's book from ever being
--  another studio's client.
--
--  What it changes: one new column on presence_agencies (home_site_id), a unique index, two
--  guard rules, and the column filled in for each studio whose first active Owner's sign-in owns
--  exactly one site. No other row changes.
--
--  After it runs, read the check at the end: Davis Digital Studio's home should be the site its
--  owner's own sign-in owns (the one checked on Dec 14, named "Davis Digital Studio"), with on_a_client_list
--  false. A studio with no home is listed with how many sites its first owner owns; if one should
--  be its home, set it by hand:
--    update public.presence_agencies set home_site_id = '<site id>' where id = '<studio id>';
--
--  Read both checks BEFORE the deploy (review of PR 711, S9): until this pack has run, the code can't tell a
--  home and the database rules aren't there. A site on a client list, its own studio's included, gets no home:
--  the second check lists an Owner's own site on a list; it needs to come off the list before it can be one.
--
--  If the deploy went first: nothing breaks. The code reads the column only when it is there, and
--  guesses the home as before until it is.
--
--  Rollback (only if ever needed):
--    drop trigger if exists presence_agency_clients_not_a_home on public.presence_agency_clients;
--    drop trigger if exists presence_agencies_home_not_a_client on public.presence_agencies;
--    drop function if exists public.presence_agency_clients_not_a_home();
--    drop function if exists public.presence_agencies_home_not_a_client();
--    alter table public.presence_agencies drop column if exists home_site_id;
--    delete from public.presence_change_ledger where number = 610;   -- takes 0610 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0610_studio_home_site.sql
-- ===========================================================================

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

-- ── check (read only): each studio, its home, and whether anything clashes ──
select a.name as studio, a.status, a.home_site_id,
       (select i.business_name from public.presence_identity i where i.site_id = a.home_site_id limit 1) as home_name,
       exists (select 1 from public.presence_agency_clients c where c.site_id = a.home_site_id) as on_a_client_list,
       case when a.home_site_id is null then (
         select count(distinct s.id) from public.presence_agency_members m
           join public.clients c on lower(trim(coalesce(c.email, ''))) = lower(trim(m.email))
           join public.presence_sites s on s.client_id = c.id
         where m.agency_id = a.id and m.role = 'owner' and m.status = 'active'
           and m.created_at = (select min(x.created_at) from public.presence_agency_members x where x.agency_id = a.id and x.role = 'owner' and x.status = 'active')
       ) end as first_owner_sites_when_no_home
from public.presence_agencies a
order by a.created_at;

-- ── check (read only): an Owner's own site that is on a client list gets no home until it comes off the list ──
select a.name as studio, c.site_id as listed_site, (c.agency_id = a.id) as on_its_own_list, c.status as link_status
from public.presence_agency_clients c
  join public.presence_sites s on s.id = c.site_id
  join public.clients cl on cl.id = s.client_id
  join public.presence_agency_members m on lower(trim(m.email)) = lower(trim(coalesce(cl.email, ''))) and m.role = 'owner' and m.status = 'active'
  join public.presence_agencies a on a.id = m.agency_id;

select public.presence_ledger_note(610, 'studio_home_site');
