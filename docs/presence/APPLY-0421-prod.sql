-- ===========================================================================
--  APPLY PACK - migration 0421  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), before or after the deploy
--  that ships sales item 296. Main's newest change (0430) is above this number, so the release
--  gate can't see whether it ran: run it by hand. Until it runs, an invoice takes its number when
--  it is saved, as before, and an estimate has none, so nothing breaks either way.
--  SAFE TO RE-RUN: the functions are replaced, the triggers dropped and made again, the column
--  and index added only if missing, and the numbering of sent estimates only fills empty numbers.
--
--  Why: a draft invoice took the next real number (#0011 in the Nov 30 test), so a draft deleted
--  before it went out left a gap. Estimates had no number.
--  What changes: an invoice is numbered the first time it goes out (a pay link, a send, a payment
--  on its way) or once it is paid; a draft never takes one. Numbers already given stay. Estimates
--  get their own numbers when first sent; the ones already sent are numbered now, oldest first.
--
--  Covers: supabase/migrations/0421_numbers_at_send.sql
-- ===========================================================================

create or replace function public.presence_invoice_number() returns trigger
language plpgsql set search_path = public as $$
declare start_at integer;
begin
  if new.number is null and new.payment_for is null
     and (new.stripe_url is not null or new.first_sent_at is not null or coalesce(new.link_gen, 0) > 0
          or new.processing_since is not null or new.status = 'paid') then
    perform pg_advisory_xact_lock(hashtextextended('presence_invoice_number:' || new.site_id::text, 0));
    select invoice_number_start into start_at from public.presence_settings where site_id = new.site_id;
    select greatest(coalesce(max(number), 0) + 1, coalesce(start_at, 1)) into new.number from public.presence_invoices where site_id = new.site_id;
  end if;
  return new;
end $$;
revoke all on function public.presence_invoice_number() from public, anon, authenticated;

drop trigger if exists presence_invoices_number on public.presence_invoices;
create trigger presence_invoices_number before insert or update on public.presence_invoices
  for each row execute function public.presence_invoice_number();

alter table public.presence_estimates add column if not exists number integer;
create unique index if not exists presence_estimates_site_number_uq on public.presence_estimates (site_id, number) where number is not null;

create or replace function public.presence_estimate_number() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.number is null and (new.sent_at is not null or new.status in ('sent', 'approved', 'declined')) then
    perform pg_advisory_xact_lock(hashtextextended('presence_estimate_number:' || new.site_id::text, 0));
    select coalesce(max(number), 0) + 1 into new.number from public.presence_estimates where site_id = new.site_id;
  end if;
  return new;
end $$;
revoke all on function public.presence_estimate_number() from public, anon, authenticated;

drop trigger if exists presence_estimates_number on public.presence_estimates;
create trigger presence_estimates_number before insert or update on public.presence_estimates
  for each row execute function public.presence_estimate_number();

-- the estimates already sent, numbered oldest first
with n as (
  select id, row_number() over (partition by site_id order by coalesce(sent_at, created_at), created_at, id) as rn
  from public.presence_estimates
  where number is null and (sent_at is not null or status in ('sent', 'approved', 'declined'))
)
update public.presence_estimates e set number = n.rn from n where e.id = n.id;

comment on column public.presence_estimates.number is 'Sales item 296: the studio''s running estimate number, per site, from its first send (trigger presence_estimates_number). Null on a draft.';
comment on column public.presence_invoices.number is 'Sales item 81, numbered from its first send since 0421 (sales item 296): the studio''s running invoice number, per site (trigger presence_invoices_number). Null on a draft and on a part payment''s own row.';

-- check: both triggers fire before insert or update
select tgname, pg_get_triggerdef(oid) as rule from pg_trigger where tgname in ('presence_invoices_number', 'presence_estimates_number') and not tgisinternal;
-- check: sent estimates have numbers, drafts don't
select count(*) filter (where number is not null) as numbered, count(*) filter (where number is null and sent_at is not null) as sent_without_number from public.presence_estimates;

select public.presence_ledger_note(421, 'numbers_at_send');
