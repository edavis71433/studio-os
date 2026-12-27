#!/usr/bin/env bash
# ── Database changes, rehearsed on a scratch database (builder item 420) ───────────
# Production gets each database change by hand, from an apply pack pasted into its SQL
# editor. This is the free dress rehearsal, on every pull request
# (.github/workflows/rehearsal.yml): a throwaway database on the runner, built the way
# production was, then every apply pack from the ledger's start run on top, twice.
#
# What it does, in order:
#   1. starts a scratch Supabase with Docker (the CLI version deploy.yml pins) and applies
#      every migration in supabase/migrations in order, as production has them: 0003 to
#      0005 are fenced and production never applied them, so they're left out here too
#      (the same rule as scripts/isolation-scratch.sh);
#   2. runs each apply pack numbered 0260 or later (docs/presence/APPLY-NNNN-prod.sql)
#      in order, twice: a pack has to be safe to run again, because the SQL editor makes
#      that easy, and because the release asks for it again after an undo (item 881);
#   3. checks the ledger (presence_change_ledger, migration 0260): every migration from
#      0260 on wrote its number, every pack wrote its number on each run, the newest file
#      in supabase/migrations is in the ledger, and the question the release asks
#      production before it goes out (deploy.yml, "Database changes are in place": which
#      of this commit's changes from 0260 on aren't there) finds none missing.
#      Migrations that predate the ledger (APPLY-0260's backfill list, 0265 to 0267 among
#      them) don't write themselves, so only their packs are asked for a number.
#
# Nothing here reads a repository secret or reaches production. Needs docker, node (npx).
# Local use, with Docker running:
#   SUPABASE_CLI_VERSION=2.122.0 bash scripts/rehearse-changes.sh
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
CLI_VERSION="${SUPABASE_CLI_VERSION:?set SUPABASE_CLI_VERSION (deploy.yml pins it)}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/rehearse-changes.XXXXXX")"
PROJECT=rehearse-changes
supabase() { (cd "$WORK" && npx --yes "supabase@$CLI_VERSION" "$@"); }
. "$REPO/scripts/scratch-stack.sh"   # scratch_ports and scratch_start
FIRST_LEDGER=260

say() { printf '\n── %s ──\n' "$*"; }
fail() {
  printf '::error title=Database changes rehearsal::%s\n' "$*"
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "Database changes rehearsal: failed on $(date -u '+%Y-%m-%d at %H:%M UTC'). $*" >> "$GITHUB_STEP_SUMMARY"
  exit 1
}
cleanup() { supabase stop --no-backup > /dev/null 2>&1 || true; }
trap cleanup EXIT

# ── 1. Every migration, in order ─────────────────────────────────────────────────
say "Setting up a scratch project in $WORK"
supabase init < /dev/null > /dev/null
sed -i.bak "s/^project_id = .*/project_id = \"$PROJECT\"/" "$WORK/supabase/config.toml" && rm -f "$WORK/supabase/config.toml.bak"
# Off the ports the machine's own outgoing connections can be given (scripts/scratch-stack.sh).
scratch_ports "$WORK/supabase/config.toml" || fail "Couldn't move the scratch database off the ports the machine's own connections use (above)."
mkdir -p "$WORK/supabase/migrations"
copied=0
for f in "$REPO"/supabase/migrations/[0-9]*.sql; do
  case "$(basename "$f")" in
    0003_*|0004_*|0005_*) continue ;;   # fenced: production never applied them
  esac
  cp "$f" "$WORK/supabase/migrations/"
  copied=$((copied + 1))
done
newest=$(ls "$REPO/supabase/migrations/" | sed -nE 's/^([0-9]{4})_.*\.sql$/\1/p' | sort -n | tail -1)
echo "migrations copied: $copied (newest $newest)"

say "Starting the scratch database (Supabase CLI $CLI_VERSION)"
# The database, sign-in and file storage only: the migrations reach into the auth and
# storage schemas. Only names this CLI version knows: an unknown one stops `start`.
known="$(supabase start --help 2>&1 || true)"
skip=""
for name in studio imgproxy mailpit inbucket realtime logflare vector supavisor postgres-meta edge-runtime; do
  if printf '%s' "$known" | grep -qE "[[,]$name[],]"; then skip="$skip${skip:+,}$name"; fi
done
if ! scratch_start "$WORK/start.log" ${skip:+-x "$skip"}; then
  grep -nE 'ERROR|error|failed|Applying migration' "$WORK/start.log" | tail -40
  grep -q 'address already in use' "$WORK/start.log" && fail "The scratch database couldn't get its port, twice (above): the machine, not a migration. Run the check again."
  fail "A migration didn't apply on a fresh database (the lines above name it). Production can't be rebuilt from the repository until it does."
fi
applied=$(grep -c 'Applying migration' "$WORK/start.log" || true)
echo "migrations applied in order: $applied"

