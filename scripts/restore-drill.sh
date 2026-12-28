#!/usr/bin/env bash
# ── The restore drill: bring the copies back into a throwaway project (builder items 415, 507) ──
# Nobody had ever brought the data back. This does it once, end to end, into a NEW,
# EMPTY Supabase project made for the drill and deleted after it, never into production:
#   1. the database: the newest daily encrypted copy of every table's rows
#      (database-copy.yml) opened and loaded into the drill project in one go, and every
#      table checked to hold as many rows as the copy says;
#   2. the files: the newest daily encrypted copy (storage-copy.yml) opened and every
#      file put back in its bucket, each one checked against the copy's own list;
#   3. one client, opened: the newest live site in the copy, and every file its pages
#      show, read back from the drill project.
# Builder item 507: it reads nothing from production, so the same steps work on the day
# production is lost, when the new project is kept as production (docs/RUN-SHEET.md,
# "Restore"). The rows go from the encrypted copy straight into the drill database: no
# readable copy is written, and a load that stops says the line and the error code, never
# the text. It writes a report (counts and table names only) and refuses to touch production.
#
# Builder item 614: given SITE_ID, it brings back the database only, then writes that one site's
# rows into a file of their own, encrypted (scripts/site-rows-extract.sh, into SITE_OUT), for
# "Bring back one site's rows" (site-rows.yml). The uploaded files are left out of that run.
#
# Builder item 952: with DRILL_SCRATCH=1, scripts/restore-rehearsal.sh runs it every week against
# a free scratch database on the machine it runs on. That run is given no project, no token and no
# address but this machine's own, and is refused if it is. It does the database only, then checks
# two things more: nothing is there that the copy doesn't name, and the rules that keep studios
# apart are on. It ends with the number of the step that failed (AT, below). Its output goes to a
# file only the rehearsal reads, never to that run's public log.
#
# Supabase moves its own tables on when it likes (sign-in, storage), in production and in a new project
# each in its own time. What of Supabase's own the drill project doesn't have is left out and named, and
# everything else comes back; a table or a column of ours that is missing always stops it.
#
# Run it from .github/workflows/restore-drill.yml (Actions, "Restore drill", Run workflow),
# which has every tool it needs. docs/RUN-SHEET.md, "Restore", has the steps around it:
# making the throwaway project (it costs money while it exists, about 1.4 cents an hour on
# Supabase's smallest size), the secret the run needs, and deleting it all after.
#
#   PROD_REF           production's project ref (SUPABASE_PROJECT_REF_PROD), only to refuse it
#   DRILL_DB_URL       the throwaway project's database address (secret DRILL_DB_URL)
#   DRILL_REF          the throwaway project's ref (typed when the run starts)
#   SUPABASE_ACCESS_TOKEN  the deploy token: reads the throwaway project's service key
#   DB_ARCHIVE         the newest database-*.sql.gz.enc
#   ARCHIVE            the newest uploaded-files-*.tar.gz.enc
#   BACKUP_PASSPHRASE  opens both
#   SITE_ID, SITE_OUT  builder item 614: one site's id, and where its encrypted rows go (then the
#                      files copy and the token aren't needed)
#   DRILL_SCRATCH, SCRATCH_OUT  builder item 952: 1, and the file for what a rehearsal may repeat (then
#                      only DB_ARCHIVE, DRILL_DB_URL and the passphrase go with them)
set -euo pipefail

SITE_ID="${SITE_ID:-}"
SCRATCH="${DRILL_SCRATCH:-}"
: "${DRILL_DB_URL:?}" "${DB_ARCHIVE:?}" "${BACKUP_PASSPHRASE:?}"
if [ -n "$SCRATCH" ]; then : "${SCRATCH_OUT:?}"
elif [ -z "$SITE_ID" ]; then : "${PROD_REF:?}" "${DRILL_REF:?}" "${SUPABASE_ACCESS_TOKEN:?}" "${ARCHIVE:?}"
else : "${PROD_REF:?}" "${DRILL_REF:?}" "${SITE_OUT:?}"; fi
MGMT="${SUPABASE_MGMT_API:-https://api.supabase.com}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/restore-drill.XXXXXX")"
REPORT="${REPORT:-$WORK/report.md}"
trap 'rm -rf "$WORK/files"' EXIT

AT=10   # builder item 952: where a rehearsal is, as the number it ends with if it stops there
fail() {
  echo "::error title=Restore drill::$*"
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "Restore drill: stopped. $*" >> "$GITHUB_STEP_SUMMARY"
  [ -z "$SCRATCH" ] || exit "$AT"
  exit 1
}
fact() { [ -z "$SCRATCH" ] || echo "$1" >> "$SCRATCH_OUT"; }   # what a rehearsal may repeat: a count of tables, a time, an error code, a table's or a column's name
say() { printf '\n── %s ──\n' "$*"; }
note() { echo "$*"; echo "- $*" >> "$REPORT"; }
# Builder item 1024: the passphrase stays with this script. Of everything it starts, only the program that
# opens a copy is given it, and the one that seals a site's rows.
export -n BACKUP_PASSPHRASE
open_copy() { BACKUP_PASSPHRASE="$BACKUP_PASSPHRASE" openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE "$@"; }
# Errors from the restored data say the line and the code only: no message, no row.
PSQL=(psql "$DRILL_DB_URL" -X -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -v SHOW_CONTEXT=never)

