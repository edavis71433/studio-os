#!/usr/bin/env bash
# ── Bring back one site's rows into production, from its own encrypted file (builder item 614) ──
# The restore drill, given a site, writes that site's rows from a daily copy of the database into
# a file of their own (scripts/site-rows-extract.sh). This adds the rows production is missing
# from that file, run by hand from .github/workflows/site-rows.yml, with Eric's yes each time.
# docs/RUN-SHEET.md, "Restore", has the steps around it.
#
#   - A dry run comes first. Without a code it does the whole add inside one database
#     transaction, counts what went in, then cancels the transaction, so nothing is kept. It
#     writes the counts, table by table, and a code made from the file, the site and those
#     counts.
#   - The add is the same run with that code. It cancels everything unless the code matches
#     what it finds, so it adds exactly what the dry run showed: if production changed in
#     between, the counts change, the code no longer fits, and it asks for a new dry run.
#   - It only adds rows that are missing: INSERT ... ON CONFLICT DO NOTHING, never an update or
#     a delete, so a row production still has, even a newer one or one marked deleted, wins.
#   - One transaction: everything goes in, or nothing does.
#   - One site, named by its id in a typed phrase: "bring back <site id>". The file must hold
#     that site and only its rows.
#   - Only production: the database address must name production's ref, and the file must have
#     come from a copy, not from production.
#
# Triggers and foreign keys. The rows go in with session_replication_role = replica, as Supabase's
# own restore of a data dump does. That keeps every trigger quiet, so the rows come back exactly as
# they were in the copy and nothing already here is touched: an insert into the site's history
# would otherwise run presence_note_site_change, which updates the presence_sites row, and an
# insert would stamp new "asked" times on tasks and surveys. Replica mode also skips the
# database's own foreign key checks, so this script checks them itself before anything is kept:
# every foreign key of every table it added to, against the rows it added. A row that points at
# something production doesn't have stops the whole add, and the dry run says so first.
#
# The log, the run's summary and the site's history line carry table names and counts. Never a
# row: errors from the database say the line and the error code, not the message.
#
#   PROD_REF           production's project ref (SUPABASE_PROJECT_REF_PROD)
#   PROD_DB_URL        production's database address (SUPABASE_DB_URL); must name PROD_REF
#   SITE_FILE          the site's encrypted rows, from the drill run's artifact
#   BACKUP_PASSPHRASE  opens it
#   PHRASE             "bring back <site id>"
#   CODE               blank for a dry run; the dry run's code to add the rows
set -euo pipefail

: "${PROD_REF:?}" "${PROD_DB_URL:?}" "${SITE_FILE:?}" "${BACKUP_PASSPHRASE:?}"
PHRASE="${PHRASE:-}"
CODE="${CODE:-}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/site-rows-load.XXXXXX")"
REPORT="${REPORT:-$WORK/report.md}"
trap 'rm -rf "$WORK"' EXIT

fail() { echo "::error title=Bring back one site's rows::$*"; [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "Bring back one site's rows: stopped. $*" >> "$GITHUB_STEP_SUMMARY"; exit 1; }
note() { echo "$*"; echo "$*" >> "$REPORT"; }
OPEN=(openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE)

# ── 0. The phrase, the code, and production only ─────────────────────────────────
uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
re="^bring back ($uuid)\$"
[[ "$PHRASE" =~ $re ]] || fail "Type bring back, one space, and the site's id, like: bring back 1b2c3d4e-0000-4000-8000-000000000000. Nothing was done."
SITE_ID="${BASH_REMATCH[1]}"
MODE=dry WANT=""
if [ -n "$CODE" ]; then
  WANT=$(printf '%s' "$CODE" | tr 'abcdef' 'ABCDEF' | tr -d ' -')
  [[ "$WANT" =~ ^[0-9A-F]{8}$ ]] || fail "The code is the eight letters and numbers the dry run wrote, like 3F9A-0C21. Nothing was done."
  WANT="${WANT:0:4}-${WANT:4:4}"
  MODE=add
fi
case "$PROD_DB_URL" in *"$PROD_REF"*) ;; *) fail "The database address isn't production's ($PROD_REF). Nothing was done." ;; esac
[ -s "$SITE_FILE" ] || fail "There is no file of the site's rows to read. Nothing was done."

