#!/usr/bin/env bash
# ── The weekly restore rehearsal, checked before it is merged (builder item 952) ─────
# The first rehearsal of a real copy (Dec 27 2026) stopped at a column Supabase had given its own
# sign-in tables in production and the version started here didn't have yet. A check with stand-ins
# can't find the next thing of that kind, so this one makes a whole made-up copy and loads it, with
# the real tools, on any pull request that touches the copy, the rehearsal, the drill's script or
# the database's structure (.github/workflows/restore-rehearsal-check.yml).
#
# What it does, in order:
#   1. starts a scratch Supabase that stands for production: every database change in order, two
#      made-up people who signed in, two made-up files, and rows made up in every table that takes
#      one (tests/restore/rows.sql);
#   2. moves Supabase's own tables there on, to what production has today and further
#      (tests/restore/newer.sql);
#   3. copies it with the daily copy's own step, taken out of database-copy.yml as it stands, and
#      ends that database;
#   4. runs the weekly rehearsal's own three steps on it (scripts/restore-rehearsal.sh). First a
#      copy with a column of ours that its structure doesn't have: that one has to be refused, by
#      name, and leave nothing behind. Then the whole copy: everything of ours has to come back,
#      each thing of Supabase's own that couldn't has to be named, neither more nor less, and the
#      app's server has to answer for the made-up client.
#
# Nothing here reads a repository secret or reaches production: every row is made up, and so is the
# passphrase. Needs what the rehearsal needs: a Linux machine with docker, sudo and iptables, node
# (npx), psql, openssl, jq, curl, and SUPABASE_CLI_VERSION.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
CLI_VERSION="${SUPABASE_CLI_VERSION:?set SUPABASE_CLI_VERSION (deploy.yml pins it)}"
: "${RUNNER_TEMP:?}"
WORK="$(mktemp -d "$RUNNER_TEMP/made-up.XXXXXX")"
PROJECT=made-up-production
PASS="made-up-$(openssl rand -hex 24)"
supabase() { (cd "$WORK" && npx --yes "supabase@$CLI_VERSION" "$@"); }
. "$REPO/scripts/scratch-stack.sh"   # scratch_ports and scratch_start

say() { printf '\n── %s ──\n' "$*"; }
fail() {
  printf '::error title=Restore rehearsal check::%s\n' "$*"
  [ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "Restore rehearsal check: failed. $*" >> "$GITHUB_STEP_SUMMARY"
  exit 1
}
for name in BACKUP_PASSPHRASE SUPABASE_ACCESS_TOKEN SUPABASE_DB_URL SUPABASE_DB_PASSWORD PROD_DB_URL PROD_REF DRILL_DB_URL DRILL_REF; do
  [ -z "${!name:-}" ] || fail "This was given an address or a key it must never have ($name), so nothing was done."
done
cleanup() {
  pkill -f restore-rehearsal/functions.env > /dev/null 2>&1 || true
  supabase stop --no-backup > /dev/null 2>&1 || true
  docker ps -aq --filter name=restore-rehearsal 2> /dev/null | xargs -r docker rm -f -v > /dev/null 2>&1 || true
}
trap cleanup EXIT

# ── 1. A made-up production ──────────────────────────────────────────────────────
say "Starting a made-up production (Supabase CLI $CLI_VERSION)"
supabase init < /dev/null > /dev/null
sed -i.bak "s/^project_id = .*/project_id = \"$PROJECT\"/" "$WORK/supabase/config.toml" && rm -f "$WORK/supabase/config.toml.bak"
scratch_ports "$WORK/supabase/config.toml" || fail "Its ports couldn't be moved (above)."
mkdir -p "$WORK/supabase/migrations"
for f in "$REPO"/supabase/migrations/[0-9]*.sql; do
  case "$(basename "$f")" in 0003_*|0004_*|0005_*) continue ;; esac   # fenced: production never applied them
  cp "$f" "$WORK/supabase/migrations/"