# ── 0. Never production ──────────────────────────────────────────────────────────
[ -z "$SITE_ID" ] || [[ "$SITE_ID" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || fail "The site must be named by its id. Nothing was done."
if [ -n "$SCRATCH" ]; then
  # Builder item 952: one address is allowed, the scratch database on this machine, and nothing that opens a project.
  [ "$DRILL_DB_URL" = "postgresql://postgres:postgres@127.0.0.1:24322/postgres" ] || fail "A rehearsal loads into this machine's own scratch database, and nowhere else. Nothing was done."
  [ -z "${PROD_REF:-}${DRILL_REF:-}${SUPABASE_ACCESS_TOKEN:-}$SITE_ID" ] || fail "A rehearsal is given no project, no token and no site. Nothing was done."
else
  [ "$DRILL_REF" != "$PROD_REF" ] || fail "The drill project is production. Nothing was done."
  case "$DRILL_DB_URL" in *"$PROD_REF"*) fail "The drill database address points at production. Nothing was done." ;; esac
  case "$DRILL_DB_URL" in *"$DRILL_REF"*) ;; *) fail "The drill database address doesn't name the drill project ($DRILL_REF). Nothing was done." ;; esac
fi
# A project made for the drill holds nothing yet: refuse one with tables of ours in it.
mine=$(psql "$DRILL_DB_URL" -At -c "select count(*) from information_schema.tables where table_schema = 'public' and table_name like 'presence_%'") \
  || fail "The drill database doesn't answer."
[ "$mine" = 0 ] || fail "The drill project already has $mine Studio OS tables: use a new, empty project. Nothing was done."
echo "# Restore drill, $(date -u '+%Y-%m-%d %H:%M UTC')" > "$REPORT"; echo >> "$REPORT"