DB="supabase_db_$PROJECT"
psql_() { docker exec -i "$DB" psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
psql_ -c 'select 1' > /dev/null || fail "The scratch database started but doesn't answer."

# ── 2. Every apply pack from the ledger's start, in order, twice ─────────────────
# The numbers APPLY-0260 backfills ran on production before the ledger existed (0265 to
# 0267 among them), so their migrations don't write themselves into the ledger. The packs of
# those three do, for a run after an undo, and are rehearsed like the rest.
backfilled=" $(sed -nE "s/^  \(([0-9]+), '[a-z0-9_-]*', 'backfill'\),?$/\1/p" "$REPO/docs/presence/APPLY-0260-prod.sql" | tr '\n' ' ')"
is_backfilled() { case "$backfilled" in *" $1 "*) return 0 ;; esac; return 1; }
packs=()
for f in "$REPO"/docs/presence/APPLY-[0-9][0-9][0-9][0-9]-prod.sql; do
  n=$((10#$(basename "$f" | sed -E 's/^APPLY-([0-9]{4})-prod\.sql$/\1/')))
  [ "$n" -ge "$FIRST_LEDGER" ] || continue
  packs+=("$f")
done
echo "apply packs from $FIRST_LEDGER on: ${#packs[@]}"
# A pack may bring its own rehearsal (builder item 810): tests/rehearsal/NNNN_*.sql seeds a few made-up rows
# above the line "-- the pack runs here", the pack runs twice on them, and the part below that line checks
# what it did (an exception there fails the rehearsal) and removes the rows.
MARK='-- the pack runs here'
for f in ${packs[@]+"${packs[@]}"}; do
  check="$(ls "$REPO"/tests/rehearsal/"$(basename "$f" | sed -E 's/^APPLY-([0-9]{4})-prod\.sql$/\1/')"_*.sql 2>/dev/null | head -1 || true)"
  if [ -n "$check" ]; then
    grep -qxF -- "$MARK" "$check" || fail "$(basename "$check") has no line \"$MARK\" between its rows and its checks."
    say "$(basename "$check"): its rows"
    if ! sed "/^$MARK\$/,\$d" "$check" | psql_ > "$WORK/check.log" 2>&1; then tail -20 "$WORK/check.log"; fail "$(basename "$check") couldn't seed its rows (the lines above say where)."; fi
  fi
  for run in 1 2; do
    say "$(basename "$f"), run $run of 2"
    if ! psql_ < "$f" > "$WORK/pack.log" 2>&1; then
      tail -20 "$WORK/pack.log"
      fail "$(basename "$f") failed on run $run (the lines above say where). A pack has to run cleanly on a database that already has the change."
    fi
  done
  if [ -n "$check" ]; then
    say "$(basename "$check"): what the pack did"
    if ! sed "1,/^$MARK\$/d" "$check" | psql_ > "$WORK/check.log" 2>&1; then tail -20 "$WORK/check.log"; fail "$(basename "$check") found the pack did the wrong thing to its rows (above)."; fi
  fi
done

# ── 3. The ledger says what the release will ask ─────────────────────────────────
say "The ledger"
ledger=$(psql_ -At -F ' ' -c "select number, runs from public.presence_change_ledger order by number" 2>&1) \
  || fail "The ledger (presence_change_ledger, migration 0260) isn't on the scratch database."
echo "$ledger" | sed 's/^/  /'
bad=""; list=""
for f in "$REPO"/supabase/migrations/[0-9]*.sql; do
  n=$((10#$(basename "$f" | sed -E 's/^([0-9]{4})_.*/\1/')))
  [ "$n" -ge "$FIRST_LEDGER" ] || continue
  is_backfilled "$n" && continue
  list="${list:+$list,}$n"
  printf '%s\n' "$ledger" | grep -qE "^$n " || bad="$bad migration $(basename "$f") wrote no ledger row;"
done
for f in ${packs[@]+"${packs[@]}"}; do
  n=$((10#$(basename "$f" | sed -E 's/^APPLY-([0-9]{4})-prod\.sql$/\1/')))
  runs=$(printf '%s\n' "$ledger" | awk -v n="$n" '$1 == n {print $2}')
  [ "${runs:-0}" -ge 2 ] || bad="$bad $(basename "$f") didn't write its number on each run (runs: ${runs:-none});"
done
top=$(printf '%s\n' "$ledger" | awk 'END {print $1}')
[ "${top:-0}" -ge "$((10#$newest))" ] || bad="$bad the ledger's newest number is ${top:-none}, below the newest migration $newest;"
# The release's own question, asked here first: deploy.yml sends production this query, word for word,
# about every change from 0260 on (builder item 508). Here the list leaves out the ones APPLY-0260
# backfills, as the checks above do: their packs ran on production before the ledger, and it has them.
if [ -n "$list" ]; then
  query="select coalesce((select max(number) from public.presence_change_ledger), 0) as newest, coalesce((select string_agg(lpad(n::text, 4, '0'), ', ' order by n) from unnest(array[$list]) as n where not exists (select 1 from public.presence_change_ledger l where l.number = n)), '') as missing"
  gate=$(psql_ -At -F '|' -c "$query")
  { [ -n "$gate" ] && [ -z "${gate#*|}" ]; } || bad="$bad the release's question (which changes from 0260 on aren't in the ledger?) answered \"$gate\";"
fi
[ -z "$bad" ] || fail "${bad# }"

line="Database changes rehearsal: $applied migrations applied in order on a fresh database, ${#packs[@]} apply pack(s) from $FIRST_LEDGER on run twice each, and the ledger's newest change is $newest, on $(date -u '+%Y-%m-%d at %H:%M UTC')."
echo; echo "$line"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "$line" >> "$GITHUB_STEP_SUMMARY"
exit 0
