#!/usr/bin/env bash
# ── The restore rehearsal: the daily copy, really loaded, once a week (builder item 952) ──
# The daily copy of the database (database-copy.yml) is opened and counted as it is made, but
# nobody had ever loaded one into a database. .github/workflows/restore-rehearsal.yml does it
# every week on GitHub's own machine, with nothing needed from anyone. Three steps, in order:
#   start  an empty scratch Supabase with Docker, as the walls check starts one, but with no
#          migrations: the copy brings the structure itself. The app's server from this commit is
#          started against it too, and then the whole stack is closed off from the internet;
#   load   the newest copy, opened and loaded into it by the drill's own script
#          (scripts/restore-drill.sh with DRILL_SCRATCH=1), and every check that script makes;
#   ask    the app's server, asked for one client's website.
# The workflow's last step removes the database and everything written here, passed or failed.
#
# This repository is public, so its logs are too, and after `load` this machine holds every
# client's records. So nothing any program prints here reaches the log: it all goes to files in
# the work folder, and only tell(), below, writes to the log. It says passed or failed, which
# step, in words written in this file, and two numbers: how many tables, and how old the copy was.
# Postgres's own error is turned into one of those fixed reasons (why_not), never repeated.
#
# It can't reach production. The workflow gives it no address and no key but the copies'
# passphrase, and it stops if it is given one anyway; `load` accepts this machine's own scratch
# database and nothing else; and before a copy is opened, no container here can open a connection
# past this machine, so a timer, a webhook or an address inside the copy has nobody to call.
# What this doesn't prove: docs/RUN-SHEET.md, "Backups". The drill by hand proves the rest.
#
# Needs a Linux machine with docker, sudo and iptables, node (npx), psql, openssl, jq, curl.
#   SUPABASE_CLI_VERSION  the version deploy.yml pins
#   RUNNER_TEMP           where the work folder goes; the copy waits there, in restore-rehearsal/copy
#   BACKUP_PASSPHRASE     for `load` only
set -euo pipefail
umask 077

STEP="${1:-}"
case "$STEP" in start|load|ask) ;; *) echo "restore-rehearsal.sh start, load or ask"; exit 2 ;; esac
REPO="$(cd "$(dirname "$0")/.." && pwd)"
CLI_VERSION="${SUPABASE_CLI_VERSION:?set SUPABASE_CLI_VERSION (deploy.yml pins it)}"
WORK="${RUNNER_TEMP:?}/restore-rehearsal"
PROJECT=restore-rehearsal
DB_URL="postgresql://postgres:postgres@127.0.0.1:24322/postgres"   # the scratch database's own, the same on every machine
supabase() { (cd "$WORK" && npx --yes "supabase@$CLI_VERSION" "$@"); }
. "$REPO/scripts/scratch-stack.sh"   # scratch_ports and scratch_start

# ── The one way to the log ───────────────────────────────────────────────────────
mkdir -p "$WORK"
exec 3>&1 > "$WORK/said-$STEP.txt" 2>&1
SAID=""; NOW="$STEP"
tell() { printf '%s\n' "$1" >&3; }
in_summary() { [ -z "${GITHUB_STEP_SUMMARY:-}" ] || printf '%s\n' "$1" >> "$GITHUB_STEP_SUMMARY"; }
# One number or one time out of what the drill's script noted, or nothing: never another kind of word.
fact() { { sed -nE "s/^$1=($2)\$/\1/p" "$WORK/facts.txt" 2> /dev/null || true; } | tail -1; }
hours() {   # how old the copy is, in whole hours; nothing when it doesn't say, or names a time that hasn't come yet
  local made at now
  made=$(fact made '20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z')
  at=$(jq -rn --arg t "$made" '$t | fromdateiso8601' 2> /dev/null) || at=""
  now=$(date +%s)
  [ -z "$at" ] || [ "$at" -gt "$now" ] || echo $(( (now - at) / 3600 ))
}
age() {   # …and in words
  local hours; hours=$(hours)
  [ -n "$hours" ] || { echo "of an unknown age"; return 0; }
  if [ "$hours" -lt 1 ]; then echo "less than an hour old"; elif [ "$hours" = 1 ]; then echo "1 hour old"
  elif [ "$hours" -lt 48 ]; then echo "$hours hours old"; else echo "$(( hours / 24 )) days old"; fi
}
value() { { sed -nE "s/^$1=\"?([^\"]*)\"?\$/\1/p" "$WORK/stack.env" 2> /dev/null || true; } | head -1; }   # one of the scratch stack's own settings
about() { local n; n=$(fact tables '[0-9]{1,5}'); [ -z "$n" ] || echo " The copy has $n tables and is $(age)."; }
fail() {   # the step, then the reason, both written in this file
  local line; line="Failed. Step: $1.${2:+ $2}$(about)"
  SAID=yes
  tell "::error title=Restore rehearsal::$line"
  in_summary "Restore rehearsal: $line"
  exit 1
}
ended() {
  local rc=$?
  [ "$rc" = 0 ] || [ -n "$SAID" ] || fail "$NOW" "It stopped in a way this script doesn't know."
}
trap ended EXIT

