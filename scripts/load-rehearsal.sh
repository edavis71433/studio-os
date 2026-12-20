#!/usr/bin/env bash
# ── A load rehearsal on a scratch database (builder item 793) ──────────────────────────────
# Run by hand from .github/workflows/load-rehearsal.yml. It never reaches production and reads no
# repository secret: everything here is made on the machine it runs on and gone when it is.
#
# What it does, in order:
#   1. starts a scratch Supabase with Docker (the CLI version deploy.yml pins), with the migrations
#      as production has them (0003 to 0005 are fenced and never applied there, so left out here);
#   2. serves presence from this checkout with made-up secrets, its email going to a stand-in on
#      this machine, as scripts/isolation-scratch.sh does for the walls between studios;
#   3. fills it with one studio running LOAD_SITES client websites (50) and LOAD_CUSTOMERS
#      customers (500) with deals, invoices, to-dos, enquiries and client messages
#      (scripts/load-rehearsal.mjs seed);
#   4. times what Home, Needs you, Pipeline, Invoices and a client's page ask the server for, and
#      the 15-minute chores twice (scripts/load-rehearsal.mjs time);
#   5. adds the database's size and its slowest statements, and writes the report to the run's
#      summary and to LOAD_REPORT_DIR, which the workflow keeps for 30 days.
#
# Needs: docker, node (npx), deno, curl, openssl. Local use, with Docker running:
#   SUPABASE_CLI_VERSION=2.122.0 bash scripts/load-rehearsal.sh
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
CLI_VERSION="${SUPABASE_CLI_VERSION:?set SUPABASE_CLI_VERSION (deploy.yml pins it)}"
DENO="${DENO:-deno}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/load-rehearsal.XXXXXX")"
LOG="$WORK/functions.log"
OUT_DIR="${LOAD_REPORT_DIR:-$REPO/load-rehearsal-report}"
PROJECT=load-rehearsal
supabase() { (cd "$WORK" && npx --yes "supabase@$CLI_VERSION" "$@"); }
. "$REPO/scripts/scratch-stack.sh"   # scratch_ports and scratch_start

say() { printf '\n── %s ──\n' "$*"; }
fail() {
  printf '::error title=Load rehearsal::%s\n' "$*"
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "Load rehearsal: stopped on $(date -u '+%Y-%m-%d at %H:%M UTC'). $*" >> "$GITHUB_STEP_SUMMARY"
  exit 1
}

# The two numbers arrive as data from the form; the seed checks them again.
case "${LOAD_SITES:-50}" in ''|*[!0-9]*) fail "LOAD_SITES must be a whole number, not \"${LOAD_SITES}\"." ;; esac
case "${LOAD_CUSTOMERS:-500}" in ''|*[!0-9]*) fail "LOAD_CUSTOMERS must be a whole number, not \"${LOAD_CUSTOMERS}\"." ;; esac

# ── 1. A scratch database with production's migrations ──────────────────────────
say "Setting up a scratch project in $WORK"
supabase init < /dev/null > /dev/null
# Whatever happens next, the stack, the server and the stand-in stop with the script.
SERVE_PID=""; MAIL_PID=""
cleanup() { [ -n "$SERVE_PID" ] && kill "$SERVE_PID" 2>/dev/null; [ -n "$MAIL_PID" ] && kill "$MAIL_PID" 2>/dev/null; supabase stop --no-backup > /dev/null 2>&1 || true; }
trap cleanup EXIT
# How the local server gives requests their workers decides how its CPU limits count: "oneshot", the
# default, starts each request on a fresh worker, so a limit it reports is that one request's.
POLICY=$(awk '/^\[edge_runtime\]/{f=1;next} /^\[/{f=0} f && /^[[:space:]]*policy[[:space:]]*=/' "$WORK/supabase/config.toml" | sed -E 's/.*=[[:space:]]*"?([a-z_]+)"?.*/\1/' | head -1)
echo "local server request policy: ${POLICY:-not set, so the default of the CLI}"
sed -i.bak "s/^project_id = .*/project_id = \"$PROJECT\"/" "$WORK/supabase/config.toml" && rm -f "$WORK/supabase/config.toml.bak"
scratch_ports "$WORK/supabase/config.toml" || fail "Couldn't move the scratch database off the ports the machine's own connections use (above)."
mkdir -p "$WORK/supabase/migrations"
for f in "$REPO"/supabase/migrations/[0-9]*.sql; do
  case "$(basename "$f")" in 0003_*|0004_*|0005_*) continue ;; esac   # fenced: production never applied them
  cp "$f" "$WORK/supabase/migrations/"
done
cp -R "$REPO/supabase/functions" "$WORK/supabase/functions"

say "Starting the scratch database (Supabase CLI $CLI_VERSION)"
known="$(supabase start --help 2>&1 || true)"
skip=""
for name in studio imgproxy mailpit inbucket realtime logflare vector supavisor postgres-meta edge-runtime; do
  if printf '%s' "$known" | grep -qE "[[,]$name[],]"; then skip="$skip${skip:+,}$name"; fi
done
if ! scratch_start "$WORK/start.log" ${skip:+-x "$skip"}; then
  tail -60 "$WORK/start.log"
  fail "The scratch database didn't start: a migration or a service failed (log above)."
fi
eval "$(supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
[ -n "${API_URL:-}" ] && [ -n "${ANON_KEY:-}" ] && [ -n "${SERVICE_ROLE_KEY:-}" ] || fail "The scratch database started but didn't say its address and keys."
DB="supabase_db_$PROJECT"
psql_() { docker exec -i "$DB" psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }

# ── 2. The server, from this checkout ────────────────────────────────────────────
MAIL_PORT=24398   # below the ports outgoing connections are given, like the stack's
"$DENO" run --allow-net - > "$WORK/mail.log" 2>&1 <<EOF &
let n = 0;
Deno.serve({ hostname: '0.0.0.0', port: $MAIL_PORT, onListen() { console.log('mail stand-in listening'); } }, async (req) => {
  if (req.method !== 'POST' || new URL(req.url).pathname !== '/emails') return new Response('not found', { status: 404 });
  await req.text(); n++;
  return Response.json({ id: 'load-' + n });
});
EOF
MAIL_PID=$!
GATEWAY="$(docker network inspect "supabase_network_$PROJECT" --format '{{range .IPAM.Config}}{{.Gateway}}{{end}}' 2>/dev/null | head -1)"
[ -n "$GATEWAY" ] || fail "Couldn't find the scratch network's gateway for the email stand-in."
SCHEDULER_SECRET="$(openssl rand -hex 32)"
{
  echo "APPROVAL_SECRET=$(openssl rand -hex 32)"
  echo "STATE_SIGNING_SECRET=$(openssl rand -hex 32)"
  echo "SCHEDULER_SECRET=$SCHEDULER_SECRET"
  echo "SITE_URL=http://localhost:8788"
  echo "APP_URL=http://localhost:8788"
  echo "RESEND_KEY=scratch-not-a-key"
  echo "RESEND_API_URL=http://$GATEWAY:$MAIL_PORT/emails"
} > "$WORK/functions.env"

say "Serving presence"
supabase functions serve --no-verify-jwt --env-file "$WORK/functions.env" > "$LOG" 2>&1 &
SERVE_PID=$!
ready=""
for _ in $(seq 1 120); do
  p=$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/functions/v1/presence/commerce/plans" || true)
  if [ "$p" = 200 ]; then ready=yes; break; fi
  sleep 2
done
[ -n "$ready" ] || { tail -80 "$LOG"; fail "The server didn't answer within four minutes (log above)."; }

# ── 3 and 4. Fill it, then time it ───────────────────────────────────────────────
mkdir -p "$OUT_DIR"
export SCRATCH_API="$API_URL" SCRATCH_ANON_KEY="$ANON_KEY" SCRATCH_SERVICE_KEY="$SERVICE_ROLE_KEY" SCRATCH_SCHEDULER_SECRET="$SCHEDULER_SECRET"
export LOAD_STATE="$WORK/state.json" LOAD_OUT="$OUT_DIR/load-rehearsal"
say "Filling the scratch database"
"$DENO" run --allow-net --allow-env --allow-read --allow-write "$REPO/scripts/load-rehearsal.mjs" seed \
  || { tail -40 "$LOG"; fail "The scratch database couldn't be filled (above)."; }

# Count only the reads below, not the filling.
stats=""
if psql_ -c "create extension if not exists pg_stat_statements with schema extensions" > /dev/null 2>&1 \
  && psql_ -c "select extensions.pg_stat_statements_reset()" > /dev/null 2>&1; then stats=yes; fi

say "Timing the pages and the chores"
"$DENO" run --allow-net --allow-env --allow-read --allow-write "$REPO/scripts/load-rehearsal.mjs" time \
  || { tail -60 "$LOG"; fail "The timing stopped (above)."; }

# ── 5. The database's side ───────────────────────────────────────────────────────
size=$(psql_ -At -c "select pg_size_pretty(pg_database_size(current_database()))" 2>/dev/null || echo unknown)
errors=$(grep -ciE 'error|threw|uncaught' "$LOG" || true)
# What the server itself said when something went wrong: a limit it hit, a worker it ended, an error.
# Made-up data only, so the lines are safe to show; the last 25, each cut to 300 characters.
said=$(grep -iE 'error|threw|uncaught|limit|cpu|memory|cancel|terminat|boot|shutdown|isolate|wall ?clock|early drop' "$LOG" | tail -25 | cut -c1-300 || true)
{
  echo
  echo "The scratch database held $size when the timing ended. The server's log has $errors lines that mention an error. The local server's request policy was ${POLICY:-the default of the CLI}."
  if [ -n "$said" ]; then
    echo
    echo "What the server logged about errors and limits:"
    echo
    printf '%s\n' "$said" | sed -E 's/^/    /'
  fi
  if [ -n "$stats" ]; then
    echo
    echo "| The database's slowest statements while timing | Calls | Total | Each, usually |"
    echo "|---|---|---|---|"
    psql_ -At -F '|' -c "select regexp_replace(left(query, 110), '[|\n\r]+', ' ', 'g'), calls, round(total_exec_time)::text || ' ms', round(mean_exec_time::numeric, 1)::text || ' ms' from extensions.pg_stat_statements where query not ilike '%pg_stat_statements%' order by total_exec_time desc limit 10" 2>/dev/null \
      | sed -E 's/^/| /; s/$/ |/; s/\|([^ ])/| \1/g'
  fi
} >> "$OUT_DIR/load-rehearsal.md"
cp "$LOG" "$OUT_DIR/server.log" 2>/dev/null || true

say "The report"
cat "$OUT_DIR/load-rehearsal.md"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat "$OUT_DIR/load-rehearsal.md" >> "$GITHUB_STEP_SUMMARY"
exit 0