# ── 1. The database ─────────────────────────────────────────────────────────────
say "Opening the newest copy of the database"
AT=11
# The first read proves the copy opens, is whole, and holds every row its own list says. The
# rows pass through awk only; what is kept is each table's name and count, for the check after.
# (And: each table the structure makes, with its columns, whether its row rules are on and how many it has;
# and the columns each table's rows come with.)
: > "$WORK/copy-shape.tsv"; : > "$WORK/shape-columns.tsv"; : > "$WORK/copy-columns.tsv"; : > "$WORK/copy-sequences.tsv"
copyinfo=$(open_copy -in "$DB_ARCHIVE" 2> /dev/null | gzip -dc 2> /dev/null | awk -v list="$WORK/copy-rows.tsv" -v shapes="$WORK/copy-shape.tsv" -v made_cols="$WORK/shape-columns.tsv" -v cols="$WORK/copy-columns.tsv" -v seqs="$WORK/copy-sequences.tsv" '
    inside { if ($0 == "\\.") { inside = 0; got[name] = n } else n++; next }
    making != "" { if (match($0, /^    "([^"]|"")+"/)) { print making "\t" substr($0, 5, RLENGTH - 4) "\t" ($0 ~ / GENERATED ALWAYS AS \(/ ? "worked out" : "") > made_cols; next } if ($0 !~ /^    /) making = "" }
    /^CREATE TABLE IF NOT EXISTS "/ { if (match($0, /"([^"]|"")+"\."([^"]|"")+"/)) { shape[substr($0, RSTART, RLENGTH)] = 1; if ($0 ~ /\($/) making = substr($0, RSTART, RLENGTH) } next }
    /^ALTER TABLE .* ENABLE ROW LEVEL SECURITY;$/ { if (match($0, /"([^"]|"")+"\."([^"]|"")+"/)) on[substr($0, RSTART, RLENGTH)] = 1; next }
    /^CREATE POLICY "/ { sub(/^CREATE POLICY "([^"]|"")+" ON /, ""); if (match($0, /^"([^"]|"")+"\."([^"]|"")+"/)) rules[substr($0, 1, RLENGTH)]++; next }
    /^COPY .* FROM stdin;$/ { match($0, /^COPY "([^"]|"")+"\."([^"]|"")+"/); name = substr($0, 6, RLENGTH - 5); n = 0; inside = 1; print name "\t" substr($0, RLENGTH + 3, length($0) - RLENGTH - 15) > cols; next }
    /^SELECT pg_catalog\.setval\(\047"/ { if (match($0, /"([^"]|"")+"\."([^"]|"")+"/)) print substr($0, RSTART, RLENGTH) > seqs; next }
    /^-- Studio OS database copy, made / { made = substr($0, 34); next }
    /^-- rows\t/ { split(substr($0, 9), f, "\t"); said[f[1]] = f[2]; order[++t] = f[1]; next }
    /^-- end of the copy: / { end = NR }
    END {
      if (inside || end != NR || !t) exit 1
      for (i = 1; i <= t; i++) { k = order[i]; if (!(k in got) || got[k] + 0 != said[k] + 0) exit 1; all += said[k]; print k "\t" said[k] > list }
      for (k in got) if (!(k in said)) exit 1
      for (k in shape) print k "\t" on[k] + 0 "\t" rules[k] + 0 > shapes
      print t, all, NR, made
    }') || fail "The copy of the database didn't open, or isn't whole: a wrong BACKUP_PASSPHRASE, or a damaged file. Nothing was loaded."
read -r tables rows lines made <<< "$copyinfo"
lines=$(( lines + 1 ))   # psql's lines: the BEGIN before the copy, then the copy
# A rehearsal holds the load against that structure, so it never goes on without one.
[ -z "$SCRATCH" ] || [ -s "$WORK/copy-shape.tsv" ] || fail "The copy's structure names no table. Nothing was loaded."
note "The copy of the database, made ${made:-at an unknown time}, opened: $tables tables, $rows rows."
fact "tables=$tables"; fact "made=${made:-}"

# Supabase makes its own tables there (sign-in, storage), and moves them on when it likes, in this project and
# in production each in its own time. So the two can differ by a table or a column, and COPY stops at the first
# one that isn't there. They are compared before anything is loaded. Of Supabase's own, whatever this project
# doesn't have is left out, named, and what the copy held in it is counted: every other value still comes back.
# A table or a column of ours is never left out: the copy makes those itself, so one that is missing stops the load.
# Nor are four of Supabase's own, whole: everybody who signs in, and the list of the uploaded files.
say "Comparing Supabase's own tables with the copy's"
AT=12
schemas=$(cat "$WORK/copy-columns.tsv" "$WORK/copy-sequences.tsv" | cut -f1 | sed -E 's/^"(([^"]|"")+)"\..*$/\1/; s/""/"/g' | sort -u | paste -sd, -)
cat > "$WORK/its-own.sql" <<'SQL'
select '"' || replace(n.nspname, '"', '""') || '"."' || replace(c.relname, '"', '""') || '"' as name, '"' || replace(a.attname, '"', '""') || '"' as col,
  case when a.attgenerated <> '' then 'worked out' when a.attnotnull and not a.atthasdef and a.attidentity = '' then 'wanted' else 'taken' end as kind, has_table_privilege(c.oid, 'insert')::int as may
from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
where c.relkind in ('r', 'p') and n.nspname = any (string_to_array(:'schemas', ','))
union all
select '"' || replace(n.nspname, '"', '""') || '"."' || replace(c.relname, '"', '""') || '"', '', 'sequence', has_sequence_privilege(c.oid, 'update')::int
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'S' and n.nspname = any (string_to_array(:'schemas', ','));
SQL
"${PSQL[@]}" -q -At -F $'\t' -v schemas="$schemas" -f "$WORK/its-own.sql" > "$WORK/its-own.tsv" || { fact "stopped=compare"; fail "The drill project's own tables couldn't be read, so nothing was loaded."; }
# plan.tsv, for the load: tables to pass over (skip), tables to load without some columns (cut: the columns that
# stay, and where the others stand in a row), counters to pass over (quiet). apart.tsv: everything left out.
# wanted.tsv: what stops it here: one of the four not there or not to be written, or a column that has to have a
# value there, in a table the copy has rows for, and has none in the copy.
: > "$WORK/plan.tsv"; : > "$WORK/apart.tsv"; : > "$WORK/wanted.tsv"
awk -F '\t' -v plan="$WORK/plan.tsv" -v apart="$WORK/apart.tsv" -v wanted="$WORK/wanted.tsv" '
  function schema(t) { return substr(t, 1, index(t, "\".\"")) }
  BEGIN { four["\"auth\".\"users\""]; four["\"auth\".\"identities\""]; four["\"storage\".\"buckets\""]; four["\"storage\".\"objects\""] }
  FILENAME == ARGV[1] { mine[schema($1)]; next }
  FILENAME == ARGV[2] { if ($3 == "sequence") sequence[$1] = $4; else { there[$1] = $4; has[$1, $2] = $3; if ($3 == "wanted") wants[$1] = wants[$1] $2 "\t" } next }
  FILENAME == ARGV[3] { rows[$1] = $2 + 0; next }
  FILENAME == ARGV[4] { if (!(schema($1) in mine) && schema($1) != "\"public\"" && !sequence[$1]) { print "quiet\t" $1 > plan; print $1 "\t\tcounter\t0" > apart } next }
  (schema($1) in mine) || schema($1) == "\"public\"" { next }
  ($1 in four) && rows[$1] && !there[$1] { print $1 "\t" > wanted; next }
  !($1 in there) { print "skip\t" $1 > plan; print $1 "\t\tgone\t" rows[$1] > apart; next }
  # COPY into some of Supabase'"'"'s own tables is refused, empty or not (buckets_vectors, vector_indexes), so one the copy holds no rows for is passed over.
  !rows[$1] { print "skip\t" $1 > plan }
  rows[$1] && !there[$1] { print "skip\t" $1 > plan; print $1 "\t\tshut\t" rows[$1] > apart; next }
  {
    rest = $2; k = 0; stay = ""; out = ""; split("", given)
    while (match(rest, /^"([^"]|"")+"/)) {
      col = substr(rest, 1, RLENGTH); rest = substr(rest, RLENGTH + 3); k++; given[col]
      if (has[$1, col] == "taken" || has[$1, col] == "wanted") { stay = stay (stay == "" ? "" : ", ") col; continue }
      out = out (out == "" ? "" : ",") k; print $1 "\t" col "\t" (has[$1, col] == "" ? "gone" : "worked out") "\t" k > apart
    }
    if (out != "" && rows[$1]) print "cut\t" $1 "\t" stay "\t" out > plan
    n = split(wants[$1], want, "\t"); for (i = 1; i < n; i++) if (rows[$1] && !(want[i] in given)) print $1 "\t" want[i] > wanted
  }' "$WORK/copy-shape.tsv" "$WORK/its-own.tsv" "$WORK/copy-rows.tsv" "$WORK/copy-sequences.tsv" "$WORK/copy-columns.tsv" || fail "The drill project's own tables couldn't be compared with the copy's. Nothing was loaded."
facts() { local t all=""; while IFS= read -r t; do fact "$1=$t"; all="$all${all:+, }$t"; done; echo "$all"; }   # each name on its own line for a rehearsal, all of them in one for this log
plain() { awk -F '\t' -v OFS='\t' '$1 ~ /^"[a-z_][a-z0-9_]*"(\."[a-z_][a-z0-9_]*")*$/ { gsub(/"/, "", $1) } { print }'; }   # "auth"."users" as auth.users; any less simple name stays in its quotes
# The copy's structure and its rows are read one after the other. Where the two disagree about a table of ours: a
# column only the rows have (rows), or only the structure has (structure), but for those the database works out itself.
unlike() {
  awk -F '\t' '
    FILENAME == ARGV[1] { made[$1] = made[$1] $2 "\t"; kind[$1, $2] = $3 == "" ? "kept" : "worked out"; next }
    $1 in made {
      rest = $2; split("", given)
      while (match(rest, /^"([^"]|"")+"/)) { col = substr(rest, 1, RLENGTH); rest = substr(rest, RLENGTH + 3); given[col]; if (!(($1, col) in kind)) print $1 "\t" col "\trows" }
      n = split(made[$1], c, "\t"); for (i = 1; i < n; i++) if (kind[$1, c[i]] == "kept" && !(c[i] in given)) print $1 "\t" c[i] "\tstructure"
    }' "$1" "$2"
}
if [ -s "$WORK/wanted.tsv" ]; then
  wants=$(awk -F '\t' '$2 != "" { print $1 "." $2 }' "$WORK/wanted.tsv" | plain | facts wants)
  needs=$(awk -F '\t' '$2 == "" { print $1 }' "$WORK/wanted.tsv" | plain | facts needs)
  [ -z "$needs" ] || fail "The drill project's Supabase doesn't have these, or doesn't let them be written, and nothing works without them: $needs. Nothing was loaded."
  fail "The drill project's Supabase wants a value the copy doesn't have: $wants. Nothing was loaded."
fi

say "Loading it into the drill project"
# One transaction: BEGIN, the copy, then the copy's scheduled jobs switched off (they would
# call the old project's address), then COMMIT, sent only once the whole copy has gone in.
# Anything short of that is rolled back, so a half-loaded project can't pass for a restore.
# Builder item 952: a Supabase project lets its owner read cron.job but not write to it, so the
# jobs go off through pg_cron's own function: an UPDATE is refused, even with no jobs there.
OFF="DO \$drill\$ DECLARE j record; BEGIN IF to_regclass('cron.job') IS NOT NULL THEN FOR j IN SELECT jobid FROM cron.job WHERE active LOOP PERFORM cron.alter_job(job_id := j.jobid, active := false); END LOOP; END IF; END \$drill\$;"
# What the plan above passes over goes in as blank lines, so psql's line numbers stay the copy's. Of a column
# that is left out, the rows that held something in it are counted. A table of ours always goes in as it is.
# One kind of line among the copy's roles is passed over too: a right to change a setting that Supabase gave one of
# its own roles. Every project's Supabase gives those itself, and a project's owner may give nobody one, so it would
# stop the load. (Supabase's newer command line leaves them out of the copy.) Only a whole line of that shape, and only
# to these roles, all of them on the command line's own list of Supabase's: any other right that is refused stops the load.
BY_PLAN='
  !past && /^GRANT (SET|ALTER SYSTEM|SET, ?ALTER SYSTEM|ALL) ON PARAMETER "[^"]+" TO "(anon|authenticated|authenticator|dashboard_user|pgbouncer|postgres|service_role|supabase_[a-z_]+)"( WITH GRANT OPTION)?;$/ {
    split($0, p, "\""); print p[4] "\t" p[2] > rights; print ""; next
  }
  /^RESET ALL;$/ || /^COPY / { past = 1 }   # the end of the roles
  BEGIN { while ((getline line < plan) > 0) { split(line, p, "\t"); does[p[2]] = p[1]; stay[p[2]] = p[3]; drop[p[2]] = p[4] } }
  inside == "skip" { print ""; if ($0 == "\\.") inside = ""; next }
  inside == "cut" && $0 != "\\." {
    n = split($0, f, "\t"); row = ""; first = 1
    for (i = 1; i <= n; i++) if (i in left) { if (f[i] != "\\N") held[name "\t" i]++ } else { row = row (first ? "" : "\t") f[i]; first = 0 }
    print row; next
  }
  inside != "" { print; if ($0 == "\\.") inside = ""; next }
  /^COPY .* FROM stdin;$/ {
    match($0, /^COPY "([^"]|"")+"\."([^"]|"")+"/); name = substr($0, 6, RLENGTH - 5); inside = (name in does) ? does[name] : "keep"
    if (inside == "skip") { print ""; next }
    if (inside == "cut") { split("", left); n = split(drop[name], at, ","); for (i = 1; i <= n; i++) left[at[i]]; print "COPY " name " (" stay[name] ") FROM stdin;"; next }
    print; next
  }
  /^SELECT pg_catalog\.setval\(\047"/ { if (match($0, /"([^"]|"")+"\."([^"]|"")+"/) && does[substr($0, RSTART, RLENGTH)] == "quiet") { print ""; next } }
  { print }
  END { for (k in held) print k "\t" held[k] > counts }'
: > "$WORK/held.tsv"; : > "$WORK/rights.tsv"
started=$(date +%s)
set +e
{ echo 'BEGIN;' && open_copy -in "$DB_ARCHIVE" | gzip -dc | LC_ALL=C awk -v plan="$WORK/plan.tsv" -v counts="$WORK/held.tsv" -v rights="$WORK/rights.tsv" "$BY_PLAN" && echo 'RESET ALL;' && echo "$OFF" && echo 'COMMIT;'; } \
  | PGOPTIONS='-c client_min_messages=warning' "${PSQL[@]}" -q -f - 2>&1 > /dev/null \
  | sed -nE 's/^psql:[^:]*:([0-9]+): (ERROR|FATAL): +([0-9A-Z]{5}).*$/\1 \3/p' > "$WORK/load-error"
load=("${PIPESTATUS[@]}")
set -e
if [ "${load[1]}" != 0 ]; then
  read -r at code < "$WORK/load-error" || true
  fact "code=${code:-}"
  if [ -n "${at:-}" ] && [ "$at" -gt "$lines" ]; then
    AT=16
    fail "The copy loaded, but its scheduled jobs couldn't be switched off in the drill project (error code ${code:-unknown}), so nothing was kept."
  elif [ -n "${at:-}" ]; then
    # Where that is, from the copy's own lines: the table whose rows were going in, or the last one the
    # structure had named, or that it was among the roles, before both. Postgres's own words are never passed on: they can quote a row.
    place=$(open_copy -in "$DB_ARCHIVE" | gzip -dc | LC_ALL=C awk -v at="$(( at - 1 ))" '
      NR > at { next }
      inside { if ($0 == "\\.") { if (NR < at) name = ""; inside = 0 } next }
      /^COPY .* FROM stdin;$/ { match($0, /^COPY "([^"]|"")+"\."([^"]|"")+"/); name = substr($0, 6, RLENGTH - 5); inside = 1; next }
      /^RESET ALL;$/ { past = 1 }
      /^CREATE (EXTENSION|SCHEMA) / { if (match($0, /"([^"]|"")+"/)) near = substr($0, RSTART, RLENGTH); next }
      /^(CREATE|ALTER|GRANT|REVOKE|COMMENT|SELECT) / { if (match($0, /"([^"]|"")+"\."([^"]|"")+"/)) near = substr($0, RSTART, RLENGTH) }
      END { if (name != "") print "rows\t" name; else if (near != "") print "near\t" near; else if (!past) print "roles" }') || true
    where=""
    case "$place" in
      rows*) table=${place#rows$'\t'}
        # A column of ours the rows come with and the structure doesn't make: a change that went in between the copy's two halves.
        lacks=$(unlike "$WORK/shape-columns.tsv" "$WORK/copy-columns.tsv" | awk -F '\t' -v t="$table" '$1 == t && $3 == "rows" { print $1 "." $2 }' | plain | facts lacks)
        fact "rows=$(printf '%s' "$table" | plain)"
        where=", in the rows of $(printf '%s' "$table" | plain)"
        [ -z "$lacks" ] || where="$where, which come with a column the copy's structure doesn't have: $lacks" ;;
      roles) fact "stopped=roles"; where=", among the roles, before the first table" ;;
      near*) fact "near=$(printf '%s' "${place#near$'\t'}" | plain)"; where=", in the structure, at or after $(printf '%s' "${place#near$'\t'}" | plain)" ;;
    esac
    fail "Loading the copy into the drill project stopped at line $at of $lines (error code ${code:-unknown})$where. Nothing was kept: it loads in one go."
  fi
  fail "Loading the copy into the drill project failed (psql ended with ${load[1]}). Nothing was kept: it loads in one go."
fi
[ "${load[0]}" = 0 ] || fail "The copy couldn't be read a second time while loading. Nothing was kept: it loads in one go."
note "Loaded into the drill project in one go, in $(( $(date +%s) - started )) seconds."

# What was left out: each table and column by its name, and whether the copy held something in it.
awk -F '\t' 'FILENAME == ARGV[1] { held[$1, $2] = $3; next }
  { n = $2 == "" ? $4 : held[$1, $4] + 0; print $1 ($2 == "" ? "" : "." $2) "\t" ($3 == "worked out" ? 0 : n) "\t" $3 }' "$WORK/held.tsv" "$WORK/apart.tsv" | plain > "$WORK/left-out.tsv"
while IFS=$'\t' read -r what held why; do
  case "$why" in
    'worked out') note "Left out, because the drill project's Supabase works it out itself: $what." ;;
    shut) note "Left out, because Supabase lets nobody write it: $what ($held rows)." ;;
    counter) note "Not set, because the drill project's Supabase doesn't have it or doesn't let it be set: the counter $what." ;;
    *) if [ "$held" = 0 ]; then note "Not in the drill project's Supabase, and the copy holds nothing in it: $what."; else note "Left out, because the drill project's Supabase doesn't have it: $what ($held rows hold something in it). The copy still has it."; fi ;;
  esac
  case "$why:$held" in gone:0) fact "empty=$what" ;; gone:*) fact "held=$what" ;; *) fact "${why%% *}=$what" ;; esac   # shut, counter, worked
