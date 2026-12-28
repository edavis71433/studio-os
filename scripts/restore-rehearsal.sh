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
# Postgres's own error is turned into one of those fixed reasons (why_not), never repeated. The one
# thing more is the name of a table or a column, from the drill's own comparison and never from an
# error, and only a name that is public already (names, below).
#
# Supabase moves its own tables on when it likes, in production before SUPABASE_CLI_VERSION starts
# the same here. A table or a column of Supabase's own that isn't here yet is left out of the load,
# and the run passes with a warning that names it. One of ours that is missing always fails.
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
# The tables and columns the drill noted under one word, by name. Supabase's own (auth, storage) are in Supabase's
# public code. One of ours is said only when this public repository's own database changes hold it. Any other is counted.
names() {
  local name part all n=0 said=""
  all=$(grep -c "^$1=" "$WORK/facts.txt" 2> /dev/null) || return 0
  while IFS= read -r name; do
    case "$name" in
      auth.*|storage.*) ;;
      *) for part in ${name//./ }; do [ "$part" = public ] || grep -rqwF -- "$part" "$REPO/supabase/migrations" || continue 2; done ;;
    esac
    n=$((n + 1)); said="$said${said:+, }$name"
    [ "$n" -lt 20 ] || break
  done < <(sed -nE "s/^$1=([a-z_][a-z0-9_]{0,62}(\.[a-z_][a-z0-9_]{0,62}){0,2})\$/\1/p" "$WORK/facts.txt")
  if [ -n "$said" ] && [ "$n" -lt "$all" ]; then said="$said and $(( all - n )) more"; fi
  echo "$said"
}
left_out() {   # what of Supabase's own didn't go in, and whether the copy held something in it; nothing when all of it did
  local name line=""
  name=$(names held);    [ -z "$name" ] || line="$line Not in the version started here, and the copy holds something in it: $name."
  name=$(names empty);   [ -z "$name" ] || line="$line Not in the version started here, and the copy holds nothing in it: $name."
  name=$(names shut);    [ -z "$name" ] || line="$line Supabase lets nobody write to it, and the copy holds something in it: $name."
  name=$(names counter); [ -z "$name" ] || line="$line A counter that isn't here, or that Supabase lets nobody set: $name."
  name=$(names worked);  [ -z "$name" ] || line="$line Worked out by the version started here, not taken from the copy: $name."
  echo "$line"
}
rights() {   # how many rights of Supabase's own roles were passed over; nothing when there were none
  local n; n=$(fact rights '[1-9][0-9]{0,3}')
  case "$n" in '') ;; 1) echo " Left out: 1 right Supabase gives its own roles itself." ;; *) echo " Left out: $n rights Supabase gives its own roles itself." ;; esac
}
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
    42703|42P01) echo "The copy needs a column or a table that isn't there." ;;   # (one of Supabase's own that isn't here was left out before)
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
  if [ -n "$(fact absent '[1-9][0-9]{0,4}')" ]; then absent=" Not there at all: $(tables absent)."; fi
  differs=$(names differs); differs="${differs:+: $differs}"
  # Where it stopped, by name.
  spot=$(names rows); spot="${spot:+ It stopped in the rows of $spot.}"
  if [ -n "$(names lacks)" ]; then spot="$spot They come with a column the copy's structure doesn't have, so the structure changed while the copy was made: $(names lacks). Try the next copy."; fi
  if [ -z "$spot" ] && [ -n "$(names near)" ]; then spot=" It stopped in the structure, at or after $(names near)."; fi
  if [ -z "$spot" ] && [ -n "$(fact stopped 'roles')" ]; then spot=" It stopped among the roles, before the first table."; fi
  case "$rc" in   # AT in scripts/restore-drill.sh
    0) ;;
    10) fail "the checks before loading" "The scratch database didn't answer, or wasn't empty." ;;
    11) fail "opening the copy" "The passphrase is wrong, or the copy isn't whole." ;;
    12) [ -z "$(fact stopped 'compare')" ] || fail "comparing Supabase's own tables with the copy's" "They couldn't be read, so nothing was loaded."
        [ -z "$(names needs)" ] || fail "comparing Supabase's own tables with the copy's" "Not there, or not to be written, and nothing works without them: $(names needs). Nothing was loaded."
        [ -z "$(names wants)" ] || fail "comparing Supabase's own tables with the copy's" "The version started here wants a value the copy doesn't have, in $(names wants), so nothing was loaded."
        fail "loading the copy" "$(why_not "$(fact code '[0-9A-Z]{5}')")$spot Nothing was kept: it loads in one go." ;;
    13) fail "counting every table" "The rows didn't come back as the copy says in $(tables wrong)$differs.$absent" ;;
    14) fail "looking for anything more or less than the copy" "Something is there that the copy doesn't name, or is missing from it, in $(tables wrong)$differs." ;;
    15) fail "the rules that keep studios apart" "They are off, or not all there, on $(tables wrong)." ;;
    16) fail "the copy's timers" "They couldn't be seen to be off." ;;
    *) fail "$NOW" "It stopped in a way this script doesn't know." ;;
  esac
  apart=$(left_out); came="every table"
  if [ -n "$apart" ]; then came="everything of ours"; apart=" Of Supabase's own, left out:$apart"; fi
  tell "Loaded: $came came back with the rows the copy says and nothing more, and the rules that keep studios apart are on.$(about)$apart$(rights)"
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
  apart=$(left_out)
  if [ -z "$apart" ]; then came="all $(fact tables '[0-9]{1,5}') tables came back whole"; else came="everything of ours came back whole"; fi
  line="Passed. The daily copy of the database, $(age), was loaded into a scratch database: $came, the rules that keep studios apart are on, and the app's server answered for one client.$(rights)"
  tell "$line"
  in_summary "Restore rehearsal: $line"
  if [ -n "$apart" ]; then
    line="Passed, but something of Supabase's own was left out."
    if [ -n "$(names held)$(names empty)" ]; then line="Passed, but Supabase has moved on in production: raise SUPABASE_CLI_VERSION (docs/RUN-SHEET.md, \"Backups\")."; fi
    tell "::warning title=Restore rehearsal::$line$apart"
    in_summary "$line$apart"
  fi
  # One is made every day, so two days without one is late, as Health counts it. A pass on an older copy says so where
  # the run's own page shows it first, beside the green mark.
  hours=$(hours)
  if [ -z "$hours" ] || [ "$hours" -ge 48 ]; then tell "::warning title=Restore rehearsal::The newest copy it could find was $(age). One is due every day: look at the daily copy too."; fi
  ;;
esac