# ── Never production ─────────────────────────────────────────────────────────────
# Nothing here needs a project's address, a token or a key, so a run that has one is a mistake.
for name in SUPABASE_ACCESS_TOKEN SUPABASE_DB_URL SUPABASE_DB_PASSWORD PROD_DB_URL PROD_REF DRILL_DB_URL DRILL_REF GH_TOKEN GITHUB_TOKEN; do
  [ -z "${!name:-}" ] || fail "before anything" "This run was given an address or a key it must never have, so nothing was done."
done
[ "$STEP" = load ] || [ -z "${BACKUP_PASSPHRASE:-}" ] || fail "before anything" "The passphrase is for loading the copy only, so nothing was done."

# Postgres's five-character error code, as one of these reasons.
why_not() {
  case "$1" in
    42501) echo "The scratch database refused it a right it needs." ;;
    42703|42P01) echo "The copy has a column or a table this version of Supabase doesn't make: production may have moved on to a newer one than SUPABASE_CLI_VERSION starts." ;;
    3F000|42704|58P01|0A000) echo "The copy needs an extension, a role or a schema this version of Supabase doesn't have." ;;
    42710|42723|42P06|42P07) echo "Something the copy makes was already there." ;;
    22???|23???) echo "The scratch database refused a row." ;;
    08???|53???|57???) echo "The scratch database stopped, or ran out of room." ;;
    *) echo "The reason isn't one this script knows: the drill by hand says the line and the error code." ;;
  esac
}