done < "$WORK/left-out.tsv"
rights=$(wc -l < "$WORK/rights.tsv" | tr -d ' ')
if [ "$rights" != 0 ]; then
  fact "rights=$rights"
  note "Left out, because every project's Supabase gives its own roles these itself: the right to change a setting, $(awk -F '\t' '{ printf "%s%s for %s", (NR > 1 ? ", " : ""), $2, $1 }' "$WORK/rights.tsv")."
fi

# Every table in the copy, counted in the drill project, in the copy's order (-1: not there). Not the whole tables left out.
AT=13
in_copy=$tables
awk -F '\t' 'FILENAME == ARGV[1] { if ($2 == "") out[$1]; next } !($1 in out)' "$WORK/apart.tsv" "$WORK/copy-rows.tsv" > "$WORK/copy-in.tsv"
tables=$(wc -l < "$WORK/copy-in.tsv" | tr -d ' ')
{
  printf "select case when to_regclass(t) is null then -1 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from ' || t, false, true, '')))[1]::text::bigint end from (values "
  cut -f1 "$WORK/copy-in.tsv" | sed "s/'/''/g" | awk -v q="'" '{ printf "%s(%d, %s%s%s)", (NR > 1 ? ", " : ""), NR, q, $0, q }'
  printf ") as v(i, t) order by i;\n"
} > "$WORK/count.sql"
"${PSQL[@]}" -At -f "$WORK/count.sql" > "$WORK/drill-rows.txt" || fail "The drill project's tables couldn't be counted."
paste <(cut -f1 "$WORK/copy-in.tsv") "$WORK/drill-rows.txt" > "$WORK/drill-rows.tsv"
same=$(comm -12 <(sort "$WORK/copy-in.tsv") <(sort "$WORK/drill-rows.tsv") | wc -l | tr -d ' ')
note "Tables holding the rows the copy says: $same of $tables.$([ "$tables" = "$in_copy" ] || echo " The copy has $in_copy: the others are named above.")"
if [ "$same" != "$tables" ]; then
  fact "wrong=$(( tables - same ))"; fact "absent=$(grep -c $'\t-1$' "$WORK/drill-rows.tsv" || true)"
  comm -23 <(sort "$WORK/copy-in.tsv") <(sort "$WORK/drill-rows.tsv") | cut -f1 > "$WORK/differs.txt"
  plain < "$WORK/differs.txt" | facts differs > /dev/null
  awk '{print "  differs: " $0}' "$WORK/differs.txt" | tee -a "$REPORT"
  fail "$(( tables - same )) tables in the drill project don't hold the rows the copy says (named above)."