done
known="$(supabase start --help 2>&1 || true)"
skip=""
for name in studio imgproxy mailpit inbucket realtime logflare vector supavisor postgres-meta edge-runtime; do
  if printf '%s' "$known" | grep -qE "[[,]$name[],]"; then skip="$skip${skip:+,}$name"; fi
done
if ! scratch_start "$WORK/start.log" ${skip:+-x "$skip"}; then tail -n 40 "$WORK/start.log"; fail "It didn't start (above)."; fi
supabase status -o env > "$WORK/stack.env" 2> /dev/null
value() { sed -nE "s/^$1=\"?([^\"]*)\"?\$/\1/p" "$WORK/stack.env" | head -1; }
API=$(value API_URL); KEY=$(value SERVICE_ROLE_KEY); URL=$(value DB_URL)
[ "$URL" = "postgresql://postgres:postgres@127.0.0.1:24322/postgres" ] && [ -n "$API" ] && [ -n "$KEY" ] || fail "It started, but didn't say its address and keys."
as() { docker exec -i "supabase_db_$PROJECT" psql -X -q -U "$1" -d postgres -v ON_ERROR_STOP=1 "${@:2}"; }

say "Two people, two files, and a row in every table that takes one"
ask() { curl -sS --fail-with-body --max-time 60 -H "apikey: $KEY" -H "Authorization: Bearer $KEY" "$@"; }   # the way the app's own server asks
json=(-H 'Content-Type: application/json')
person() { ask "${json[@]}" -X POST "$API/auth/v1/admin/users" -d "{\"email\":\"$1@restore.test\",\"password\":\"Made-up-$1-1\",\"email_confirm\":true}" | jq -r '.id // empty'; }
owner=$(person owner) && mate=$(person mate) && [ -n "$owner" ] && [ -n "$mate" ] || fail "The made-up people couldn't be made."
ask "${json[@]}" -X POST "$API/auth/v1/token?grant_type=password" -d '{"email":"owner@restore.test","password":"Made-up-owner-1"}' > /dev/null || fail "A made-up person couldn't sign in."
ask "${json[@]}" -X POST "$API/auth/v1/admin/generate_link" -d '{"type":"recovery","email":"mate@restore.test"}' > /dev/null || fail "A sign-in link couldn't be made."   # one more table of Supabase's own with a row in it
ask "${json[@]}" -X POST "$API/storage/v1/bucket" -d '{"id":"made-up","name":"made-up","public":false}' > /dev/null || fail "A place for the made-up files couldn't be made."   # one no database change makes, as production's are
for name in one two; do
  ask -H 'Content-Type: text/plain' -X POST "$API/storage/v1/object/made-up/$name.txt" --data-binary 'made up' > /dev/null || fail "A made-up file couldn't be put away."
done
as postgres -v owner="$owner" -v mate="$mate" < "$REPO/tests/restore/rows.sql" || fail "The made-up rows didn't go in (above). A new rule on one of these tables? tests/restore/rows.sql"

# ── 2. Supabase's own tables, moved on ───────────────────────────────────────────
say "Moving Supabase's own tables on"
theirs() {   # every table and column of Supabase's own, one a line
  as postgres -At -c "select n.nspname || '.' || c.relname || coalesce('.' || a.attname, '') from pg_class c join pg_namespace n on n.oid = c.relnamespace
    left join lateral (select null::name as attname union all select attname from pg_attribute where attrelid = c.oid and attnum > 0 and not attisdropped) a on true
    where n.nspname in ('auth', 'storage') and c.relkind = 'r'" | LC_ALL=C sort
}
theirs > "$WORK/before.txt"
as supabase_admin < "$REPO/tests/restore/newer.sql" || fail "Supabase's own tables couldn't be moved on (above)."
theirs > "$WORK/after.txt"
# What the version started for the rehearsal won't have: a new table by its name, or a new column of an old one.
LC_ALL=C comm -13 "$WORK/before.txt" "$WORK/after.txt" | awk -F . 'NF == 2 { new[$0] } { all[NR] = $0 } END { for (i = 1; i <= NR; i++) { split(all[i], p, "."); if (all[i] in new || !((p[1] "." p[2]) in new)) print all[i] } }' > "$WORK/newer.txt"
echo auth.made_up_things_id_seq >> "$WORK/newer.txt"   # …and the new table's own counter
sed 's/^/  /' "$WORK/newer.txt"
for name in auth.users.made_up_note auth.made_up_things storage.made_up_empty; do grep -qx "$name" "$WORK/newer.txt" || fail "$name isn't among what is new, so this would prove nothing."; done

