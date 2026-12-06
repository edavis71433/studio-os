#!/usr/bin/env bash
# ── One site's rows, written from the drill project into their own encrypted file (builder item 614) ──
# Item 546 found that one client's records could not be brought back without rolling every
# client back to the same day. Item 507's daily copy of the database already loads into a
# throwaway project (scripts/restore-drill.sh). Given one site, the drill then runs this: every
# row of that site in the throwaway project is written into a file of its own, encrypted as it
# is read, the way the daily copy is. "Bring back one site's rows" (.github/workflows/site-rows.yml,
# scripts/site-rows-load.sh) adds the rows production is missing from that file, after a dry run
# and Eric's yes.
#
# A site's rows are:
#   - its own presence_sites row;
#   - every row whose site_id is that site, in every table of the public schema with a site_id
#     column, except email_outbox: its rows are emails waiting to be sent or already sent, and
#     bringing one back could send it again or raise a false "not sent" alarm.
# Tables with no site_id column (the customer records in clients, the sign-ins, a studio's links
# to its customers) are not in the file. The file says which tables it holds.
#
# The rows go from the drill database through awk, gzip and openssl into the file: no readable
# copy is written. awk keeps only each table's name and count, so the file ends with its own
# list, the way the daily copy does, and the load checks every table against it. The log and the
# report carry counts and table names, never a row.
#
#   PROD_REF           production's project ref, only to refuse it
#   DRILL_DB_URL       the throwaway project's database address
#   DRILL_REF          the throwaway project's ref
#   SITE_ID            the site, by its id
#   SITE_OUT           where the encrypted file goes
#   BACKUP_PASSPHRASE  encrypts it, as it encrypts the daily copies
#   COPY_MADE          when the daily copy it came from was made (the drill passes it on)
#   REPORT             the drill's report, which this adds to
set -euo pipefail

: "${PROD_REF:?}" "${DRILL_DB_URL:?}" "${DRILL_REF:?}" "${SITE_ID:?}" "${SITE_OUT:?}" "${BACKUP_PASSPHRASE:?}"
COPY_MADE="${COPY_MADE:-unknown}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/site-rows.XXXXXX")"
REPORT="${REPORT:-$WORK/report.md}"
trap 'rm -rf "$WORK"' EXIT

fail() { echo "::error title=One site's rows::$*"; [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "One site's rows: stopped. $*" >> "$GITHUB_STEP_SUMMARY"; exit 1; }
note() { echo "$*"; echo "- $*" >> "$REPORT"; }
SEAL=(openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -salt -pass env:BACKUP_PASSPHRASE)
OPEN=(openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE)
# Errors say the line and the code only: never a message, which could quote a row.
PSQL=(psql "$DRILL_DB_URL" -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -v SHOW_CONTEXT=never)

# ── 0. Never production, and one real site ───────────────────────────────────────
[[ "$SITE_ID" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || fail "The site must be named by its id, like 1b2c3d4e-0000-4000-8000-000000000000. Nothing was written."
[ "$DRILL_REF" != "$PROD_REF" ] || fail "The drill project is production. Nothing was written."
case "$DRILL_DB_URL" in *"$PROD_REF"*) fail "The drill database address points at production. Nothing was written." ;; esac
case "$DRILL_DB_URL" in *"$DRILL_REF"*) ;; *) fail "The drill database address doesn't name the drill project, $DRILL_REF. Nothing was written." ;; esac
found=$("${PSQL[@]}" -At -c "select count(*) from public.presence_sites where id = '$SITE_ID'") || fail "The drill project's sites couldn't be read."
[ "$found" = 1 ] || fail "The copy has no site with the id $SITE_ID, so there is nothing of it to bring back. Nothing was written."

# ── 1. Which tables hold its rows ────────────────────────────────────────────────
# Each table with its columns, quoted, in their order. Generated columns are left out: they are
# worked out again when a row goes in. presence_sites first, then the rest by name.
"${PSQL[@]}" -At -F $'\t' -c "
  with t as (
    select c.table_name, case when c.table_name = 'presence_sites' then 'id' else 'site_id' end as key
      from information_schema.columns c
      join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.column_name = 'site_id' and c.table_name <> 'email_outbox'
    union
    select 'presence_sites', 'id')
  select '\"public\".\"' || replace(t.table_name, '\"', '\"\"') || '\"', t.key,
         string_agg('\"' || replace(c.column_name, '\"', '\"\"') || '\"', ', ' order by c.ordinal_position)
    from t join information_schema.columns c on c.table_schema = 'public' and c.table_name = t.table_name and c.is_generated = 'NEVER'
   group by t.table_name, t.key
   order by (t.table_name <> 'presence_sites'), t.table_name" > "$WORK/tables.tsv" || fail "The drill project's tables couldn't be listed."