fi
AT=16
on=$("${PSQL[@]}" -At -c "select case when to_regclass('cron.job') is null then 0 else (xpath('/row/n/text()', query_to_xml('select count(*) as n from cron.job where active', false, true, '')))[1]::text::int end") \
  || fail "The drill project's scheduled jobs couldn't be read."
[ "$on" = 0 ] || fail "$on of the copy's scheduled jobs are still on in the drill project. Delete the drill project now."
note "The copy's scheduled jobs are switched off in the drill project, so it calls nothing."

# ── Builder item 952: a rehearsal's two checks more, and its end ────────────────
if [ -n "$SCRATCH" ]; then
  say "Looking for anything the copy doesn't name, and at the rules between studios"
  AT=14
  # Every table there, in each schema the copy has tables in: its rows, whether its row rules are on,
  # and how many it has. A table that came with an extension is left to the extension, and one the
  # copy's own sign-in can't read holds nothing it wrote.
  cat > "$WORK/there.sql" <<'SQL'
create temp table asked as select unnest(string_to_array(:'schemas', ',')) as schema;
create temp table there (name text, held bigint, walls int, rules int);
do $$ declare t record; n bigint; begin
  for t in select c.oid, s.nspname, c.relname, c.relrowsecurity, (select count(*) from pg_policy p where p.polrelid = c.oid) as rules
    from pg_class c join pg_namespace s on s.oid = c.relnamespace join asked a on a.schema = s.nspname
    where c.relkind = 'r' and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  loop
    n := 0;
    if has_table_privilege(t.oid, 'select') then execute format('select count(*) from %I.%I', t.nspname, t.relname) into n; end if;
    insert into there values ('"' || replace(t.nspname, '"', '""') || '"."' || replace(t.relname, '"', '""') || '"', n, t.relrowsecurity::int, t.rules);
  end loop;
