// ── ci.yml: can `test` be a required check, and does it run for every change? ───
//   deno run --allow-read tests/workflows/ci_scope_test.mjs
// `test` has no decision step, because it has no skip list: it runs whatever
// changed. So there is no logic to run here, only a shape to hold. A `paths:` line
// back in ci.yml would bring back two problems at once: a required check that waits
// on "Expected" forever, and a page change that runs none of the suites pinning it.
// e2e_scope_test.mjs is the same idea for `browser`, which does have a decision step.

const ROOT = new URL('../../', import.meta.url);
const WORKFLOWS = new URL('.github/workflows/', ROOT);
const WORKFLOW = Deno.readTextFileSync(new URL('ci.yml', WORKFLOWS));

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };

const STEPS = WORKFLOW.slice(WORKFLOW.indexOf('    steps:')).split(/^ {6}- /m).slice(1);
const runs = (command) => STEPS.some((s) => new RegExp(`^(?: {8})?run: ${command}`, 'm').test(s));

// ── The shape a required check depends on ────────────────────────────────────
ok('no path filter, so every pull request gets a `test` result', !/^\s*paths(-ignore)?:/m.test(WORKFLOW));
ok('no branch or event filter on pull requests', /^ {2}pull_request:\n {2}workflow_dispatch:/m.test(WORKFLOW));
ok('the job is called test, the name the required check will use', /^jobs:\n {2}test:\n/m.test(WORKFLOW) && !/^ {4}name:/m.test(WORKFLOW));
ok('the job has no if: of its own, which could skip it before it reports', !/^ {4}if:/m.test(WORKFLOW));
// If a job this one needs failed, this one would be skipped, and GitHub counts a skipped job as a pass.
ok('the job waits on no other job', !/^ {4}needs:/m.test(WORKFLOW));
ok('no step can be skipped', STEPS.length > 0 && STEPS.every((s) => !/^(?: {8})?if:/m.test(s)));
ok('nothing can pass on its own failure', !WORKFLOW.includes('continue-on-error'));
// builder item 640: pushes to main take turns in one group, never cancelled; a newer merge replaces the waiting run
ok('pushes to main take turns in one group, and nothing running is cancelled', /^concurrency:\n {2}group: ci-\$\{\{ github\.event_name == 'push' && 'main' \|\| github\.run_id \}\}\n {2}cancel-in-progress: false$/m.test(WORKFLOW) && WORKFLOW.indexOf('\nconcurrency:') < WORKFLOW.indexOf('\njobs:'));
const TT = Deno.readTextFileSync(new URL('.github/workflows/time-travel.yml', ROOT));
ok('the moved-clock runs do the same for main, and a pull request pushed again stops its older run', /^concurrency:\n {2}group: time-travel-\$\{\{ github\.event\.pull_request\.number \|\| github\.event_name == 'push' && 'main' \|\| github\.run_id \}\}\n {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m.test(TT));

// GitHub matches a required check by name alone, and deploy.yml has a job called
// test too. That's safe only while the job can't report on a pull request.
for (const { name } of Deno.readDirSync(WORKFLOWS)) {
  if (name === 'ci.yml' || !name.endsWith('.yml')) continue;
  const other = Deno.readTextFileSync(new URL(name, WORKFLOWS));
  if (/^ {2}test:$/m.test(other)) ok(`${name}'s job called test never runs on a pull request`, !/^ {2}pull_request\b/m.test(other));
}

// ── What it runs ─────────────────────────────────────────────────────────────
ok('the suites run', runs('bash scripts/ci-pure-tests.sh'));
// Builder item 506: the page size budget, here so it runs on every pull request and, since the
// release runs this workflow as its first gate (deploy_gate_test.mjs), in every release.
ok('the page size budget is checked (builder item 506)', runs('node scripts/page-size.mjs$'));
// npm ci makes a node_modules folder, and Deno reads one once it's there: the suites, the
// typecheck and the other workflow tests run before it, as they did before item 506.
{
  const at = (command) => STEPS.findIndex((s) => new RegExp(`^(?: {8})?run: ${command}`, 'm').test(s));
  const npm = at('npm ci');
  const denoAfter = STEPS.slice(npm + 1).filter((s) => /^(?: {8})?run: deno /m.test(s) && !s.includes('tests/workflows/page_size_test.mjs'));
  ok('…its packages are installed only after the Deno suites and checks', npm > at('deno check') && npm > at('bash scripts/ci-pure-tests.sh') && denoAfter.length === 0, `npm ci is step ${npm + 1}`);
  // The check before its proof: a part that grew fails with the check's own words, not the proof's.
  ok('…and the check runs before its proof', at('node scripts/page-size.mjs') > npm && at('node scripts/page-size.mjs') < at('deno run .*tests/workflows/page_size_test.mjs'));
}
// A test of a workflow that no workflow runs protects nothing. This covers this file too.
for (const { name } of Deno.readDirSync(new URL('tests/workflows/', ROOT))) {
  if (name.endsWith('_test.mjs')) ok(`runs tests/workflows/${name}`, runs(`deno run .*tests/workflows/${name}$`));
}

// ── Every function is typechecked ────────────────────────────────────────────
// A function no pull request checks hides a type error until someone deploys, which
// was five of the eight before Nov 6 2026. A folder with an index.ts is a function.
// `_shared` has none: the functions that import it bring it into the check.
const FUNCTIONS = new URL('supabase/functions/', ROOT);
const hasIndex = (name) => { try { return Deno.statSync(new URL(`${name}/index.ts`, FUNCTIONS)).isFile; } catch { return false; } };
const functions = [...Deno.readDirSync(FUNCTIONS)].filter((f) => f.isDirectory && hasIndex(f.name)).map((f) => f.name);
// Every word after `deno check`, on one line or in a block. A commented-out line doesn't match.
const checked = STEPS.flatMap((s) => [...s.matchAll(/^(?:(?: {8})?run: | {10})deno check (.+)$/gm)]).flatMap((m) => m[1].trim().split(/\s+/));

ok('the folder listing finds the functions', functions.includes('presence'));
// `|| true` or a flag on that line could turn a failure into a pass.
ok('the typecheck line holds paths and nothing else', checked.length > 0 && checked.every((word) => word.endsWith('/index.ts')));
for (const name of functions) ok(`typechecks ${name}`, checked.includes('supabase/functions/*/index.ts') || checked.includes(`supabase/functions/${name}/index.ts`));

// ── Builder item 397 (review file 07, finding 20): every outside action is pinned to the exact
// commit it ran as, with its version beside it, so a moved tag can't change what a build runs ──
{
  const dir = new URL('../../.github/workflows/', import.meta.url);
  const uses = [...Deno.readDirSync(dir)].filter((e) => e.name.endsWith('.yml')).flatMap((e) =>
    [...Deno.readTextFileSync(new URL(e.name, dir)).matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)].map((m) => ({ file: e.name, ref: m[1], rest: m[2] })));
  const outside = uses.filter((u) => !u.ref.startsWith('./'));
  const loose = outside.filter((u) => !/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/.test(u.ref) || !/^\s+# v\d+\.\d+\.\d+\s*$/.test(u.rest));
  ok('every outside action is pinned to a commit, with its version written beside it', outside.length > 0 && loose.length === 0, loose.map((u) => `${u.file}: ${u.ref}${u.rest}`).join('; '));
}

// ── Builder item 770: what a workflow runs is pinned by its content ───────────
// A tag can be moved to other code; a commit and a digest can't. The tools the workflows take by version
// (the Supabase CLI, Deno, Node) are held by ci's other tests; the ones that touch production are listed there.
const unpinned = [];
for (const { name } of Deno.readDirSync(new URL('.github/workflows/', ROOT))) {
  if (!name.endsWith('.yml')) continue;
  const wf = Deno.readTextFileSync(new URL(`.github/workflows/${name}`, ROOT));
  for (const [, what] of wf.matchAll(/^\s*(?:- )?uses: (\S+)/gm)) if (!what.startsWith('./') && !/@[0-9a-f]{40}$/.test(what)) unpinned.push(`${name}: ${what}`);
  for (const [, what] of wf.matchAll(/^\s*image: (\S+)/gm)) if (!/@sha256:[0-9a-f]{64}$/.test(what)) unpinned.push(`${name}: ${what}`);
}
ok('every action is pinned to a commit and every image to a digest', unpinned.length === 0, unpinned.join(', '));

const passed = results.filter((x) => x.p).length;
console.log(`\n════ CI SCOPE: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
