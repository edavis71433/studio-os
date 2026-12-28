#!/usr/bin/env bash
# ── Pure regression sweep (Presence CMS Phase 1, M1) ─────────────────────────
# Runs every tests/presence/*_test.mjs that does NOT require live Supabase
# credentials, and fails if any pure suite fails. Integration-tier suites
# self-report "need SB, SR_KEY, ANON" (or similar) and are skipped here. The ones
# that prove one studio can't read another's data run before every release on a
# scratch database instead (scripts/isolation-scratch.sh, from
# .github/workflows/isolation.yml); tests/isolation/README.md says which, and why
# the rest still wait. The golden render suite is included, so a
# renderer change that alters byte output fails until the golden baseline is
# intentionally regenerated (`deno run --allow-read --allow-write \
# tests/presence/render_test.mjs --update-golden`) and committed.
#
# Local use mirrors CI:  DENO=/path/to/deno bash scripts/ci-pure-tests.sh
# (four suites at a time; PURE_JOBS=1 runs them one after another)
set -uo pipefail
export TMPDIR="${TMPDIR:-/tmp}"
DENO="${DENO:-deno}"
# Builder item 433: TIME_TRAVEL_DAYS=N runs every suite with the clock moved N days ahead
# (tests/presence/time_travel.mjs), as .github/workflows/time-travel.yml does.
pre=""; [ -n "${TIME_TRAVEL_DAYS:-}" ] && pre="--preload=tests/presence/time_travel.mjs"

# Builder item 736: PURE_LIST=<file> runs only the suites the file names (one a line, # for
# notes), as ci.yml's evening run does with PINNED_AT=evening and scripts/evening-suites.txt.
suites=()
if [ -n "${PURE_LIST:-}" ]; then
  while IFS= read -r name; do
    name="${name%%#*}"; name="$(printf '%s' "$name" | tr -d '[:space:]')"
    [ -n "$name" ] && suites+=("tests/presence/$name")
  done < "$PURE_LIST"
else
  suites=(tests/presence/*_test.mjs)
fi

# Builder item 1209 (Dec 27): what the suites load from outside is fetched here once, with a few tries, and not by each suite.
DENO="$DENO" bash "${BASH_SOURCE[0]%/*}/fetch-test-helpers.sh" || exit 1

# Builder item 767 (Dec 21): four suites run at a time (PURE_JOBS=1 for one after another). Every
# push ran 800 suites in a line three times over. Each suite's output is kept whole and shown in the
# list's order, as before, while the next ones run. The golden render draws every page of the site
# library, so it runs first, alone, with the whole machine.
JOBS="${PURE_JOBS:-4}"; case "$JOBS" in ''|*[!0-9]*|0) JOBS=1 ;; esac
work=$(mktemp -d "${TMPDIR%/}/pure-sweep.XXXXXX") || exit 1
# Builder item 885 (Dec 21): the nightly strict run (e2e.yml) also holds the suites whose stand-in database is their own.
via=""; [ "${FAKE_PGRST_NOT_NULL:-}" = all ] && [ -f tests/presence/strict_run.mjs ] && via=tests/presence/strict_run.mjs
export DENO pre via work
# The suites' stand-in database (tests/presence/fake_pgrst.mjs) holds them to the migrations. They are read once here for
# all of them; a suite run on its own reads them itself.
if [ -f tests/presence/schema_from_migrations.mjs ] && "$DENO" run --allow-read tests/presence/schema_from_migrations.mjs > "$work/schema.json"; then
  export FAKE_PGRST_SCHEMA="$work/schema.json"
fi
one='"$DENO" run $pre --allow-read --allow-env --allow-net $via "$1" > "$work/$0.out" 2>&1; echo $? > "$work/$0.part"; mv "$work/$0.part" "$work/$0.rc"'
names=(); alone=""
for i in "${!suites[@]}"; do
  [ -f "${suites[$i]}" ] || continue
  if [ "${suites[$i]##*/}" = render_test.mjs ]; then alone="$i"; else names+=("$i" "${suites[$i]}"); fi
done
[ -n "$alone" ] && bash -c "$one" "$alone" "${suites[$alone]}"
if [ "${#names[@]}" -gt 0 ]; then printf '%s\n' "${names[@]}" | xargs -P "$JOBS" -n 2 bash -c "$one" & fi
runner=$!
trap 'kill "$runner" 2>/dev/null; rm -rf "${work:?}"' EXIT

pass=0; fail=0; skip=0; failed=""
for i in "${!suites[@]}"; do
  f="${suites[$i]}"
  if [ ! -f "$f" ]; then
    fail=$((fail+1)); failed="$failed\n  $f"; echo "FAIL  $f (named in ${PURE_LIST:-the list}, but there is no such suite)"; continue
  fi
  # wait for this one; if the runner itself has gone without it, that is a failure, never a pass
  while [ ! -f "$work/$i.rc" ] && kill -0 "$runner" 2>/dev/null; do sleep 0.05; done
  rc=$(cat "$work/$i.rc" 2>/dev/null || echo "never finished"); out=$(cat "$work/$i.out" 2>/dev/null)
  [ "$rc" = "never finished" ] && { echo "$f never finished."; rc=1; }
  # Builder item 753 (Dec 13): the exit code alone can't decide. 19 suites printed
  # "FAIL" and then ended normally, so a broken check passed here. A suite now passes
  # only if it exits 0 AND prints no line starting "FAIL". A suite whose first line
  # says it needs a real database and was "(skipped)" ran nothing, so it counts as a
  # skip, not a pass: the twelve that prove the walls between studios run for real
  # on a scratch database (scripts/isolation-scratch.sh), where a skip fails. A suite
  # may still print an "integration tiers skipped" note after its pure checks pass:
  # that is not a skip of the whole suite.
  fails=$(printf '%s\n' "$out" | grep -cE '^FAIL' || true)
  if [ "$rc" -eq 0 ] && [ "$fails" -eq 0 ]; then
    first="${out%%$'\n'*}"   # the first line, without a pipe that could break under pipefail
    if [[ "$first" =~ ^need\ .*\(skipped\)$ ]]; then
      skip=$((skip+1)); echo "SKIP  $f (ran nothing: it needs a real database)"
    else
      pass=$((pass+1)); echo "PASS  $f"
    fi
  else
    fail=$((fail+1)); failed="$failed\n  $f"; echo "FAIL  $f"
    # Every failed assertion, wherever it sits in the output, then the end of the
    # output for a crash or a summary. The tail alone hid which one of 70 failed
    # in gbp_test.mjs on Nov 6 2026.
    printf '%s\n' "$out" | grep -E '^FAIL'
    printf '%s\n' "$out" | tail -6
  fi
done

echo ""
echo "════ CI pure sweep: $pass passed, $fail failed, $skip skipped ════"
[ -n "$pre" ] && echo "Every suite ran with the clock ${TIME_TRAVEL_DAYS} days ahead. One that fails only here holds dates that meet code reading the real clock: pin its clock (pinClock in tests/presence/clock.mjs)."
[ "${PINNED_AT:-}" = evening ] && echo "Every suite ran at 7:30 pm Pacific, when London is already on the next day (builder item 736). One that fails only here read London's day where it meant the studio's: use todayIn from supabase/functions/presence/lib/special_dates.ts."

if [ "$fail" -ne 0 ]; then printf "Failed suites:%b\n" "$failed"; exit 1; fi