end $$;
select name, held, walls, rules from there order by name;
SQL
  schemas=$(cut -f1 "$WORK/copy-rows.tsv" | sed -E 's/^"(([^"]|"")+)"\..*$/\1/; s/""/"/g' | sort -u | paste -sd, -)
  "${PSQL[@]}" -q -At -F $'\t' -v schemas="$schemas" -f "$WORK/there.sql" > "$WORK/there.tsv" || fail "The scratch database's own tables couldn't be listed."
  # beyond: a table of ours that production's structure doesn't have, or rows in a table the copy doesn't
  #   name. (Supabase writes three lists of its own updates as the database starts; no copy holds them.)
  # missing: a table of ours that isn't there, or whose rows the copy never took, or came without one of its
  #   columns. (The copies of Google reviews are left out of it on purpose, builder item 545.)
  # open: a table whose row rules are off, or aren't as many as in production's structure.
  unlike "$WORK/shape-columns.tsv" "$WORK/copy-columns.tsv" | awk -F '\t' '$3 == "structure" { print $1 "\t" $2 }' > "$WORK/short.tsv"
  found=$(awk -F '\t' -v odd="$WORK/odd.txt" '
    function schema(t) { return substr(t, 1, index(t, "\".\"")) }
    BEGIN {
      theirs["\"auth\".\"schema_migrations\""]; theirs["\"storage\".\"migrations\""]; theirs["\"supabase_functions\".\"migrations\""]
      left["\"public\".\"presence_google_reviews\""]
    }
    FILENAME == ARGV[1] { said[$1]; next }
    FILENAME == ARGV[2] { ours[$1]; mine[schema($1)]; on[$1] = $2 + 0; rules[$1] = $3 + 0; next }
    FILENAME == ARGV[3] { missing++; print $1 "." $2 > odd; next }
    {
      there[$1]
      if (!($1 in said) && ((!($1 in ours) && schema($1) in mine) || (!($1 in theirs) && $2 + 0 > 0))) { beyond++; print $1 > odd }
      if ($1 in ours && (on[$1] > $3 + 0 || rules[$1] != $4 + 0)) open++
    }
    END {
      for (t in ours) if (!(t in there) || (!(t in said) && !(t in left))) { missing++; print t > odd }
      print beyond + 0, missing + 0, open + 0
    }' "$WORK/copy-rows.tsv" "$WORK/copy-shape.tsv" "$WORK/short.tsv" "$WORK/there.tsv") || fail "The scratch database's tables couldn't be checked against the copy's."
  read -r beyond missing open <<< "$found"
  if [ "$beyond" != 0 ] || [ "$missing" != 0 ]; then
    fact "wrong=$(( beyond + missing ))"
    odd=$(sort -u "$WORK/odd.txt" | plain | facts differs)
    fail "$beyond tables hold something the copy doesn't name, and $missing tables or columns of ours are missing, there or in the copy: $odd."
  fi
  AT=15   # (how many only: which table has a rule missing is no thing for a public log)
  [ "$open" = 0 ] || { fact "wrong=$open"; fail "$open tables don't have the row rules production's structure gives them."; }
  note "Nothing is there that the copy doesn't name, and every table has the row rules the copy's structure gives it."
  exit 0
fi

# ── Builder item 614: one site's rows, into a file of their own ─────────────────
if [ -n "$SITE_ID" ]; then
  say "Writing one site's rows into their own encrypted file"
  COPY_MADE="${made:-unknown}" REPORT="$REPORT" BACKUP_PASSPHRASE="$BACKUP_PASSPHRASE" bash "$(dirname "$0")/site-rows-extract.sh" || fail "That site's rows couldn't be written. The lines above say why."
  echo >> "$REPORT"
  echo "This run brought back the database only, for one site's rows, so the uploaded files were left out. The file is kept 7 days on this run's page: use \"Bring back one site's rows\" with this run's id, then delete the drill project and the DRILL_DB_URL secret (docs/RUN-SHEET.md, \"Restore\")." >> "$REPORT"
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat "$REPORT" >> "$GITHUB_STEP_SUMMARY"
  cat "$REPORT"
  exit 0
fi

# ── 2. The files ────────────────────────────────────────────────────────────────
say "Opening the newest copy of the uploaded files"
mkdir -p "$WORK/files"
# (only this script's own sentences go to the log)
open_copy -in "$ARCHIVE" \
  2> /dev/null | tar -C "$WORK/files" -xzf - 2> /dev/null || fail "The copy didn't open: a wrong BACKUP_PASSPHRASE, a damaged file, or no room left for it."
[ -f "$WORK/files/manifest.tsv" ] || fail "The copy has no list of its files (manifest.tsv)."
copied_at=$(cat "$WORK/files/copied-at.txt" 2>/dev/null || echo unknown)
files=$(( $(wc -l < "$WORK/files/manifest.tsv") - 1 ))
note "The copy of the uploaded files, made $copied_at, opened: $files files."

code=$(curl -sS -o "$WORK/keys.json" -w '%{http_code}' --max-time 30 -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "$MGMT/v1/projects/$DRILL_REF/api-keys?reveal=true") || code=000
[ "$code" = 200 ] || fail "Couldn't read the drill project's keys (HTTP $code)."
KEY=$(jq -r '([.[] | select(.name == "service_role" and (.api_key // "") != "")] + [.[] | select(.type == "secret" and (.api_key // "") != "")]) | first | .api_key // empty' "$WORK/keys.json")
rm -f "$WORK/keys.json"
[ -n "$KEY" ] || fail "The drill project's keys came back without a service key."
echo "::add-mask::$KEY"
SB="https://$DRILL_REF.supabase.co"

# The buckets come back with the database (storage.buckets); any that didn't is made again,
# private, before its files go back.
for b in $(cut -f1 "$WORK/files/manifest.tsv" | tail -n +2 | sort -u); do
  code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 30 -H "Authorization: Bearer $KEY" -H "apikey: $KEY" "$SB/storage/v1/bucket/$b") || code=000
  if [ "$code" != 200 ]; then
    curl -sS --fail -o /dev/null --max-time 30 -X POST -H "Authorization: Bearer $KEY" -H "apikey: $KEY" -H 'Content-Type: application/json' \
      --data "{\"id\":\"$b\",\"name\":\"$b\",\"public\":false}" "$SB/storage/v1/bucket" || fail "The bucket $b couldn't be made in the drill project."
    note "Bucket $b made again (the database copy didn't bring it)."
  fi