# ── 1. The file opens, is whole, and holds this one site ─────────────────────────
# The rows pass through awk only. What is kept: the file's first lines (the site, the project it
# came from, the copy's date) and each table's name, count and columns, for the steps below.
"${OPEN[@]}" -in "$SITE_FILE" 2> /dev/null | gzip -dc 2> /dev/null | awk -v head="$WORK/head.txt" -v list="$WORK/tables.tsv" '
    function bad_file() { bad = 1; exit 1 }
    NR == 1 { if ($0 != "-- Studio OS site rows") bad_file(); next }
    NR == 2 { if ($0 !~ /^-- site /) bad_file(); site = substr($0, 9); next }
    NR == 3 { if ($0 !~ /^-- from /) bad_file(); from = substr($0, 9); next }
    NR == 4 { if ($0 !~ /^-- copy made /) bad_file(); made = substr($0, 14); next }
    NR == 5 { if ($0 !~ /^-- written /) bad_file(); next }
    inside { if ($0 == "\\.") { inside = 0; got[name] = n } else n++; next }
    /^COPY "public"\."([^"]|"")+" \(.+\) FROM stdin;$/ {
      if (ended) bad_file()
      match($0, /^COPY "public"\."([^"]|"")+"/); name = substr($0, 6, RLENGTH - 5)
      if (name in cols) bad_file()
      cols[name] = substr($0, RLENGTH + 3, length($0) - RLENGTH - 15); order[++t] = name; n = 0; inside = 1; next
    }
    /^-- rows\t/ { split(substr($0, 9), f, "\t"); said[f[1]] = f[2]; listed++; next }
    /^-- end of the site rows: / { ended = NR; next }
    { bad_file() }
    END {
      if (bad || inside || ended != NR || !t || listed != t) exit 1
      for (i = 1; i <= t; i++) { k = order[i]; if (!(k in said) || got[k] + 0 != said[k] + 0) exit 1; all += got[k]; print k "\t" got[k] "\t" cols[k] > list }
      print site "\t" from "\t" made "\t" t "\t" all > head
    }' || fail "The file of the site's rows didn't open, or isn't whole: a wrong BACKUP_PASSPHRASE, or a damaged file. Nothing was done."
IFS=$'\t' read -r file_site file_from copy_made tables rows < "$WORK/head.txt"
[ "$file_site" = "$SITE_ID" ] || fail "The file holds another site's rows, not $SITE_ID's. Nothing was done."
[ -n "$file_from" ] && [ "$file_from" != "$PROD_REF" ] || fail "The file was written from production, not from a copy. Nothing was done."
case "$PROD_DB_URL" in *"$file_from"*) fail "The database address points at the project the file was written from, not at production. Nothing was done." ;; esac
digest=$(openssl dgst -sha256 -r "$SITE_FILE" | cut -d' ' -f1)
[[ "$digest" =~ ^[0-9a-f]{64}$ ]] || fail "The file couldn't be fingerprinted."
note "The file of site $SITE_ID's rows, from the copy made $copy_made, opened: $rows rows in $tables tables."

# ── 2. What the database runs ────────────────────────────────────────────────────
# Before the rows: one transaction, triggers quiet (see the top), time limits, and the site, the
# file's fingerprint and the code asked for, kept for the checks at the end.
cat > "$WORK/start.sql" << SQL
BEGIN;
SET LOCAL session_replication_role = replica;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '15min';
SET LOCAL idle_in_transaction_session_timeout = '10min';
SET LOCAL site_rows.site = '$SITE_ID';
SET LOCAL site_rows.file = '$digest';
SET LOCAL site_rows.want = '$WANT';
CREATE TEMP TABLE site_rows_map (n int PRIMARY KEY, tbl text NOT NULL, key text NOT NULL, cols text NOT NULL, in_file bigint, added bigint) ON COMMIT DROP;
CREATE TEMP TABLE site_rows_problems (tbl text NOT NULL, what text NOT NULL, n bigint NOT NULL) ON COMMIT DROP;
SQL