case "$STEP" in
# ── start ────────────────────────────────────────────────────────────────────────
start)
  NOW="starting an empty scratch database"
  supabase init < /dev/null
  sed -i.bak "s/^project_id = .*/project_id = \"$PROJECT\"/" "$WORK/supabase/config.toml" && rm -f "$WORK/supabase/config.toml.bak"
  scratch_ports "$WORK/supabase/config.toml" || fail "$NOW" "Its ports couldn't be moved."
  # What the copy and one question don't need stays off, as in the walls check. Only names this version knows.
  known="$(supabase start --help 2>&1 || true)"
  skip=""
  for name in studio imgproxy mailpit inbucket realtime logflare vector supavisor postgres-meta edge-runtime; do
    if printf '%s' "$known" | grep -qE "[[,]$name[],]"; then skip="$skip${skip:+,}$name"; fi
  done
  if ! scratch_start "$WORK/start.log" ${skip:+-x "$skip"}; then
    if grep -q 'address already in use' "$WORK/start.log"; then fail "$NOW" "The machine had one of its ports taken. It should pass when it runs again."; fi
    if grep -qiE 'toomanyrequests|rate exceeded|failed to pull|pull access denied' "$WORK/start.log"; then fail "$NOW" "One of its images couldn't be downloaded. It should pass when it runs again."; fi
    fail "$NOW" "The walls check starts the same one: run \"Walls between studios\" by hand to see why."
  fi
  supabase status -o env > "$WORK/stack.env"
  [ "$(value DB_URL)" = "$DB_URL" ] || fail "$NOW" "It started, but not where it was asked to."

  # The server from this commit, on the still empty database. Its secrets are made up for this run, and it
  # is given no email key: after `load` it could write to real people, so it can't send at all.
  NOW="starting the app's server"
  API_URL=$(value API_URL)
  [ "$API_URL" = "http://127.0.0.1:24321" ] || fail "$NOW" "The scratch database didn't say where it answers."
  (umask 022; cp -R "$REPO/supabase/functions" "$WORK/supabase/functions")
  {
    echo "APPROVAL_SECRET=$(openssl rand -hex 32)"
    echo "STATE_SIGNING_SECRET=$(openssl rand -hex 32)"
    echo "SCHEDULER_SECRET=$(openssl rand -hex 32)"
    echo "SITE_URL=http://localhost:8788"
    echo "APP_URL=http://localhost:8788"
    echo "RESEND_API_URL=http://127.0.0.1:9/nowhere"
  } > "$WORK/functions.env"
  supabase functions serve --no-verify-jwt --env-file "$WORK/functions.env" > "$WORK/functions.log" 2>&1 < /dev/null 3>&- &
  ready=""
  until=$(( SECONDS + ${REHEARSAL_SERVER_SECONDS:-240} ))   # builder item 1024: by the clock, however long each try takes
  while [ "$SECONDS" -lt "$until" ]; do
    p=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$API_URL/functions/v1/presence/commerce/plans" || true)   # the one page of it that reads no table
    if [ "$p" = 200 ]; then ready=yes; break; fi
    sleep "${REHEARSAL_WAIT_SECONDS:-2}"
  done
  [ -n "$ready" ] || fail "$NOW" "It didn't answer within four minutes. The walls check starts the same one: run \"Walls between studios\" by hand to see why."

  # Everything is downloaded and running, so from here nothing in the stack needs the internet, and nothing
  # in it gets any. Tried from inside the database before and after, so this can't pass by not working.
  NOW="closing the scratch database off"
  gets_out() { docker exec "supabase_db_$PROJECT" curl -s -o /dev/null --max-time 10 http://github.com/ 3>&-; }
  net=$(docker network inspect "supabase_network_$PROJECT" --format '{{range .IPAM.Config}}{{.Subnet}} {{end}}' | tr ' ' '\n' | grep -m1 -E '^[0-9.]+/[0-9]+$') || net=""
  { [ -n "$net" ] && gets_out; } || fail "$NOW" "It couldn't be tried, so nothing was loaded."
  shut() { sudo -n iptables -I "$1" -s "$net" ! -d "$net" -j REJECT; }   # Docker's own place for such a rule, or the machine's if it has none
  shut DOCKER-USER || shut FORWARD || fail "$NOW" "The machine refused the rule that does it, so nothing was loaded."
  if gets_out; then fail "$NOW" "It could still reach the internet, so nothing was loaded."; fi
  tell "An empty scratch database and the app's server are up on this machine, closed off from the internet."
  ;;

# ── load ─────────────────────────────────────────────────────────────────────────
load)
  NOW="opening the copy"
  DB_ARCHIVE=$(ls "$WORK"/copy/database-*.sql.gz.enc 2> /dev/null | head -1) || true
  [ -f "$DB_ARCHIVE" ] || fail "$NOW" "The run it came from holds no encrypted copy."
  [ -n "${BACKUP_PASSPHRASE:-}" ] || fail "$NOW" "It has no passphrase."
  export -n BACKUP_PASSPHRASE   # builder item 1024: for the script that opens the copy, and nothing else this step starts
  rm -f "$WORK/facts.txt"
  NOW="loading the copy"
  rc=0
  DRILL_SCRATCH=1 SCRATCH_OUT="$WORK/facts.txt" DRILL_DB_URL="$DB_URL" DB_ARCHIVE="$DB_ARCHIVE" TMPDIR="$WORK" BACKUP_PASSPHRASE="$BACKUP_PASSPHRASE" \
    env -u GITHUB_STEP_SUMMARY -u GITHUB_OUTPUT -u GITHUB_ENV bash "$REPO/scripts/restore-drill.sh" 3>&- || rc=$?
  tables() { local n; n=$(fact "$1" '[0-9]{1,5}'); case "$n" in '') echo "some tables" ;; 1) echo "1 table" ;; *) echo "$n tables" ;; esac; }
  absent=""
  if [ -n "$(fact absent '[1-9][0-9]{0,4}')" ]; then absent=" Not there at all: $(tables absent). Production may have moved on to a newer Supabase than SUPABASE_CLI_VERSION starts."; fi
  case "$rc" in   # AT in scripts/restore-drill.sh
    0) ;;
    10) fail "the checks before loading" "The scratch database didn't answer, or wasn't empty." ;;
    11) fail "opening the copy" "The passphrase is wrong, or the copy isn't whole." ;;
    12) fail "loading the copy" "$(why_not "$(fact code '[0-9A-Z]{5}')") Nothing was kept: it loads in one go." ;;
    13) fail "counting every table" "The rows didn't come back as the copy says in $(tables wrong).$absent" ;;
    14) fail "looking for anything more or less than the copy" "Something is there that the copy doesn't name, or is missing from it, in $(tables wrong)." ;;
    15) fail "the rules that keep studios apart" "They are off, or not all there, on $(tables wrong)." ;;
    16) fail "the copy's timers" "They couldn't be seen to be off." ;;
    *) fail "$NOW" "It stopped in a way this script doesn't know." ;;
  esac
  tell "Loaded: every table came back with the rows the copy says and nothing more, and the rules that keep studios apart are on.$(about)"
  ;;

