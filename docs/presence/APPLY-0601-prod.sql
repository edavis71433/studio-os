-- ===========================================================================
--  APPLY PACK - migration 0601  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml run
--  that ships round nine's money fixes (sales 342). IDEMPOTENT: every step is "if not exists" or
--  "create or replace", safe to re-run. It stops with a clear error, changing nothing, if a deal
--  already has two live copies of one recurring invoice: stop one of them, then run it again.
--  Covers: supabase/migrations/0601_once_only_keys.sql
--  Rollback (only if ever needed): drop index if exists public.presence_recurring_invoices_once_uq;
--    drop index if exists public.presence_invoices_mint_key_uq; alter table public.presence_invoices drop column if exists mint_key;
--    drop function if exists public.presence_note_visit(uuid, uuid, jsonb);
--    delete from public.presence_change_ledger where number = 601;   -- takes 0601 out of the change ledger, so the next release stops and asks for it
-- ===========================================================================
--
-- APPLY BEFORE THE RELEASE THAT SHIPS IT (the release refuses to go out until production's
-- change ledger has this number). Until it lands, the code works as before: the reads that guard
-- these writes stay, and the visit note falls back to its guarded write.
--
-- WHY
--   L14 #15c  starting a recurring invoice twice quickly could start two schedules (the client
--             billed twice a month): the guard was a read, then a write.
--   04 #14c   the deposit an agreement makes when it is sent was "at most once" by a read, then a
--             write: Send and a quick Copy link at the same moment could make two deposits.
--   L16 #19f  the note of where a website visitor came from was written over the enquiry's whole
--             `fields`, read a moment earlier, so anything saved to them in between was lost.
--
-- WHAT
--   presence_recurring_invoices_once_uq   one live schedule (active or paused, not removed) per deal
--                                         with the same title, amount and term.
--   presence_invoices.mint_key            a once-only key on an invoice the app makes by itself (the
--                                         agreement's deposit: 'agreement-deposit:<agreement id>'),
--                                         unique while the invoice is live (not void, not removed).
--   presence_note_visit(site, id, visit)  adds the visit note to an enquiry's fields in one statement,
--                                         only when it has none; true when it wrote.
--   It stops with a clear error if production already holds two live copies of one recurring
--   invoice, so they are looked at first, never silently merged.

do $$
begin
  if exists (
    select 1 from public.presence_recurring_invoices
     where status in ('active', 'paused') and deleted_at is null
     group by deal_id, title, amount_cents, every having count(*) > 1
  ) then
    raise exception 'presence_recurring_invoices has two live copies of one schedule on a deal: stop one of them, then run this again';
  end if;
end $$;
create unique index if not exists presence_recurring_invoices_once_uq
  on public.presence_recurring_invoices (deal_id, title, amount_cents, every)
  where status in ('active', 'paused') and deleted_at is null;

alter table public.presence_invoices add column if not exists mint_key text;
comment on column public.presence_invoices.mint_key is
  'Sales 342 (Dec 13 2026 review, 04 #14c): a once-only key on an invoice the app makes by itself, such as the deposit an agreement makes when it is sent (agreement-deposit:<agreement id>). Unique while the invoice is live.';
create unique index if not exists presence_invoices_mint_key_uq
  on public.presence_invoices (site_id, mint_key)
  where mint_key is not null and status <> 'void' and deleted_at is null;

create or replace function public.presence_note_visit(p_site uuid, p_id uuid, p_visit jsonb)
returns boolean
language sql
security definer
set search_path = public
as $$
  with u as (
    update public.presence_form_submissions
       set fields = coalesce(fields, '{}'::jsonb) || jsonb_build_object('__visit', p_visit)
     where id = p_id and site_id = p_site and not (coalesce(fields, '{}'::jsonb) ? '__visit')
    returning 1
  )
  select exists (select 1 from u);
$$;
revoke all on function public.presence_note_visit(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.presence_note_visit(uuid, uuid, jsonb) to service_role;

-- the API server learns of the new column and function now, not at its next reload
notify pgrst, 'reload schema';

select public.presence_ledger_note(601, 'once_only_keys');