# After the rows: the checks, the adds, the counts and the code. Every name comes from the
# catalogue or the file's table list, quoted; nothing in a row is ever run.
cat > "$WORK/plan.sql" << 'SQL'
-- Each table is one this restore may add to, production has its site column, and every row is this site's.
DO $site_rows$
DECLARE m record; c bigint;
BEGIN
  FOR m IN SELECT * FROM site_rows_map ORDER BY n LOOP
    IF m.tbl <> '"public"."presence_sites"' AND (m.tbl = '"public"."email_outbox"' OR NOT EXISTS (
        SELECT 1 FROM pg_attribute WHERE attrelid = m.tbl::regclass AND attname = 'site_id' AND NOT attisdropped)) THEN
      INSERT INTO site_rows_problems VALUES (m.tbl, 'is not a table this brings back', 0);
      CONTINUE;
    END IF;
    EXECUTE format('SELECT count(*) FROM pg_temp.%I', 'site_rows_s' || m.n) INTO c;
    UPDATE site_rows_map SET in_file = c, added = 0 WHERE n = m.n;
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = ('pg_temp.site_rows_s' || m.n)::regclass AND attname = m.key AND NOT attisdropped) THEN
      INSERT INTO site_rows_problems VALUES (m.tbl, 'has no site column in the file', 0);
      CONTINUE;
    END IF;
    EXECUTE format('SELECT count(*) FROM pg_temp.%I WHERE %I::text IS DISTINCT FROM %L', 'site_rows_s' || m.n, m.key, current_setting('site_rows.site')) INTO c;
    IF c > 0 THEN INSERT INTO site_rows_problems VALUES (m.tbl, 'holds rows of another site', c); END IF;
  END LOOP;
END $site_rows$;

-- Add what is missing. ON CONFLICT DO NOTHING: a row production has under any unique key stays as it is.
-- A table whose rows can't go in (a value production no longer takes, say) is undone on its own and
-- named with its error code; the run then keeps nothing.
DO $site_rows$
DECLARE m record; f bigint; a bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM site_rows_problems) THEN RETURN; END IF;
  FOR m IN SELECT * FROM site_rows_map ORDER BY n LOOP
    EXECUTE format('SELECT count(*) FROM pg_temp.%I', 'site_rows_s' || m.n) INTO f;
    BEGIN
      EXECUTE format('WITH ins AS (INSERT INTO %s (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM pg_temp.%I ON CONFLICT DO NOTHING RETURNING *) INSERT INTO pg_temp.%I SELECT * FROM ins',
                     m.tbl, m.cols, m.cols, 'site_rows_s' || m.n, 'site_rows_a' || m.n);
      GET DIAGNOSTICS a = ROW_COUNT;
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO site_rows_problems VALUES (m.tbl, 'could not be added (error code ' || SQLSTATE || ')', f);
      a := 0;
    END;
    UPDATE site_rows_map SET in_file = f, added = a WHERE n = m.n;
  END LOOP;
END $site_rows$;