# ── 3. The daily copy's own step ─────────────────────────────────────────────────
say "Copying it, with the daily copy's own step"
awk '/^      - name: / { on = ($0 == "      - name: Copy every table\047s rows, encrypted as they are read"); lines = 0; next }
  on && /^        run: \|$/ { lines = 1; next }
  on && lines { sub(/^          /, ""); print }' "$REPO/.github/workflows/database-copy.yml" > "$WORK/copy.sh"
grep -q 'db dump' "$WORK/copy.sh" || fail "The daily copy's own step wasn't found in database-copy.yml."
mkdir -p "$WORK/made"
(cd "$WORK/made" && DB_URL="$URL" BACKUP_PASSPHRASE="$PASS" SUPABASE_CLI_VERSION="$CLI_VERSION" GITHUB_OUTPUT="$WORK/copy.out" GITHUB_STEP_SUMMARY="$WORK/copy.md" bash -e "$WORK/copy.sh") || fail "The made-up production couldn't be copied (above)."
copy=$(ls "$WORK"/made/database-*.sql.gz.enc)
supabase stop --no-backup > /dev/null 2>&1 || fail "The made-up production couldn't be ended, and the rehearsal needs its place."

# ── 4. The weekly rehearsal, on that copy ────────────────────────────────────────
HERE="$RUNNER_TEMP/restore-rehearsal"
said() { sed -E 's/^::([a-z]+) [^:]*::/(\1) /; s/^/  /' "$WORK/$1.txt"; }   # what it said, but not as a mark on this run: one of these is meant to fail
step() {   # start, load or ask; its words go into a file of the third name
  local rc=0
  env -u GITHUB_STEP_SUMMARY -u GITHUB_OUTPUT ${3:+BACKUP_PASSPHRASE="$3"} bash "$REPO/scripts/restore-rehearsal.sh" "$1" > "$WORK/$2.txt" 2>&1 || rc=$?
  said "$2"; return "$rc"
}
inside() { echo "What it kept to itself (every row here is made up):"; tail -n 60 "$HERE"/said-*.txt || true; }
# Where a copy that was refused stops, and in Postgres's own words. The weekly run never says those, because they can quote a
# row; here every row is made up. Each statement of the copy is tried by itself in the scratch database, which goes right after:
# first the roles and the structure, then each table's rows. A table or a column moved on in newer.sql is refused here too,
# since nothing is left out of it.
why() {
  local part n=0
  rm -rf "$WORK/why"; mkdir -p "$WORK/why"
  crypt -d -in "$1" | gzip -dc | awk -v to="$WORK/why/" '
    BEGIN { file = to "0000-the-roles-and-the-structure.sql"; print "SET client_min_messages = warning;" > file }
    /^COPY .* FROM stdin;$/ && !inside { if (file != "") close(file); file = sprintf("%s%04d-rows.sql", to, ++n); print "SET session_replication_role = replica;" > file; inside = 1 }
    file != "" { print > file }
    inside && $0 == "\\." { inside = 0; close(file); file = sprintf("%s%04d-after.sql", to, ++n) }'
  echo "What the scratch database says to each part of that copy (every row in it is made up):"
  for part in "$WORK"/why/*.sql; do
    psql "$URL" -X -q -b -v VERBOSITY=verbose -f "$part" 2>&1 > /dev/null | sed -E "s|^psql:$WORK/why/||" | grep -vE '^(LOCATION|CONTEXT):' > "$WORK/said-why.txt" || true
    [ -s "$WORK/said-why.txt" ] || continue
    case "$part" in *-rows.sql) sed -n '2s/ (.*//p' "$part"; head -n 3 "$WORK/said-why.txt" ;; *) head -n 60 "$WORK/said-why.txt" ;; esac | cut -c1-300 | sed 's/^/  /'
    n=$((n + 1)); [ "$n" -lt 30 ] || break
  done
}
say "The weekly rehearsal: starting an empty scratch database"
mkdir -p "$HERE/copy"
step start start || { inside; fail "The rehearsal's own scratch database didn't start (above)."; }

