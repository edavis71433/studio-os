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
fact() { [ -z "$SCRATCH" ] || echo "$1" >> "$SCRATCH_OUT"; }   # what a rehearsal may repeat: a count of tables, a time, an error code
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
# (And, for a rehearsal: each table the structure makes, whether its row rules are on, and how many it has.)
copyinfo=$(open_copy -in "$DB_ARCHIVE" 2> /dev/null | gzip -dc 2> /dev/null | awk -v list="$WORK/copy-rows.tsv" -v shapes="$WORK/copy-shape.tsv" '
    inside { if ($0 == "\\.") { inside = 0; got[name] = n } else n++; next }
    /^CREATE TABLE IF NOT EXISTS "/ { if (match($0, /"([^"]|"")+"\."([^"]|"")+"/)) shape[substr($0, RSTART, RLENGTH)] = 1; next }
    /^ALTER TABLE .* ENABLE ROW LEVEL SECURITY;$/ { if (match($0, /"([^"]|"")+"\."([^"]|"")+"/)) on[substr($0, RSTART, RLENGTH)] = 1; next }
    /^CREATE POLICY "/ { sub(/^CREATE POLICY "([^"]|"")+" ON /, ""); if (match($0, /^"([^"]|"")+"\."([^"]|"")+"/)) rules[substr($0, 1, RLENGTH)]++; next }
    /^COPY .* FROM stdin;$/ { match($0, /^COPY "([^"]|"")+"\."([^"]|"")+"/); name = substr($0, 6, RLENGTH - 5); n = 0; inside = 1; next }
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
note "The copy of the database, made ${made:-at an unknown time}, opened: $tables tables, $rows rows."
fact "tables=$tables"; fact "made=${made:-}"

say "Loading it into the drill project"
AT=12
# One transaction: BEGIN, the copy, then the copy's scheduled jobs switched off (they would
# call the old project's address), then COMMIT, sent only once the whole copy has gone in.
# Anything short of that is rolled back, so a half-loaded project can't pass for a restore.
# Builder item 952: a Supabase project lets its owner read cron.job but not write to it, so the
# jobs go off through pg_cron's own function: an UPDATE is refused, even with no jobs there.
OFF="DO \$drill\$ DECLARE j record; BEGIN IF to_regclass('cron.job') IS NOT NULL THEN FOR j IN SELECT jobid FROM cron.job WHERE active LOOP PERFORM cron.alter_job(job_id := j.jobid, active := false); END LOOP; END IF; END \$drill\$;"
# Builder item 952: two of Supabase's own storage tables (buckets_vectors, vector_indexes) can be read
# but not written to either, and COPY into them is refused, empty or not. So a table of Supabase's
# own that the copy holds no rows for is left out: two blank lines, so psql's line numbers stay the
# copy's. A table of ours always goes in, empty or not.
ONLY_ROWS='
  held != "" { if ($0 == "\\.") { print ""; print ""; held = ""; next } print held; held = ""; inside = 1 }
  inside { print; if ($0 == "\\.") inside = 0; next }
  /^COPY "public"\..* FROM stdin;$/ { inside = 1; print; next }
  /^COPY .* FROM stdin;$/ { held = $0; next }
  { print }'
started=$(date +%s)
set +e
{ echo 'BEGIN;' && open_copy -in "$DB_ARCHIVE" | gzip -dc | LC_ALL=C awk "$ONLY_ROWS" && echo 'RESET ALL;' && echo "$OFF" && echo 'COMMIT;'; } \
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
    fail "Loading the copy into the drill project stopped at line $at of $lines (error code ${code:-unknown}). Nothing was kept: it loads in one go."
  fi
  fail "Loading the copy into the drill project failed (psql ended with ${load[1]}). Nothing was kept: it loads in one go."
fi
[ "${load[0]}" = 0 ] || fail "The copy couldn't be read a second time while loading. Nothing was kept: it loads in one go."
note "Loaded into the drill project in one go, in $(( $(date +%s) - started )) seconds."

# Every table in the copy, counted in the drill project, in the copy's order (-1: not there).
AT=13
{
  printf "select case when to_regclass(t) is null then -1 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from ' || t, false, true, '')))[1]::text::bigint end from (values "
  cut -f1 "$WORK/copy-rows.tsv" | sed "s/'/''/g" | awk -v q="'" '{ printf "%s(%d, %s%s%s)", (NR > 1 ? ", " : ""), NR, q, $0, q }'
  printf ") as v(i, t) order by i;\n"
} > "$WORK/count.sql"
"${PSQL[@]}" -At -f "$WORK/count.sql" > "$WORK/drill-rows.txt" || fail "The drill project's tables couldn't be counted."
paste <(cut -f1 "$WORK/copy-rows.tsv") "$WORK/drill-rows.txt" > "$WORK/drill-rows.tsv"
same=$(comm -12 <(sort "$WORK/copy-rows.tsv") <(sort "$WORK/drill-rows.tsv") | wc -l | tr -d ' ')
note "Tables holding the rows the copy says: $same of $tables."
if [ "$same" != "$tables" ]; then
  fact "wrong=$(( tables - same ))"; fact "absent=$(grep -c $'\t-1$' "$WORK/drill-rows.tsv" || true)"
  comm -23 <(sort "$WORK/copy-rows.tsv") <(sort "$WORK/drill-rows.tsv") | cut -f1 | awk '{print "  differs: " $0}' | tee -a "$REPORT"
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
  # missing: a table of ours that isn't there, or whose rows the copy never took. (The copies of Google
  #   reviews are left out of it on purpose, builder item 545.)
  # open: a table whose row rules are off, or aren't as many as in production's structure.
  found=$(awk -F '\t' '
    function schema(t) { return substr(t, 1, index(t, "\".\"")) }
    BEGIN {
      theirs["\"auth\".\"schema_migrations\""]; theirs["\"storage\".\"migrations\""]; theirs["\"supabase_functions\".\"migrations\""]
      left["\"public\".\"presence_google_reviews\""]
    }
    FILENAME == ARGV[1] { said[$1]; next }
    FILENAME == ARGV[2] { ours[$1]; mine[schema($1)]; on[$1] = $2 + 0; rules[$1] = $3 + 0; next }
    {
      there[$1]
      if (!($1 in said) && !($1 in ours) && schema($1) in mine) beyond++
      else if (!($1 in said) && !($1 in theirs) && $2 + 0 > 0) beyond++
      if ($1 in ours && (on[$1] > $3 + 0 || rules[$1] != $4 + 0)) open++
    }
    END {
      for (t in ours) if (!(t in there) || (!(t in said) && !(t in left))) missing++
      print beyond + 0, missing + 0, open + 0
    }' "$WORK/copy-rows.tsv" "$WORK/copy-shape.tsv" "$WORK/there.tsv") || fail "The scratch database's tables couldn't be checked against the copy's."
  read -r beyond missing open <<< "$found"
  if [ "$beyond" != 0 ] || [ "$missing" != 0 ]; then
    fact "wrong=$(( beyond + missing ))"
    fail "$beyond tables hold something the copy doesn't name, and $missing tables of ours are missing, there or in the copy."
  fi
  AT=15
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
