-- rollback: drop trigger if exists presence_estimates_number on public.presence_estimates;
--           drop function if exists public.presence_estimate_number();
--           drop index if exists public.presence_estimates_site_number_uq;
--           alter table public.presence_estimates drop column if exists number;
--           (presence_invoice_number: re-create 0250's function; its trigger: 0167's "before insert")
--           delete from public.presence_change_ledger where number = 421;   -- takes 0421 out of the change ledger, so the next release stops and asks for it
--
-- ── Numbers when a paper first goes out (sales item 296) ──
-- APPLY BY HAND: main's newest change (0430) is above this number, so the release gate (which
-- reads the newest number) can't see whether this one ran. Until it runs, an invoice takes its
-- number when it is saved, as before, and an estimate has none: its printable leaves it off.
--
-- WHY (Nov 30 test, sales item 296)
--   A draft invoice took the next real number (#0011), so a draft deleted before it went out
--   left a gap in the studio's numbers. An estimate had no number at all.
--
-- WHAT CHANGES
--   1. An invoice is numbered the first time it goes out, by the rule the pages read as sent
--      (lib/money_state.ts SENT_INVOICE_FILTER): a pay link, a send, a regenerated link or a
--      payment on its way; or once it is paid. A draft, or a draft voided before it went
--      out, never takes a number. Invoices already numbered keep their numbers; a part
--      payment's own row is never numbered, as before.
--   2. Estimates get numbers of their own, per studio, the first time they are sent. The
--      ones already sent are numbered now, oldest first. No other row changes.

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

select public.presence_ledger_note(421, 'numbers_at_send');
