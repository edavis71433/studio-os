-- ===========================================================================
--  APPLY PACK - migration 0312  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE or
--  WITH the deploy.yml run that ships builder item 469. IDEMPOTENT ("if not
--  exists", the check dropped before it is added), safe to re-run. Adds one
--  column with an empty default; no row is rewritten in a way anyone sees.
--
--  Why: builder list item 469. A plumber's "Burst pipe? Call us day or night"
--  line sat under the booking form, a screen and a half down on a phone. The
--  new Business details field, "Emergency line", puts it in the strip under the
--  welcome, beside Open now, with its phone number a tap to call.
--
--  If the deploy goes first, nothing breaks: Business details reads and saves as
--  before, and only the new field can't be saved until this column exists.
--
--  Rollback (only if ever needed):
--    alter table public.presence_identity drop constraint if exists presence_identity_emergency_line_len;
--    alter table public.presence_identity drop column if exists emergency_line;
--    delete from public.presence_change_ledger where number = 312;   -- takes 0312 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0312_emergency_line.sql
-- ===========================================================================

alter table public.presence_identity
  add column if not exists emergency_line text not null default '';
alter table public.presence_identity drop constraint if exists presence_identity_emergency_line_len;
alter table public.presence_identity
  add constraint presence_identity_emergency_line_len check (char_length(emergency_line) <= 90);

comment on column public.presence_identity.emergency_line is
  'Builder list item 469: one short line a trade puts beside Open now in the strip under its welcome; a phone number in it is a tap to call. Empty means none.';

-- check: the column is there, and no site has a line yet
select count(*) filter (where emergency_line <> '') as with_a_line, count(*) as sites
  from public.presence_identity;

select public.presence_ledger_note(312, 'emergency_line');
