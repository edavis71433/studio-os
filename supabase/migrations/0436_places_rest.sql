-- rollback:
--   alter table public.presence_ops_state drop column if exists places_rest_until;
--   delete from public.presence_change_ledger where number = 436;   -- takes 0436 out of the change ledger, so the next release stops and asks for it
--
-- ── Google's daily allowance, rested on until it turns over (builder item 382) ──
-- Safe to apply before or after the release that ships item 382; the release gate waits for it.
--
-- WHY (the Nov 29 review, file 06)
--   The map grid and Prospects share one small daily allowance at Google. When it ran out, the
--   grid's job tried again every 15 minutes and spent more refused searches, and Prospects'
--   searches failed for as many days as the grids took.
--
-- WHAT CHANGES
--   presence_ops_state.places_rest_until: when the allowance turns over (midnight Pacific). The
--     grid's job stays quiet until then (ops/rank_grid_scans.ts). Service role only, as the row.
alter table public.presence_ops_state
  add column if not exists places_rest_until timestamptz;
comment on column public.presence_ops_state.places_rest_until is
  'Builder item 382: Google''s daily allowance is used up until this moment; the map grid''s job stays quiet until then.';

select public.presence_ledger_note(436, 'places_rest');