done
put=0; bad=0
while IFS=$'\t' read -r bucket bytes sha name; do
  [ "$bucket" = bucket ] && continue
  enc=$(jq -rn --arg n "$name" '$n | split("/") | map(@uri) | join("/")')
  type=$(file -b --mime-type "$WORK/files/files/$bucket/$name" 2>/dev/null || echo application/octet-stream)
  if curl -sS --fail --max-time 300 -o /dev/null -X POST -H "Authorization: Bearer $KEY" -H "apikey: $KEY" \
       -H "x-upsert: true" -H "Content-Type: $type" --data-binary "@$WORK/files/files/$bucket/$name" \
       "$SB/storage/v1/object/$bucket/$enc" 2>/dev/null; then
    put=$((put + 1))
  else
    bad=$((bad + 1))
  fi
done < "$WORK/files/manifest.tsv"
note "Files put back: $put of $files ($bad failed)."
[ "$bad" = 0 ] || fail "$bad files couldn't be put back into the drill project."

# Read every file back and check it is the same file.
same=0; diff=0
while IFS=$'\t' read -r bucket bytes sha name; do
  [ "$bucket" = bucket ] && continue
  enc=$(jq -rn --arg n "$name" '$n | split("/") | map(@uri) | join("/")')
  got=$(curl -sS --fail --max-time 300 -H "Authorization: Bearer $KEY" -H "apikey: $KEY" \
    "$SB/storage/v1/object/authenticated/$bucket/$enc" 2>/dev/null | sha256sum | cut -d' ' -f1) || got=""
  if [ "$got" = "$sha" ]; then same=$((same + 1)); else diff=$((diff + 1)); fi
