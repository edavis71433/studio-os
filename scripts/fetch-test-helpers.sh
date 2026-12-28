#!/usr/bin/env bash
# ── What the quick suites load from outside, fetched once before any of them runs (builder item 1209) ──
# A few suites read our own code with a small parser, loaded from an outside address. Each used to fetch it for itself. On
# Dec 27 2026 that address refused one of GitHub's machines (403) for over two minutes while it served the one beside it:
# five suites failed, and a good change waited. scripts/ci-pure-tests.sh now runs this first, from the repository's root:
#   · every address a suite loads code from stands in tests/outside-helpers.lock, with its checksum;
#   · each is put into Deno's cache, with six tries over two minutes, and held to that checksum, also when it was there
#     already. The workflows keep that folder from one run to the next, so most runs ask nobody;
#   · if one can't be had, this says which and why, and no suite runs.
# To add an address: deno cache --lock=tests/outside-helpers.lock <address>
set -uo pipefail
DENO="${DENO:-deno}"; LIST=tests/outside-helpers.lock
export NO_COLOR=1

wanted=$(grep -hoE "^((import|export|\}) *([^/'\"\`]* from *)?|([^/'\"\`]*[^/'\"\`.[:alnum:]_])?import *\( *)['\"]https?://[^'\"]+" tests/presence/*.mjs | sed -E "s/.*['\"]//" | sort -u)
[ -n "$wanted" ] || exit 0

stop() { echo "FAIL  $1 No suite ran."; [ "${GITHUB_ACTIONS:-}" = true ] && echo "::error::$1"; exit 1; }
lock=$(mktemp "${TMPDIR:-/tmp}/helpers.XXXXXX") || exit 1   # Deno may write to the list it is given, so it gets a copy
trap 'rm -f "${lock:?}"' EXIT

while IFS= read -r url; do
  grep -qF "\"$url\"" "$LIST" 2>/dev/null || stop "A suite loads code from $url, which isn't in $LIST. Use what the repository has, or add it there: the top of scripts/fetch-test-helpers.sh says how."
  got=no; tries=0; again=""
  for pause in 0 ${HELPER_PAUSES:-3 10 20 40 60}; do
    [ "$tries" -gt 0 ] && { echo "$url didn't come: $why. Asking again in $pause seconds."; sleep "$pause"; again="--reload=$url"; }
    tries=$((tries+1))
    cp "$LIST" "$lock"; hint=" That says nothing about the change itself. Run this check again: another machine is mostly let in."
    said=$("$DENO" cache --lock="$lock" $again "$url" 2>&1 </dev/null) && { got=yes; break; }
    case "$said" in
      *"ntegrity check failed"*) why="what came isn't the file whose checksum stands in $LIST"; hint=" Find out why before anybody changes the list." ;;
      *) why=$(printf '%s\n' "$said" | grep -iE 'error|failed' | tail -1 | sed -E 's/^ *error: *//') ;;
    esac
  done
  [ "$got" = yes ] || stop "The suites need $url, and it couldn't be had in $tries tries: $why.$hint"
done <<< "$wanted"