-- Replica mode skips the foreign key checks, so check them here: every row added must point at rows that are here.
DO $site_rows$
DECLARE m record; k record; c bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM site_rows_problems) THEN RETURN; END IF;
  FOR m IN SELECT * FROM site_rows_map WHERE added > 0 ORDER BY n LOOP
    FOR k IN
      SELECT format('%I.%I', rn.nspname, rc.relname) AS ref,
             (SELECT string_agg(format('a.%I IS NOT NULL', la.attname), ' AND ')
                FROM unnest(con.conkey) AS x(attnum) JOIN pg_attribute la ON la.attrelid = con.conrelid AND la.attnum = x.attnum) AS filled,
             (SELECT string_agg(format('r.%I = a.%I', ra.attname, la.attname), ' AND ')
                FROM unnest(con.conkey, con.confkey) AS x(l, r)
                JOIN pg_attribute la ON la.attrelid = con.conrelid AND la.attnum = x.l
                JOIN pg_attribute ra ON ra.attrelid = con.confrelid AND ra.attnum = x.r) AS joined
        FROM pg_constraint con JOIN pg_class rc ON rc.oid = con.confrelid JOIN pg_namespace rn ON rn.oid = rc.relnamespace
       WHERE con.conrelid = m.tbl::regclass AND con.contype = 'f'
    LOOP
      EXECUTE format('SELECT count(*) FROM pg_temp.%I a WHERE %s AND NOT EXISTS (SELECT 1 FROM %s r WHERE %s)', 'site_rows_a' || m.n, k.filled, k.ref, k.joined) INTO c;
      IF c > 0 THEN INSERT INTO site_rows_problems VALUES (m.tbl, 'would point at rows production doesn''t have, in ' || k.ref, c); END IF;
    END LOOP;
  END LOOP;
END $site_rows$;

-- The code: the site, the file and what this run added, table by table. Only when there is something to add and nothing wrong.
CREATE TEMP TABLE site_rows_code ON COMMIT DROP AS
  SELECT upper(substr(h, 1, 4) || '-' || substr(h, 5, 4)) AS code
    FROM (SELECT encode(sha256(convert_to('site-rows|' || current_setting('site_rows.site') || '|' || current_setting('site_rows.file') || '|'
                 || string_agg(tbl || '=' || added, ',' ORDER BY tbl), 'UTF8')), 'hex') AS h, sum(added) AS total
            FROM site_rows_map) x
   WHERE total > 0 AND NOT EXISTS (SELECT 1 FROM site_rows_problems);

-- What this run found, counts only.
SELECT 'count' || E'\t' || tbl || E'\t' || coalesce(in_file, 0) || E'\t' || coalesce(added, 0) FROM site_rows_map ORDER BY n;
SELECT 'problem' || E'\t' || tbl || E'\t' || what || E'\t' || n FROM site_rows_problems ORDER BY tbl;
SELECT 'code' || E'\t' || code FROM site_rows_code;
SQL

if [ "$MODE" = dry ]; then
  printf '%s\n' 'ROLLBACK;' "SELECT 'end-of-run' || E'\\t' || 'dry';" > "$WORK/end.sql"
else
  cat > "$WORK/end.sql" << 'SQL'
DO $site_rows$
BEGIN
  IF EXISTS (SELECT 1 FROM site_rows_problems) THEN RAISE EXCEPTION USING ERRCODE = 'DDSR1'; END IF;
  IF NOT EXISTS (SELECT 1 FROM site_rows_code) THEN RAISE EXCEPTION USING ERRCODE = 'DDSR2'; END IF;
  IF (SELECT code FROM site_rows_code) <> current_setting('site_rows.want') THEN RAISE EXCEPTION USING ERRCODE = 'DDSR3'; END IF;
END $site_rows$;
-- One line in the site's own history: counts and the copy's date, never a row.
INSERT INTO public.presence_change_events (site_id, entity_type, action, summary, actor_kind, provenance, detail)
SELECT current_setting('site_rows.site')::uuid, 'restore', 'restore',
       'Brought back ' || sum(added) || ' rows of this site from the copy of the database made ' || current_setting('site_rows.copy_made'),
       'system', 'import',
       jsonb_build_object('one_site_restore', jsonb_object_agg(regexp_replace(tbl, '^"public"\."(.*)"$', '\1'), added) FILTER (WHERE added > 0), 'copy_made', current_setting('site_rows.copy_made'))
  FROM site_rows_map
HAVING sum(added) > 0 AND EXISTS (SELECT 1 FROM public.presence_sites WHERE id = current_setting('site_rows.site')::uuid);
COMMIT;
SQL
  printf '%s\n' "SELECT 'end-of-run' || E'\\t' || 'added';" >> "$WORK/end.sql"