# ── ask ──────────────────────────────────────────────────────────────────────────
ask)
  NOW="asking the app's server for one client"
  API_URL=$(value API_URL); ANON_KEY=$(value ANON_KEY); JWT_SECRET=$(value JWT_SECRET)
  [ "$API_URL" = "http://127.0.0.1:24321" ] && [ -n "$ANON_KEY" ] && [ -n "$JWT_SECRET" ] || fail "$NOW" "The scratch database didn't say its address and keys."
  # A few clients a studio looks after now, and somebody on that studio's team who may open them. The
  # question is asked as that person, signed with the scratch database's own key: production's own
  # sign-in service never made it, and it opens nothing anywhere else.
  psql "$DB_URL" -X -q -At -F '|' -v ON_ERROR_STOP=1 -c "notify pgrst, 'reload schema'" -c "
    select m.agency_id, m.user_id, s.id
    from public.presence_agency_members m
    join public.presence_agencies a on a.id = m.agency_id and a.status = 'active'
    join auth.users u on u.id = m.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until < now())
    join public.presence_agency_clients c on c.agency_id = m.agency_id and c.status = 'active'
    join public.presence_sites s on s.id = c.site_id
    join public.presence_identity i on i.site_id = s.id
    join public.presence_entitlements e on e.client_id = s.client_id and e.product = 'presence'
    where m.status = 'active' and m.role in ('owner', 'admin', 'account_manager')
    order by e.status = 'active' desc, s.last_published_at desc nulls last, m.created_at limit 5" > "$WORK/clients.txt" 3>&- \
    || fail "$NOW" "The database couldn't say which clients there are."
  b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
  why="No client a studio looks after was found in the copy."
  answered=""
  until=$(( SECONDS + ${REHEARSAL_ASK_SECONDS:-120} ))   # and here too: no new question after two minutes
  for _ in 1 2 3 4; do
    while IFS='|' read -r studio person site; do
      [[ "$studio$person$site" =~ ^[0-9a-f-]{108}$ ]] || continue
      now=$(date +%s)
      token="$(printf '{"alg":"HS256","typ":"JWT"}' | b64).$(printf '{"aud":"authenticated","role":"authenticated","sub":"%s","aal":"aal2","iat":%d,"exp":%d}' "$person" "$now" "$(( now + 600 ))" | b64)"
      token="$token.$(printf '%s' "$token" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | b64)"
      code=$(curl -sS -o "$WORK/answer.json" -w '%{http_code}' --max-time 60 \
        -H "apikey: $ANON_KEY" -H "Authorization: Bearer $ANON_KEY" -H "x-dds-user-jwt: $token" -H "x-dds-studio: $studio" -H "x-dds-scope-site: $site" \
        "$API_URL/functions/v1/presence/site") || code=000
      if [ "$code" = 200 ] && jq -e --arg s "$site" '.data.site.id == $s and (.data.identity | type) == "object"' "$WORK/answer.json"; then answered=yes; break 2; fi
      case "$code" in
        200) why="Its answer wasn't that client's website." ;;
        401|403|404) why="It refused somebody on the client's own studio." ;;
        000) why="It stopped answering." ;;
        *) why="It couldn't read the database." ;;
      esac
      [ "$SECONDS" -lt "$until" ] || break 2
    done < "$WORK/clients.txt"
    sleep "${REHEARSAL_WAIT_SECONDS:-10}"   # the database's own server may still be reading the new tables' shapes
  done
  [ -n "$answered" ] || fail "$NOW" "$why"
  line="Passed. The daily copy of the database, $(age), was loaded into a scratch database: all $(fact tables '[0-9]{1,5}') tables came back whole, the rules that keep studios apart are on, and the app's server answered for one client."
  tell "$line"
  in_summary "Restore rehearsal: $line"
  # One is made every day, so two days without one is late, as Health counts it. A pass on an older copy says so where
  # the run's own page shows it first, beside the green mark.
  hours=$(hours)
  if [ -z "$hours" ] || [ "$hours" -ge 48 ]; then tell "::warning title=Restore rehearsal::The newest copy it could find was $(age). One is due every day: look at the daily copy too."; fi
  ;;
esac
