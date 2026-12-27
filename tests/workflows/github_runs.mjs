// ── A stand-in `gh` that holds made-up lists of runs ─────────────────────────
// For the tests that run a workflow's own steps. It answers the way GitHub does: the filters in the address first
// (branch, event, status, head_sha), newest first, as many as per_page says (30 when it doesn't), and then the
// caller's --jq, read by the real jq. These are the questions it knows, and anything else is a 404:
//   gh api repos/<r>/actions/workflows/<file>/runs?…      the runs of that file
//   gh run list --workflow <file> --branch … --event …    the same, in the words `gh run list` uses
//   gh api repos/<r>/compare/<commit>...main              how main stands to that commit (…refs/heads/main is the same)
//   gh api <an address that holds a key of `answers`>     that answer, as it is
// A question that holds a word from `silent` gets no answer at all: the call fails and prints nothing.
//
//   const github = await githubRuns(dir);                 // writes dir/gh; put dir first on PATH
//   await github.holds({ runs: { 'deploy.yml': [aRun('2026-12-22T10:00:00Z')] }, main: [newest, …] });
//   github.asked()                                        // every question since then, a line each

const ANSWER = String.raw`
. as $world | ($path | split("?")) as [$at, $ask]
| ([($ask // "") | split("&")[] | select(test("=")) | capture("^(?<key>[^=]+)=(?<value>.*)$")] | from_entries) as $q
| if ($at | test("/actions/workflows/[^/]+/runs$")) then
    $world.runs[$at | split("/")[-2]]
    | if . == null then null else
        [.[] | select(($q.branch // .head_branch) == .head_branch and ($q.event // .event) == .event and ($q.head_sha // .head_sha) == .head_sha
          and ($q.status == null or .status == $q.status or .conclusion == $q.status))]
        | sort_by(.created_at) | reverse
        | { total_count: length, workflow_runs: .[:([$q.per_page // "30" | tonumber, 100] | min)] }
        | if $fields == "" then . else
            [.workflow_runs[] | { databaseId: .id, createdAt: .created_at, updatedAt: .updated_at, status, conclusion: (.conclusion // ""), event, headBranch: .head_branch, headSha: .head_sha }
              | with_entries(select(.key as $k | $fields | split(",") | index($k)))]
          end
      end
  elif ($at | test("/compare/[^/]+\\.\\.\\.(refs/heads/)?main$")) then
    ($at | capture("/compare/(?<c>[^/]+)\\.\\.\\.") | .c) as $commit
    | if $world.main[0] == $commit then { status: "identical" }
      elif ($world.main | index($commit)) then { status: "ahead" }
      elif $world.elsewhere[$commit] then { status: $world.elsewhere[$commit] }
      else null end
  else first(($world.answers | to_entries[] | select(.key as $k | $at | contains($k)) | .value), null) end`;

const GH = String.raw`#!/bin/bash
here='@HERE@'; echo "$*" >> "$here/asked"
while read -r word; do case "$*" in *"$word"*) exit 1 ;; esac; done < <(jq -r '.silent[]' "$here/world.json")
fields=""
if [ "$1 $2" = "run list" ]; then
  shift 2; ask=""
  while [ $# -gt 1 ]; do
    case "$1" in
      --workflow) file=$2 ;; --branch) ask="$ask&branch=$2" ;; --event) ask="$ask&event=$2" ;; --status) ask="$ask&status=$2" ;;
      --limit) ask="$ask&per_page=$2" ;; --json) fields=$2 ;; --jq) filter=$2 ;;
    esac
    shift 2
  done
  path="repos/x/actions/workflows/$file/runs?$ask"
else
  path=$2; filter=$4
fi
answer=$(jq -c --arg path "$path" --arg fields "$fields" -f "$here/answer.jq" "$here/world.json") || exit 1
if [ "$answer" = null ]; then echo '{"message":"Not Found","status":"404"}'; echo 'gh: Not Found (HTTP 404)' >&2; exit 1; fi
printf '%s' "$answer" | jq -rc "$filter"
`;

/** Writes `gh` into `dir`. `holds` says what GitHub knows from now on: `runs` by workflow file, `main`'s commits
 *  (newest first), how main stands to a commit that isn't one of them (`elsewhere`), other `answers`, and what is
 *  `silent`. */
export async function githubRuns(dir) {
  await Deno.writeTextFile(`${dir}/answer.jq`, ANSWER);
  await Deno.writeTextFile(`${dir}/gh`, GH.replace('@HERE@', dir));
  await Deno.chmod(`${dir}/gh`, 0o755);
  return {
    async holds(world = {}) {
      await Deno.writeTextFile(`${dir}/world.json`, JSON.stringify({ runs: {}, main: [], elsewhere: {}, answers: {}, silent: [], ...world }));
      await Deno.writeTextFile(`${dir}/asked`, '');
    },
    asked: () => Deno.readTextFileSync(`${dir}/asked`).split('\n').filter(Boolean),
  };
}

/** One finished green run of main's, started by hand at `at`, with whatever `over` says instead. */
export const aRun = (at, over = {}) => ({
  id: Math.round(Date.parse(at) / 1000), event: 'workflow_dispatch', head_branch: 'main', head_sha: '0'.repeat(40),
  status: 'completed', conclusion: 'success', created_at: at, run_started_at: at, updated_at: at, ...over,
});