done < "$WORK/files/manifest.tsv"
note "Files read back whole: $same of $files."
[ "$diff" = 0 ] || fail "$diff files came back different from the copy."

# ── 3. One client, opened ────────────────────────────────────────────────────────
say "Opening one client in the drill project"
SITE_SQL="select id from public.presence_sites where offline_at is null and (status = 'live' or last_published_at is not null) order by last_published_at desc nulls last limit 1"
site=$("${PSQL[@]}" -At -c "$SITE_SQL") || fail "The drill project's sites couldn't be read."
[ -n "$site" ] || fail "The copy has no live site to open."
media=$("${PSQL[@]}" -At -c "select storage_path from public.presence_media where site_id = '$site' and deleted_at is null and storage_path is not null") \
  || fail "The newest live site's files couldn't be listed in the drill project."
opened=0; missing=0
while IFS= read -r path; do
  [ -n "$path" ] || continue
  obj="${path#presence-media/}"
  enc=$(jq -rn --arg n "$obj" '$n | split("/") | map(@uri) | join("/")')
  code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 60 -H "Authorization: Bearer $KEY" -H "apikey: $KEY" \
    "$SB/storage/v1/object/authenticated/presence-media/$enc" 2>/dev/null) || code=000
  if [ "$code" = 200 ]; then opened=$((opened + 1)); else missing=$((missing + 1)); fi
done <<< "$media"
note "The newest live site in the copy, opened in the drill project: $opened of $((opened + missing)) of its files open."
[ "$missing" = 0 ] || fail "$missing of the newest live site's files don't open in the drill project."

echo >> "$REPORT"
echo "Everything came back. Delete the drill project and the DRILL_DB_URL secret now (docs/RUN-SHEET.md, \"Restore\"), unless production is lost and this project is the new production." >> "$REPORT"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat "$REPORT" >> "$GITHUB_STEP_SUMMARY"
cat "$REPORT"
