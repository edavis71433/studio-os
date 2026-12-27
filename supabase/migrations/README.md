# Migrations

Forward-only and numbered. Every schema change is a file here; none is made
only in the dashboard.

## File convention

    NNNN_short_name.sql

- `NNNN` is a zero-padded sequence number; `0000_baseline.sql` is the frozen
  production schema the sequence starts from (capture procedure:
  `docs/archive/ENVIRONMENTS.md` §C).
- Branches take numbers in parallel. Right before pushing a migration, check
  `main` and every open pull request for its number.
- Say how the change is undone in a rollback note at the top, and again in its apply
  pack if the pack has one. Its last statement takes the change's own number out of the
  change ledger, or the next release would go out thinking the change is still there
  (builder item 881):

      -- rollback: alter table x drop column if exists y, drop column if exists z;
      --   delete from public.presence_change_ledger where number = NNNN;   -- takes NNNN out of the change ledger, so the next release stops and asks for it

  Run all of it in one go, so the number goes only if the rest did. A change that can't
  be undone, or takes nothing back, says so and says its number stays; the pack test
  keeps a short list of those, with the reason for each.

- When a change builds on something an older one made (a table, a list, a function),
  add a comment under the older one's undo: after its own pack, run this one's again too.
  This one's number stays in the ledger, so the release can't ask for it. For a list of
  allowed words (a constraint) the pack test asks for that comment by itself.

- Never edit what a migration runs once it has been applied: write the next one.
  (Its rollback note is a comment, and may be put right.)

## Applying, as it works today

`docs/RUN-SHEET.md`, "Apply a database change", is the current procedure. In short:

1. The pull request that adds `NNNN_*.sql` also adds its apply pack,
   `docs/presence/APPLY-NNNN-prod.sql`: the same change written so it is safe
   to run more than once (`if not exists`, constraints dropped and re-added),
   ending with a read-only check query.
2. From 0260 on, both end with `select public.presence_ledger_note(NNNN, 'name');`,
   which writes the number into `presence_change_ledger` (builder item 420), and
   `CODE_NEWEST_CHANGE` in `supabase/functions/presence/lib/schema_ledger.ts` is
   raised to the same number. `tests/presence/change_ledger_420_test.mjs` holds
   the three together, and refuses an undo that leaves its number behind.
3. Every pull request rehearses them on a scratch database
   (`.github/workflows/rehearsal.yml`).
4. After the merge, and only with Eric's yes, the pack is run on production,
   and the check query's answer is read before the step is called done.
5. The release refuses to go out while production's ledger lacks the code's
   newest change (`deploy.yml`, "Database changes are in place").
6. Code that reads new columns has to keep working until the pack has run:
   fall back to the old shape, or say the feature isn't available yet.

The packs before 0260 were written down once, as "backfill", by APPLY-0260.

## Older SQL kept for the record

`supabase/ops/clever-api-legacy/` holds `01-add-scheduler-columns.sql` and
`02-schedule-cron.sql`, run-once dashboard scripts from before this convention
existed (clever-api's daily scheduler; its nightly job is switched off on
production). Their effects are already in the live schema, so they are inside
`0000_baseline.sql`. They must not be re-run.