tables=$(wc -l < "$WORK/tables.tsv" | tr -d ' ')
[ "$tables" -gt 0 ] || fail "The drill project has no table with a site column."

# One psql session writes every table in turn: its COPY line, its rows, the end mark. The
# names come from the drill database's own catalogue, never from a person; the site id was
# checked to be an id above.
q() { printf '%s' "$1" | sed "s/'/''/g"; }
while IFS=$'\t' read -r name key cols; do
  printf "select 'COPY %s (%s) FROM stdin;';\n" "$(q "$name")" "$(q "$cols")"
  printf "copy (select %s from %s where \"%s\" = '%s') to stdout;\n" "$cols" "$name" "$key" "$SITE_ID"
  printf '%s\n' "select '\\.';"
done < "$WORK/tables.tsv" > "$WORK/extract.sql"

# ── 2. The rows, encrypted as they are read ──────────────────────────────────────
written=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
rm -f "$SITE_OUT"
if ! { printf -- '-- Studio OS site rows\n-- site %s\n-- from %s\n-- copy made %s\n-- written %s\n' "$SITE_ID" "$DRILL_REF" "$COPY_MADE" "$written" \
       && "${PSQL[@]}" -At -f "$WORK/extract.sql"; } \
  | awk -v totals="$WORK/totals" '
      { print }
      inside { if ($0 == "\\.") { inside = 0; list[++t] = name "\t" n; all += n } else n++; next }
      /^COPY "public"\.".*" \(.*\) FROM stdin;$/ { match($0, /^COPY "([^"]|"")+"\."([^"]|"")+"/); name = substr($0, 6, RLENGTH - 5); n = 0; inside = 1 }
      END {
        if (inside || !t) exit 3
        for (i = 1; i <= t; i++) print "-- rows\t" list[i]
        print "-- end of the site rows: " t " tables, " all " rows"
        print t, all > totals
      }' \
  | gzip -n \
  | "${SEAL[@]}" -out "$SITE_OUT"; then
  rm -f "$SITE_OUT"
  fail "Writing the site's rows stopped part-way, so no file was kept."
fi
read -r got_tables got_rows < "$WORK/totals" || fail "The site's rows couldn't be counted."
[ "$got_tables" = "$tables" ] || { rm -f "$SITE_OUT"; fail "The file holds $got_tables tables where $tables were listed, so it was not kept."; }

# ── 3. It opens, whole, to every row it counted ──────────────────────────────────
# The rows pass through awk only; what comes out is the counts, by table.
"${OPEN[@]}" -in "$SITE_OUT" 2> /dev/null | gzip -dc 2> /dev/null | awk -v list="$WORK/counts.tsv" '
    inside { if ($0 == "\\.") { inside = 0; got[name] = n } else n++; next }
    /^COPY "public"\.".*" \(.*\) FROM stdin;$/ { match($0, /^COPY "([^"]|"")+"\."([^"]|"")+"/); name = substr($0, 6, RLENGTH - 5); n = 0; inside = 1; next }
    /^-- rows\t/ { split(substr($0, 9), f, "\t"); said[f[1]] = f[2]; order[++t] = f[1]; next }
    /^-- end of the site rows: / { end = NR }
    END {
      if (inside || end != NR || !t) exit 1
      for (i = 1; i <= t; i++) { k = order[i]; if (!(k in got) || got[k] + 0 != said[k] + 0) exit 1; print k "\t" said[k] > list }
      for (k in got) if (!(k in said)) exit 1
    }' || { rm -f "$SITE_OUT"; fail "The encrypted file didn't open to every row it counted, so it was not kept."; }

with_rows=$(awk -F '\t' '$2 > 0' "$WORK/counts.tsv" | wc -l | tr -d ' ')
note "One site's rows, from the copy made $COPY_MADE: $got_rows rows from $with_rows of the $got_tables tables with a site column, in one encrypted file of $(wc -c < "$SITE_OUT" | tr -d ' ') bytes."
awk -F '\t' '$2 > 0 { print "  " $1 ": " $2 }' "$WORK/counts.tsv" | tee -a "$REPORT"
note "Not in the file: email_outbox, and every table with no site column, like the customer records, the sign-ins and a studio's links to its customers."