fi
# the copy's date, for the history line: as the file says it, if it looks like a date
case "$copy_made" in [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*) made_day="${copy_made%%T*}" ;; *) made_day="an unknown day" ;; esac
printf '%s\n' "SET LOCAL site_rows.copy_made = '$made_day';" >> "$WORK/start.sql"

# ── 3. Run it ───────────────────────────────────────────────────────────────────
# The stream: the start, then each table's rows into a staging table of its own (production's
# columns, only those the file has), then the plan and the end. awk passes the rows through and
# writes the SQL around them from the file's own table lines, which step 1 checked. It writes the
# plan only after the file's last line, so a file cut short leaves nothing but an open
# transaction, which the database cancels when psql leaves. lines.tsv says where each part
# starts, so a stop can be named by its table.
set +e
"${OPEN[@]}" -in "$SITE_FILE" 2> /dev/null | gzip -dc 2> /dev/null \
  | awk -v start="$WORK/start.sql" -v plan="$WORK/plan.sql" -v end="$WORK/end.sql" -v lines="$WORK/lines.tsv" -v q="'" '
      function out(s) { print s; at++ }
      function from_file(f,   l) { while ((getline l < f) > 0) out(l); close(f) }
      function lit(s) { gsub(q, q q, s); return q s q }
      function part(what) { printf "%s\t%s\n", what, at + 1 >> lines; close(lines) }
      BEGIN { part("the start"); from_file(start) }
      NR <= 5 { next }
      inside { out($0); if ($0 == "\\.") inside = 0; next }
      /^COPY "public"\."([^"]|"")+" \(.+\) FROM stdin;$/ {
        match($0, /^COPY "public"\."([^"]|"")+"/); name = substr($0, 6, RLENGTH - 5); cols = substr($0, RLENGTH + 3, length($0) - RLENGTH - 15); n++
        key = (name == "\"public\".\"presence_sites\"") ? "id" : "site_id"
        part(name)
        out("CREATE TEMP TABLE site_rows_s" n " ON COMMIT DROP AS SELECT " cols " FROM " name " WITH NO DATA;")
        out("CREATE TEMP TABLE site_rows_a" n " ON COMMIT DROP AS SELECT * FROM " name " WITH NO DATA;")
        out("INSERT INTO site_rows_map (n, tbl, key, cols) VALUES (" n ", " lit(name) ", " lit(key) ", " lit(cols) ");")
        out("COPY site_rows_s" n " (" cols ") FROM stdin;")
        inside = 1; next
      }
      /^-- end of the site rows: / { done = 1 }
      END { if (inside || !done) exit 1; part("the checks"); from_file(plan); part("the end"); from_file(end) }' \
  | PGOPTIONS='-c client_min_messages=warning' psql "$PROD_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -v SHOW_CONTEXT=never -f - 2>&1 > "$WORK/out.tsv" \
  | sed -nE 's/^psql:[^:]*:([0-9]+): (ERROR|FATAL): +([0-9A-Z]{5}).*$/\1 \3/p' > "$WORK/error"
run=("${PIPESTATUS[@]}")
set -e
at="" code=""
read -r at code < "$WORK/error" || true

# Which part a stop came from: the start, a table (by its name), the checks or the end.
where() {
  local line="$1" what first found="the start"
  while IFS=$'\t' read -r what first; do
    [ "$line" -ge "$first" ] && found="$what"
  done < "$WORK/lines.tsv"
  printf '%s' "$found"
}
msg=""
if [ -n "$code" ]; then
  part=$(where "${at:-0}" 2> /dev/null || echo "the start")
  case "$part" in '"public".'*) table="$part" ;; *) table="" ;; esac
  case "$code" in
    DDSR1) msg="Something in the file can't be added as it is, named above, so nothing was added." ;;
    DDSR2) msg="Every row of this site in the file is already here, so there is nothing to add and nothing was added." ;;
    DDSR3) msg="The code doesn't match what this run found: production changed since the dry run, or the code was typed wrong. Nothing was added. Run the dry run again and use its new code." ;;
    42P01) msg="Production has no table ${table:-named in the file}, so nothing was added." ;;
    42703) msg="A column of ${table:-a table} in the file isn't in production any more, so nothing was added." ;;
    42501) msg="Production refused a step in ${part} (error code $code), so nothing was added." ;;
    55P03) msg="A table was busy for more than 10 seconds, so nothing was added. Try again in a few minutes." ;;
    57014) msg="It ran past its time limit, so nothing was added." ;;
    *) if [ -n "$table" ]; then msg="${table}'s rows couldn't be read in (error code $code), so nothing was added."; else msg="It stopped in ${part} (error code $code), so nothing was added: it adds everything or nothing."; fi ;;
  esac