say "A copy with a column of ours that its structure doesn't have"
crypt() { BACKUP_PASSPHRASE="$PASS" openssl enc "$@" -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE; }
crypt -d -in "$copy" | gzip -dc | awk '
  /^COPY "public"\."presence_sites" / { sub(/\) FROM stdin;$/, ", \"owner_email\") FROM stdin;"); print; rows = 1; found = 1; next }
  rows && $0 == "\\." { rows = 0 }
  rows { print $0 "\tmade up"; next }
  { print }
  END { exit !found }' | gzip -n | crypt -salt -out "$WORK/odd.enc" || fail "That copy couldn't be made."
cp "$WORK/odd.enc" "$HERE/copy/$(basename "$copy")"
if step load refused "$PASS"; then fail "A copy whose rows have a column its structure doesn't was loaded all the same."; fi
grep -qF 'It stopped in the rows of public.presence_sites.' "$WORK/refused.txt" && grep -qF 'public.presence_sites.owner_email' "$WORK/refused.txt" || { inside; why "$WORK/odd.enc"; fail "It was refused, but not by name (above)."; }

say "The whole copy"
cp "$copy" "$HERE/copy/"
step load load "$PASS" || { inside; why "$copy"; fail "The made-up copy didn't come back whole (above). Would the real one?"; }
grep -qF 'Loaded: everything of ours came back with the rows the copy says and nothing more' "$WORK/load.txt" || fail "It didn't say that everything of ours came back."
step ask ask || { inside; fail "The app's server didn't answer for the made-up client (above)."; }

# Named, neither more nor less: what the version started here doesn't have.
line=$(grep -F '::warning title=Restore rehearsal::Passed, but Supabase has moved on' "$WORK/ask.txt") || fail "It passed without saying that Supabase has moved on."
printf '%s\n' "$line" | grep -oE '\b(auth|storage)\.[a-z0-9_]+(\.[a-z0-9_]+)?' | LC_ALL=C sort -u > "$WORK/named.txt"
LC_ALL=C sort -u "$WORK/newer.txt" > "$WORK/expected.txt"
if ! diff "$WORK/expected.txt" "$WORK/named.txt"; then fail "What it says was left out isn't what is new (above: < new and not said, > said and not new)."; fi
part() { printf '%s\n' "$line" | grep -oE "$1: [^:]*\." | head -1; }
part 'holds something in it' | grep -qF 'auth.users.made_up_note' && part 'holds nothing in it' | grep -qF 'storage.made_up_empty' || fail "It doesn't tell what held something from what held nothing."

# The rights of Supabase's own roles, passed over: as many as the copy has, said once with the pass.
rights=$(crypt -d -in "$copy" | gzip -dc | awk '/^RESET ALL;$/ { past = 1 } !past && /^GRANT .* ON PARAMETER / { n++ } END { print n + 0 }')
said=$(sed -nE 's/^Passed\. .* Left out: ([0-9]+) rights? Supabase gives its own roles itself\.$/\1/p' "$WORK/ask.txt")
[ "$rights" = "${said:-0}" ] || fail "The copy has $rights rights of Supabase's own roles, and it says it passed over ${said:-0}."

result="Restore rehearsal check: a made-up copy, made as the daily one is from a newer Supabase than version $CLI_VERSION starts, came back whole in the weekly rehearsal, and the $(wc -l < "$WORK/expected.txt" | tr -d ' ') things of Supabase's own it left out were named. A copy missing something of ours was refused by name."
echo; echo "$result"
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "$result" >> "$GITHUB_STEP_SUMMARY"