fi
if [ -z "$code" ]; then
  [ "${run[0]}" = 0 ] && [ "${run[1]}" = 0 ] && [ "${run[2]}" = 0 ] || fail "The file couldn't be read a second time, so nothing was added."
  [ "${run[3]}" = 0 ] || fail "Production's database didn't answer, or refused the sign-in (psql ended with ${run[3]}), so nothing was added."
fi

# What it found, counts only.
problems=0 would=0 with=0
while IFS=$'\t' read -r kind a b c; do
  case "$kind" in
    count) if [ "${c:-0}" -gt 0 ]; then would=$((would + c)); with=$((with + 1)); fi ;;
    problem) problems=$((problems + 1)) ;;
  esac
done < "$WORK/out.tsv"
the_code=$(awk -F '\t' '$1 == "code" { print $2 }' "$WORK/out.tsv" | head -1)
ended=$(awk -F '\t' '$1 == "end-of-run" { print $2 }' "$WORK/out.tsv" | head -1)
if [ "$problems" -gt 0 ]; then
  note ""
  note "Can't be added as it is:"
  awk -F '\t' '$1 == "problem" { print "  " $2 " " $3 ($4 > 0 ? ": " $4 " rows" : "") }' "$WORK/out.tsv" | tee -a "$REPORT"
fi
list_counts() {
  awk -F '\t' -v verb="$1" '$1 == "count" && $4 > 0 { print "  " $2 ": " verb " " $4 " of the " $3 " rows in the file" }' "$WORK/out.tsv" | tee -a "$REPORT"
  awk -F '\t' '$1 == "count" && $3 > 0 && $4 == 0 { n++ } END { if (n) print "  " n " more " (n == 1 ? "table" : "tables") " with rows of this site in the file: every one is already here" }' "$WORK/out.tsv" | tee -a "$REPORT"
}
summary() { [ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat "$REPORT" >> "$GITHUB_STEP_SUMMARY"; return 0; }

if [ "$MODE" = dry ]; then
  if [ -n "$code" ]; then summary; fail "The dry run stopped. ${msg} Nothing was kept."; fi
  [ "$ended" = dry ] || fail "The dry run didn't finish, so it shows nothing. Nothing was kept."
  if [ "$problems" -gt 0 ]; then summary; fail "There is no code: something in the file can't be added as it is, named above. Nothing was kept, and nothing can be added until that is put right."; fi
  note ""
  if [ "$would" -eq 0 ]; then
    note "Dry run: nothing to add. Every row of this site in the file is already here. Nothing was kept."
  else
    note "Dry run: nothing was kept. It would add $would rows to $with tables:"
    list_counts "would add"
    note ""
    note "The code for exactly these: $the_code"
    note "To add them, with Eric's yes: run this again with the same drill run and phrase, and this code. If anything about this site changes before then, the code stops fitting and it asks for a new dry run."
  fi
else
  if [ -n "$code" ]; then summary; fail "$msg"; fi
  [ "$ended" = added ] || fail "The add didn't say it finished. Check the site's history before running anything again."
  note ""
  note "Added $would rows to $with tables, in one go:"
  list_counts "added"
  note "A line in the site's history says so. Nothing already here was changed."
fi
summary
