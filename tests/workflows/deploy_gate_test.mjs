// ── deploy.yml and rollback.yml: what has to pass before production changes ──
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/deploy_gate_test.mjs
// Holds three things in place, each one broken before Nov 8 2026:
// - a production deploy runs ci.yml itself, not a weaker copy of it, and (item 212, Nov 12)
//   the walls-between-studios check, isolation.yml, and nothing deploys unless it passed;
// - it waits for the browser check on the commit it deploys, and stops unless it
//   passed (the real step runs here against a stand-in `gh`, so no network);
// - deploy and rollback both cover every function, and rollback smoke-tests the Free Tools.
// Where a step reads GitHub's list of runs, it runs here against github_runs.mjs, which answers as GitHub does.
import { aRun, githubRuns } from './github_runs.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const DEPLOY = read('.github/workflows/deploy.yml');
const ROLLBACK = read('.github/workflows/rollback.yml');
const CI = read('.github/workflows/ci.yml');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };

// Each job's lines, by name.
const jobsOf = (wf) => Object.fromEntries([...wf.slice(wf.indexOf('\njobs:\n')).matchAll(/^ {2}([\w-]+):\n((?:(?: {4}.*)?\n)*)/gm)].map((m) => [m[1], m[2]]));
const JOBS = jobsOf(DEPLOY);

// ── The checks a pull request gets, run again before a deploy ────────────────
ok('the pre-deploy gate is ci.yml itself', /^ {4}uses: \.\/\.github\/workflows\/ci\.yml$/m.test(JOBS.test || '') && !/^ {4}steps:/m.test(JOBS.test || ''));
ok('ci.yml can be called by another workflow', /^on:\n(?: {2}.*\n|(?: {4}.*\n))*? {2}workflow_call:/m.test(CI));
ok('the deploy has no test loop or typecheck of its own to drift', !/deno check|_test\.mjs|setup-deno/.test(DEPLOY));
ok('production waits for the gate, the browser check, the walls between studios, the database changes, the keys and the live settings', /^ {4}needs: \[test, browser-gate, isolation, ledger-gate, keys-gate, settings-gate\]$/m.test(JOBS['deploy-production'] || ''));
// Builder item 212: the suites that prove one studio can't read another's data run with every
// deploy, on a scratch database (isolation.yml; tests/workflows/isolation_scope_test.mjs holds its shape).
ok('every deploy checks the walls between studios with isolation.yml itself', /^ {4}uses: \.\/\.github\/workflows\/isolation\.yml$/m.test(JOBS.isolation || '') && !/^ {4}(steps|if):/m.test(JOBS.isolation || ''));
ok('isolation.yml can be called by another workflow', /^on:\n(?: {2}.*\n|(?: {4}.*\n))*? {2}workflow_call:/m.test(read('.github/workflows/isolation.yml')));
ok('…and is handed no secrets', !/secrets/.test(JOBS.isolation || ''));
// Item 212's last step (Nov 15 2026, after it passed on all 11 deploys since Nov 12): it holds
// up the deploy. The rollback never waits for it: putting back what ran before is the way out.
ok('…and holds up the deploy until it has passed', /^ {4}needs:.*\bisolation\b/m.test(JOBS['deploy-production'] || ''));
ok('…and a rollback doesn\'t wait for it', !/isolation/.test(ROLLBACK));
ok('there is no staging job (item 112: GitHub never had the staging project\'s ref, and it runs only the watchdog)', !JOBS['deploy-staging'] && !DEPLOY.includes('SUPABASE_PROJECT_REF_STAGING') && !ROLLBACK.includes('SUPABASE_PROJECT_REF_STAGING'));
ok('a deploy only starts by hand', /^on:\n {2}workflow_dispatch:/m.test(DEPLOY) && !/^ {2}push:/m.test(DEPLOY.slice(0, DEPLOY.indexOf('\njobs:'))));
ok('the browser gate runs for every production deploy', /^ {4}if: github\.event_name == 'workflow_dispatch'$/m.test(JOBS['browser-gate'] || '') && /^ {4}if: github\.event_name == 'workflow_dispatch'$/m.test(JOBS['deploy-production'] || ''));
ok('the browser gate may read checks, Actions runs and the commit, and change nothing', /^ {4}permissions:\n {6}checks: read\n {6}actions: read\n {6}contents: read\n(?! {6})/m.test(JOBS['browser-gate'] || ''));
ok('nothing can pass on its own failure', !DEPLOY.includes('continue-on-error') && !ROLLBACK.includes('continue-on-error'));
// A typed input pasted into a script runs as part of it.
for (const [name, wf] of [['deploy.yml', DEPLOY], ['rollback.yml', ROLLBACK]]) {
  const scripts = [...wf.matchAll(/run: \|\n((?: {10}.*\n|\n)+)/g)].map((m) => m[1]).join('\n') + [...wf.matchAll(/^ +run: (.+)$/gm)].map((m) => m[1]).join('\n');
  ok(`${name}: no typed input is pasted into a script`, !scripts.includes('github.event.inputs'));
}

// ── One at a time (Nov 9 2026) ───────────────────────────────────────────────
// Two dispatches used to run side by side, and the older could land last. A production
// deploy or rollback now waits its turn in one shared queue.
const queue = (wf) => wf.match(/^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: (\w+)$/m);
const dq = queue(DEPLOY), rq = queue(ROLLBACK);
ok('a production deploy waits for the one before it', dq?.[1] === 'deploy-production' && dq?.[2] === 'false', dq?.[0]);
ok('a rollback waits in the same queue as the deploys', rq?.[1] === 'deploy-production' && rq?.[2] === 'false', rq?.[0]);
ok('the queue is set for the whole run, ahead of the jobs', DEPLOY.indexOf('\nconcurrency:') < DEPLOY.indexOf('\njobs:') && ROLLBACK.indexOf('\nconcurrency:') < ROLLBACK.indexOf('\njobs:'));

// ── The browser gate's real step, against a stand-in gh ──────────────────────
const GATE = DEPLOY.match(/id: browser-gate\n[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/)?.[1].replace(/^ {10}/gm, '');
ok('the browser gate step is found', !!GATE);
const dir = await Deno.makeTempDir({ prefix: 'deploy-gate-test-' });
await Deno.writeTextFile(`${dir}/gate.sh`, GATE || 'exit 9');
// Each call answers with the next line of the script below (the last line repeats);
// "FAIL" makes the call fail, the way a network error would. Every call is logged.
// Builder item 767's questions (has a run passed on these files?) are answered "no such run" here, apart from
// the log: its own cases are further down, against GitHub's answers as they come.
await Deno.writeTextFile(`${dir}/gh`, `#!/bin/bash
case "$2" in */git/commits/*) echo 0123456789012345678901234567890123456789; exit 0 ;; */actions/artifacts\\?*|*/actions/runs/*) exit 0 ;; esac
echo "$*" >> "${dir}/calls"
n=$(( $(cat "${dir}/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "${dir}/n"
line=$(sed -n "\${n}p" "${dir}/answers"); [ -z "$line" ] && line=$(tail -n 1 "${dir}/answers")
[ "$line" = FAIL ] && exit 1
[ "$line" = NONE ] && exit 0
printf '%s\\n' "$line"
`);
await Deno.chmod(`${dir}/gh`, 0o755);
async function gate(answers, env = {}) {
  await Deno.writeTextFile(`${dir}/answers`, answers.join('\n') + '\n');
  for (const f of ['n', 'calls']) await Deno.remove(`${dir}/${f}`).catch(() => {});
  const { code, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${dir}/gate.sh`], stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${dir}:${Deno.env.get('PATH')}`, REPO: 'owner/repo', SHA: 'abc123', GH_TOKEN: 't', POLL_SECONDS: '0', ...env },
  }).output();
  const calls = await Deno.readTextFile(`${dir}/calls`).catch(() => '');
  return { code, log: new TextDecoder().decode(stdout), calls: calls.trim().split('\n').filter(Boolean) };
}
const passed = await gate(['completed success']);
ok('a passed browser check lets the deploy go', passed.code === 0 && passed.log.includes('passed'));
ok('it asks about this commit\'s checks, once per look', passed.calls.length === 1 && passed.calls[0]?.startsWith('api repos/owner/repo/commits/abc123/check-runs?filter=latest&per_page=100') && passed.calls[0].includes('--jq'), passed.calls[0]);
for (const end of ['failure', 'cancelled', 'timed_out', 'skipped', 'neutral', 'action_required', 'stale']) {
  const r = await gate([`completed ${end}`]);
  ok(`a browser check that ended ${end} stops the deploy`, r.code === 1 && r.log.includes(`::error title=Browser check::The browser check on this commit ended ${end}`));
}
const waited = await gate(['queued ', 'in_progress ', 'in_progress ', 'completed success']);
ok('a browser check still running is waited for, then the deploy goes', waited.code === 0 && waited.calls.length === 4 && waited.log.includes('in_progress; waiting'));
const waitedFail = await gate(['in_progress ', 'completed failure']);
ok('a browser check that fails while waited for stops the deploy', waitedFail.code === 1);
const lateStart = await gate(['NONE', 'NONE', 'in_progress ', 'completed success'], { START_MINUTES: '5' });
ok('a browser check that starts late is waited for', lateStart.code === 0 && lateStart.log.includes("hasn't started"));
// Nov 8: the deploy after PR 182 gave up at 15 minutes while all three devices were still
// running, because the browser job only starts once they've all finished.
const devices = await gate(['devices', 'devices', 'completed success'], { START_MINUTES: '0' });
ok('devices still running count as started, past the start window, and the deploy goes once browser passes', devices.code === 0 && devices.calls.length === 3 && devices.log.includes('running on its devices'));
const devicesFail = await gate(['devices', 'completed failure'], { START_MINUTES: '0' });
ok('…and a browser check that fails after its devices stops the deploy', devicesFail.code === 1 && devicesFail.log.includes('ended failure'));
const devicesForever = await gate(['devices'], { WAIT_MINUTES: '0' });
ok('…and devices that never finish stop the deploy in the end', devicesForever.code === 1 && devicesForever.log.includes("hadn't passed after 0 minutes"));
const never = await gate(['NONE'], { START_MINUTES: '0' });
ok('no browser check on the commit stops the deploy', never.code === 1 && never.log.includes('No browser check started on this commit'));
// Builder item 640: main's browser runs take turns in one group, so the commit's run can wait for the one before it.
const turn = await gate(['NONE', 'waiting', 'in_progress ', 'completed success'], { START_MINUTES: '0' });
ok('a browser run waiting its turn counts as on its way, past the start window, and the deploy goes once it passes', turn.code === 0 && turn.log.includes('waiting its turn') && (turn.calls[1] || '').startsWith('api repos/owner/repo/actions/workflows/e2e.yml/runs?head_sha=abc123'), turn.calls[1]);
const turnForever = await gate(['NONE', 'waiting'], { START_MINUTES: '0', WAIT_MINUTES: '0' });
ok('…and one that waits forever stops the deploy in the end', turnForever.code === 1 && turnForever.log.includes("hadn't passed after 0 minutes"));
const replaced = await gate(['NONE', 'replaced'], { START_MINUTES: '5' });
ok('a browser run a newer merge replaced stops the deploy at once, and says to run it again', replaced.code === 1 && replaced.log.includes('A newer merge replaced the browser check on this commit') && replaced.calls.length === 2);
const noRuns = await gate(['NONE', 'NONE', 'in_progress ', 'completed success'], { START_MINUTES: '5' });
ok('no run at all yet, inside the start window: still waited for', noRuns.code === 0 && noRuns.log.includes("hasn't started"));
// Builder item 418: the urgent switch releases without waiting, and says so; nothing else changes.
const urgent = await gate(['in_progress '], { URGENT: 'true' });
ok('an urgent fix doesn\'t wait for the browser check, and asks GitHub nothing', urgent.code === 0 && urgent.calls.length === 0 && urgent.log.includes('::warning title=Urgent fix::Released without waiting for the browser check'), urgent.log.trim());
const notUrgent = await gate(['completed failure'], { URGENT: 'false' });
ok('…while a release that isn\'t urgent still stops on a failed browser check', notUrgent.code === 1);
ok('the switch is a yes/no that starts at no', /^ {6}urgent:\n {8}description: .+\n {8}type: boolean\n {8}default: false$/m.test(DEPLOY));
ok('…and arrives as data, never pasted into the script', (JOBS['browser-gate'] || '').includes('URGENT: ${{ inputs.urgent }}'));
ok('…and an urgent release still needs the fast checks, the walls between studios, the database changes, the keys and the live settings', /^ {4}needs: \[test, browser-gate, isolation, ledger-gate, keys-gate, settings-gate\]$/m.test(JOBS['deploy-production'] || '') && !/urgent/.test((JOBS.test || '') + (JOBS.isolation || '') + (JOBS['ledger-gate'] || '') + (JOBS['keys-gate'] || '')));   // settings-gate reads urgent on purpose: service_settings_test.mjs holds what it does with it
const flaky = await gate(['FAIL', 'FAIL', 'completed success']);
ok('a failed read of the checks is tried again', flaky.code === 0 && flaky.calls.length === 3 && flaky.log.includes("Couldn't read the checks"));
const forever = await gate(['in_progress '], { WAIT_MINUTES: '0' });
ok('a browser check that never finishes stops the deploy in the end', forever.code === 1 && forever.log.includes("hadn't passed after 0 minutes"));

// The filter the step hands to gh, run by jq on made-up answers.
const FILTERS = [...(GATE || '').matchAll(/--jq '([^']+)'/g)].map((m) => m[1]);
const FILTER = FILTERS.find((f) => f.includes('select(.name == "browser")'));
const jq = async (body) => {
  const p = new Deno.Command('jq', { args: ['-r', FILTER || '.'], stdin: 'piped', stdout: 'piped', stderr: 'piped' }).spawn();
  const w = p.stdin.getWriter(); await w.write(new TextEncoder().encode(JSON.stringify(body))); await w.close();
  const { code, stdout } = await p.output();
  return code === 0 ? new TextDecoder().decode(stdout).replace(/\n$/, '') : `jq exit ${code}`;   // keeps the space a running check ends with, as the step sees it
};
const run = (o) => ({ name: 'browser', app: { slug: 'github-actions' }, started_at: '2026-11-08T10:00:00Z', status: 'completed', conclusion: 'success', ...o });
let hasJq = true;
try { await new Deno.Command('jq', { args: ['--version'], stdout: 'null', stderr: 'null' }).output(); } catch { hasJq = false; }
ok('jq is here to check the filter (GitHub\'s runners have it)', hasJq);
if (hasJq && FILTER) {
  ok('the filter reads a passed check', await jq({ check_runs: [run({})] }) === 'completed success');
  ok('the filter reads a running check', await jq({ check_runs: [run({ status: 'in_progress', conclusion: null })] }) === 'in_progress ');
  ok('the filter says nothing when there is no check', await jq({ check_runs: [] }) === '');
  // builder item 640: the second filter says whether this commit's browser run waits its turn or was replaced
  const TURN = FILTERS.find((f) => f.includes('.workflow_runs[]'));
  const jqTurn = async (body) => {
    const p = new Deno.Command('jq', { args: ['-r', TURN || '.'], stdin: 'piped', stdout: 'piped', stderr: 'piped' }).spawn();
    const w = p.stdin.getWriter(); await w.write(new TextEncoder().encode(JSON.stringify(body))); await w.close();
    const { code, stdout } = await p.output();
    return code === 0 ? new TextDecoder().decode(stdout).trim() : `jq exit ${code}`;
  };
  const wr = (status, conclusion = null) => ({ status, conclusion, event: 'push' });
  ok('the turn filter is found', !!TURN);
  ok('the turn filter reads a run waiting its turn', await jqTurn({ workflow_runs: [wr('pending')] }) === 'waiting' && await jqTurn({ workflow_runs: [wr('queued')] }) === 'waiting' && await jqTurn({ workflow_runs: [wr('waiting')] }) === 'waiting');
  ok('…a run a newer merge replaced', await jqTurn({ workflow_runs: [wr('completed', 'cancelled')] }) === 'replaced');
  ok('…a waiting run ahead of a replaced one on the same commit (run again)', await jqTurn({ workflow_runs: [wr('completed', 'cancelled'), wr('queued')] }) === 'waiting');
  ok('…and nothing when there is no run', await jqTurn({ workflow_runs: [] }) === '');
  ok('the filter takes the newest of two runs', await jq({ check_runs: [run({ started_at: '2026-11-08T11:00:00Z', conclusion: 'failure' }), run({})] }) === 'completed failure');
  ok('a check called browser from another app doesn\'t count', await jq({ check_runs: [run({ app: { slug: 'someone-else' } })] }) === '');
  ok('a check with another name doesn\'t count', await jq({ check_runs: [run({ name: 'scope' }), run({ name: 'test' })] }) === '');
  ok('a device job running means the check is under way', await jq({ check_runs: [run({ name: 'scope' }), run({ name: 'browser on tablet', status: 'in_progress', conclusion: null })] }) === 'devices');
  ok('a finished device job, before the browser job starts, still means under way', await jq({ check_runs: [run({ name: 'browser on mobile' })] }) === 'devices');
  ok('once the browser job exists, it decides, whatever the devices say', await jq({ check_runs: [run({ name: 'browser on mobile', conclusion: 'failure' }), run({ status: 'in_progress', conclusion: null })] }) === 'in_progress ');
  // builder item 767: a part that has already ended badly is said, so a run elsewhere can't stand in for this one
  for (const end of ['failure', 'cancelled', 'timed_out']) ok(`a device job that ended ${end}, before the browser job starts, is a check that is failing`, await jq({ check_runs: [run({ name: 'browser on mobile (2 of 5)', conclusion: end }), run({ name: 'browser on tablet (1 of 1)', status: 'in_progress', conclusion: null })] }) === 'devices failing');
  ok('a device job from another app doesn\'t count', await jq({ check_runs: [run({ name: 'browser on tablet', app: { slug: 'someone-else' } })] }) === '');
  // Builder item 419: each device runs in parts, one machine each ("browser on mobile (2 of 3)").
  ok('a part of a device running means the check is under way', await jq({ check_runs: [run({ name: 'scope' }), run({ name: 'browser on mobile (2 of 3)', status: 'in_progress', conclusion: null })] }) === 'devices');
  ok('…and once the browser job exists it decides, whatever any part says', await jq({ check_runs: [run({ name: 'browser on tablet (3 of 3)', conclusion: 'failure' }), run({ name: 'browser on mobile (1 of 3)' }), run({ conclusion: 'failure' })] }) === 'completed failure');
}
await Deno.remove(dir, { recursive: true });

// ── Builder item 767: the same files have passed already ──────────────────────
// A squash merge onto the main its pull request was tested with has the very files that pull request
// passed on, and the release waited 15 to 35 minutes for main's own run of them again. e2e.yml writes
// down the git tree a full run passed on, in a small artifact's name; the gate counts a run that has
// this commit's tree, is complete and successful, is e2e.yml's own and isn't a fork's. Anything else,
// and any question GitHub doesn't answer, waits for the commit's own run as before. Here the real step
// runs against GitHub's answers as they come (JSON), read by the real jq with the step's own filters.
if (hasJq) {
  const sdir = await Deno.makeTempDir({ prefix: 'same-files-test-' });
  const TREE = 'a1b2c3d4'.repeat(5), OTHER = 'f'.repeat(40), REPO = 'owner/repo', FORK = 'someone/repo';
  await Deno.writeTextFile(`${sdir}/gate.sh`, GATE || 'exit 9');
  // The stand-in gh: `gh api <path> --jq <filter>`. Each path has a queue of answers (the last repeats);
  // "FAIL" is a call that fails. The artifacts call gives only the artifacts of the name asked for, as GitHub does.
  await Deno.writeTextFile(`${sdir}/gh.mjs`, `
    const dir = ${JSON.stringify(sdir)}, [, path, , filter] = Deno.args;
    Deno.writeTextFileSync(dir + '/calls', path + '\\n', { append: true });
    const world = JSON.parse(Deno.readTextFileSync(dir + '/world.json'));
    const key = path.includes('/check-runs') ? 'checks' : path.includes('/git/commits/') ? 'commit' : path.includes('/actions/artifacts') ? 'artifacts' : path.includes('/actions/workflows/') ? 'turn' : 'run:' + path.split('/').pop();
    const n = Deno.readTextFileSync(dir + '/calls').split('\\n').filter((l) => l === path).length;
    const q = world[key] || ['FAIL']; let a = q[Math.min(n, q.length) - 1];
    if (a === 'FAIL') Deno.exit(1);
    if (key === 'artifacts') { const name = new URL('http://x/' + path).searchParams.get('name'); a = { artifacts: a.artifacts.filter((x) => x.name === name) }; }
    const p = new Deno.Command('jq', { args: ['-r', filter], stdin: 'piped', stdout: 'piped', stderr: 'piped' }).spawn();
    const w = p.stdin.getWriter(); await w.write(new TextEncoder().encode(JSON.stringify(a))); await w.close();
    const r = await p.output(); if (r.code) { console.error(new TextDecoder().decode(r.stderr)); Deno.exit(1); }
    await Deno.stdout.write(r.stdout);
  `);
  await Deno.writeTextFile(`${sdir}/gh`, `#!/bin/bash\nexec "${Deno.execPath()}" run --quiet --allow-read="${sdir}" --allow-write="${sdir}" --allow-run=jq "${sdir}/gh.mjs" "$@"\n`);
  await Deno.chmod(`${sdir}/gh`, 0o755);
  const check = (name, status, conclusion = null) => ({ name, status, conclusion, app: { slug: 'github-actions' }, started_at: '2026-12-21T10:00:00Z' });
  const running = { check_runs: [check('scope', 'completed', 'success'), check('browser on mobile (1 of 5)', 'in_progress'), check('browser on desktop-chromium (1 of 3)', 'completed', 'success')] };
  const own = (conclusion) => ({ check_runs: [check('browser', 'completed', conclusion)] });
  const art = (id, over = {}) => ({ name: `browser-passed-${TREE}`, expired: false, workflow_run: { id, repository_id: 1, head_repository_id: 1 }, ...over });
  const run = (id, over = {}) => ({ id, status: 'completed', conclusion: 'success', event: 'pull_request', path: '.github/workflows/e2e.yml', html_url: `https://github.com/${REPO}/actions/runs/${id}`, repository: { full_name: REPO }, head_repository: { full_name: REPO }, ...over });
  const good = () => ({ checks: [running], commit: [{ tree: { sha: TREE } }], artifacts: [{ artifacts: [art(77)] }], 'run:77': [run(77)], turn: [{ workflow_runs: [] }] });
  const same = async (over, env = {}) => {
    await Deno.writeTextFile(`${sdir}/world.json`, JSON.stringify({ ...good(), ...over })); await Deno.writeTextFile(`${sdir}/calls`, ''); await Deno.writeTextFile(`${sdir}/summary`, '');
    const { code, stdout } = await new Deno.Command('bash', { args: ['-e', `${sdir}/gate.sh`], stdout: 'piped', stderr: 'null', clearEnv: true,
      env: { PATH: `${sdir}:${Deno.env.get('PATH')}`, HOME: Deno.env.get('HOME') || sdir, REPO, SHA: 'abc123', GH_TOKEN: 't', POLL_SECONDS: '0', GITHUB_STEP_SUMMARY: `${sdir}/summary`, ...env } }).output();
    return { code, log: new TextDecoder().decode(stdout), calls: Deno.readTextFileSync(`${sdir}/calls`).split('\n').filter(Boolean), summary: Deno.readTextFileSync(`${sdir}/summary`) };
  };
  // waiting as before: the commit's own run decides, whichever way it ends
  const waits = async (n, over) => {
    const pass = await same({ ...over, checks: [running, running, own('success')] }), fails = await same({ ...over, checks: [running, running, own('failure')] });
    ok(`${n}: waits for this commit's own run, and stops when that fails`, pass.code === 0 && pass.log.includes('passed on this commit') && !pass.log.includes('same files') && fails.code === 1 && fails.log.includes('ended failure'), `${pass.code}/${fails.code}`);
    return pass;
  };
  const ONE_LOOK = { WAIT_MINUTES: '0' };   // gives up after its first look, so a gate that waits here fails instead of waiting on
  let r = await same({}, ONE_LOOK);
  ok('the same files passed in a pull request\'s run: the release goes on without waiting', r.code === 0 && r.calls.filter((c) => c.includes('/check-runs')).length === 1, r.log.trim());
  ok('…it says so, and which run, in the log and on the release\'s summary', r.log.includes('The browser check already passed on these same files') && r.log.includes(`https://github.com/${REPO}/actions/runs/77`) && r.summary.includes('/actions/runs/77'), r.summary);
  ok('…it asked for this commit\'s own tree', r.calls.some((c) => c === `repos/${REPO}/git/commits/abc123`) && r.calls.some((c) => c.includes(`/actions/artifacts?name=browser-passed-${TREE}&`)));
  r = await same({ checks: [{ check_runs: [] }] }, ONE_LOOK);
  ok('…before main\'s own run has even started, too', r.code === 0 && r.log.includes('same files'));
  await waits('another tree (main had moved on, so the merge has other files)', { commit: [{ tree: { sha: OTHER } }] });
  await waits('no run has written these files down', { artifacts: [{ artifacts: [] }] });
  await waits('its record has expired', { artifacts: [{ artifacts: [art(77, { expired: true })] }] });
  for (const [status, conclusion] of [['in_progress', null], ['queued', null], ['in_progress', 'success'], ['completed', 'failure'], ['completed', 'cancelled'], ['completed', 'timed_out'], ['completed', 'skipped'], ['completed', 'neutral'], ['completed', 'action_required'], ['completed', null]])
    await waits(`that run is ${status}${conclusion ? `, ${conclusion}` : ''}`, { 'run:77': [run(77, { status, conclusion })] });
  await waits('a fork\'s run', { artifacts: [{ artifacts: [art(77, { workflow_run: { id: 77, repository_id: 1, head_repository_id: 2 } })] }] });
  await waits('a fork\'s run, by the run itself', { 'run:77': [run(77, { head_repository: { full_name: FORK } })] });
  await waits('another workflow\'s run', { 'run:77': [run(77, { path: '.github/workflows/ci.yml' })] });
  for (const [n, key] of [['the commit', 'commit'], ['the records', 'artifacts'], ['that run', 'run:77']]) await waits(`GitHub doesn't answer about ${n}`, { [key]: ['FAIL'] });
  await waits('GitHub answers something that isn\'t a tree', { commit: [{ message: 'Not Found' }], artifacts: [{ artifacts: [art(77, { name: 'browser-passed-' })] }] });
  await waits('…or a word that isn\'t one', { commit: [{ tree: { sha: 'main' } }], artifacts: [{ artifacts: [art(77, { name: 'browser-passed-main' })] }] });
  r = await same({ commit: ['FAIL', { tree: { sha: TREE } }], checks: [running, running, own('failure')] });
  ok('a question that failed is asked again at the next look, and a yes then counts', r.code === 0 && r.log.includes('same files') && r.calls.filter((c) => c.includes('/git/commits/')).length === 2, r.log.trim());
  r = await same({ artifacts: [{ artifacts: [] }], checks: [running, running, running, own('success')] });
  ok('…while a clear no is asked once', r.code === 0 && r.calls.filter((c) => c.includes('/actions/artifacts')).length === 1);
  r = await same({ artifacts: [{ artifacts: [art(76), art(77)] }], 'run:76': [run(76, { conclusion: 'failure' })] }, ONE_LOOK);
  ok('one failed run and one that passed, both on these files: the one that passed counts', r.code === 0 && r.log.includes('/actions/runs/77'), r.log.trim());
  // what this commit's own run says always comes first
  for (const end of ['failure', 'cancelled', 'timed_out']) {
    r = await same({ checks: [own(end)] });
    ok(`this commit's own check ended ${end}: stopped, whatever passed elsewhere`, r.code === 1 && !r.calls.some((c) => c.includes('/artifacts')), r.log.trim());
  }
  r = await same({ checks: [own('success')] });
  ok('its own check passed: nothing else is asked', r.code === 0 && r.calls.length === 1 && r.log.includes('passed on this commit'));
  const red = { check_runs: [...running.check_runs, check('browser on tablet (1 of 1)', 'completed', 'failure')] };
  r = await same({ checks: [red, red, own('failure')] });
  ok('a part of its own check has already failed: its verdict is waited for, and stops the release', r.code === 1 && !r.calls.some((c) => c.includes('/artifacts')) && r.log.includes('ended failure'), r.log.trim());
  const verdict = { check_runs: [...running.check_runs, check('browser', 'in_progress')] };
  r = await same({ checks: [verdict, own('failure')] });
  ok('its own verdict is being given: that is waited for', r.code === 1 && !r.calls.some((c) => c.includes('/artifacts')));
  r = await same({ checks: ['FAIL', 'FAIL', own('failure')] });
  ok('its own checks can\'t be read: nothing is taken from elsewhere until they can', r.code === 1 && !r.calls.some((c) => c.includes('/artifacts')));
  r = await same({ checks: [running] }, { URGENT: 'true' });
  ok('an urgent fix asks nothing, as before', r.code === 0 && r.calls.length === 0);
  await Deno.remove(sdir, { recursive: true });
}

// ── Builder item 420: the database changes this commit needs are on production ───
// The real step, in a folder holding made-up migrations, with a stand-in curl that answers
// the way Supabase's API does. No network. Builder item 508: it asks about every change from
// 0260 on, and asks again, up to three times, when an answer doesn't come or can't be read.
ok('the database check runs for every production deploy, with the deploy token and nothing more', /^ {4}if: github\.event_name == 'workflow_dispatch'$/m.test(JOBS['ledger-gate'] || '')
  && /^ {4}permissions:\n {6}contents: read\n(?! {6})/m.test(JOBS['ledger-gate'] || '')
  && (JOBS['ledger-gate'] || '').includes('SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}') && !/secrets\.(?!SUPABASE_ACCESS_TOKEN|SUPABASE_PROJECT_REF_PROD)/.test(JOBS['ledger-gate'] || ''));
ok('…and a rollback doesn\'t ask it (an older version runs on a newer database)', !/presence_change_ledger|ledger-gate/.test(ROLLBACK));
const LEDGER = DEPLOY.match(/id: ledger-gate\n[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/)?.[1].replace(/^ {10}/gm, '');
ok('the database check step is found', !!LEDGER);
const ldir = await Deno.makeTempDir({ prefix: 'ledger-gate-test-' });
await Deno.writeTextFile(`${ldir}/gate.sh`, LEDGER || 'exit 9');
// Builder item 508: each call answers with the next line of `answers` ("CODE BODY", the last one
// repeating), and the question each call sent is kept.
await Deno.writeTextFile(`${ldir}/curl`, `#!/bin/bash
echo "$*" >> "${ldir}/calls"
out=""; while [ $# -gt 0 ]; do [ "$1" = -o ] && { out="$2"; shift; }; shift; done
cat >> "${ldir}/asked"; echo >> "${ldir}/asked"
n=$(( $(cat "${ldir}/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "${ldir}/n"
line=$(sed -n "\${n}p" "${ldir}/answers"); [ -z "$line" ] && line=$(tail -n 1 "${ldir}/answers")
printf '%s' "\${line#* }" > "$out"
printf '%s' "\${line%% *}"
`);
await Deno.chmod(`${ldir}/curl`, 0o755);
async function ledgerGate(changes, answers) {
  const work = await Deno.makeTempDir({ dir: ldir });
  await Deno.mkdir(`${work}/supabase/migrations`, { recursive: true });
  for (const f of ['0000_baseline.sql', '0247_health_counts.sql', ...changes.map((c) => `${c}_change.sql`), 'README.md']) await Deno.writeTextFile(`${work}/supabase/migrations/${f}`, '-- x\n');
  await Deno.writeTextFile(`${ldir}/answers`, answers.join('\n') + '\n');
  for (const f of ['calls', 'asked', 'n']) await Deno.remove(`${ldir}/${f}`).catch(() => {});
  const { code: exit, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${ldir}/gate.sh`], cwd: work, stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${ldir}:${Deno.env.get('PATH')}`, SUPABASE_ACCESS_TOKEN: 'sbp_fake', PROJECT_REF: 'prodref', LEDGER_PAUSE_SECONDS: '0' },
  }).output();
  const calls = await Deno.readTextFile(`${ldir}/calls`).catch(() => '');
  const asked = await Deno.readTextFile(`${ldir}/asked`).catch(() => '');
  return { exit, log: new TextDecoder().decode(stdout), calls: calls.trim().split('\n').filter(Boolean), asked };
}
const ledgerSays = (newest, missing = '') => `201 [{"newest":${newest},"missing":"${missing}"}]`;
let lg = await ledgerGate(['0260', '0261'], [ledgerSays(261)]);
ok('production has every change from 0260 on: the release goes', lg.exit === 0 && lg.log.includes('Production has all 2 database changes in this commit from 0260 on, up to 0261 (its newest is 0261)'), lg.log.trim());
ok('…asked once, of Supabase\'s API for production, with the deploy token', lg.calls.length === 1 && lg.calls[0].includes('https://api.supabase.com/v1/projects/prodref/database/query') && lg.calls[0].includes('Authorization: Bearer sbp_fake'), lg.calls[0]);
const askedQuery = (() => { try { return JSON.parse(lg.asked).query; } catch { return ''; } })();   // one call: jq's JSON, over several lines
ok('…about every change from 0260 on, and none from before the ledger', /unnest\(array\[260,261\]\)/.test(askedQuery) && !/\b247\b/.test(askedQuery), askedQuery);
lg = await ledgerGate(['0260', '0261', '0262'], [ledgerSays(261, '0262')]);
ok('production is a change behind: no release, and it names the change and the packs to run', lg.exit === 1 && lg.log.includes('::error title=Database changes::This release needs database change 0262, which production doesn\'t have (its newest is 0261). Run their apply packs in order'), lg.log.trim());
// Builder item 508: only the newest used to be asked about, so a lower number merged after a higher
// one had gone out passed (sales items 219-233, Nov 29: a lower migration after a higher one).
lg = await ledgerGate(['0260', '0297', '0302'], [ledgerSays(302, '0297')]);
ok('a lower change missing behind a newer one that is there stops the release, and is named', lg.exit === 1 && lg.log.includes('needs database change 0297, which') && lg.log.includes('(its newest is 0302)'), lg.log.trim());
lg = await ledgerGate(['0260', '0262', '0263'], [ledgerSays(261, '0262, 0263')]);
ok('…and several missing are named together', lg.exit === 1 && lg.log.includes('needs database changes 0262, 0263, which production doesn\'t have'), lg.log.trim());
lg = await ledgerGate(['0261'], ['400 {"message":"Failed to run sql query: ERROR:  42P01: relation \\"public.presence_change_ledger\\" does not exist"}']);
ok('no ledger on production yet: no release, at once, and it says to run APPLY-0260 first', lg.exit === 1 && lg.calls.length === 1 && lg.log.includes('Production has no change ledger yet') && lg.log.includes('APPLY-0260-prod.sql'), lg.log.trim());
lg = await ledgerGate(['0261'], ['503 Service Unavailable', ledgerSays(261)]);
ok('one bad answer is asked again, and the release goes on a good second one', lg.exit === 0 && lg.calls.length === 2 && lg.log.includes('Couldn\'t read production\'s database changes just now (HTTP 503)'), lg.log.trim());
lg = await ledgerGate(['0261'], ['503 Service Unavailable']);
ok('Supabase\'s API not answering three times: no release, and it says so', lg.exit === 1 && lg.calls.length === 3 && lg.log.includes('Couldn\'t read which database changes production has (Supabase\'s API answered HTTP 503, 3 tries)'), lg.log.trim());
lg = await ledgerGate(['0261'], ['201 {"unexpected":true}']);
ok('an answer it can\'t read, three times: no release', lg.exit === 1 && lg.calls.length === 3 && lg.log.includes('couldn\'t be read (3 tries)'), lg.log.trim());
ok('the answer\'s body never reaches the log', !lg.log.includes('unexpected'));
lg = await ledgerGate(['0261'], ['201 {"unexpected":true}', ledgerSays(261)]);
ok('…while one it can\'t read, then a good one, lets the release go', lg.exit === 0 && lg.calls.length === 2, lg.log.trim());
lg = await ledgerGate([], [ledgerSays(0)]);
ok('a commit with no change from 0260 on asks nothing', lg.exit === 0 && lg.calls.length === 0 && lg.log.includes('from before the ledger'));
await Deno.remove(ldir, { recursive: true });

// ── Builder item 508: the keys the release needs work, before anything goes out ───
// On Nov 23 2026 the pages key was first tried after the server was live, so that release went
// half way. The real step runs here against a stand-in curl; the weekly schema copy runs the very
// same lines, so a key that stops working shows within a week.
const KEYS_JOB = JOBS['keys-gate'] || '';
ok('the keys are tried for every production deploy, and the deploy waits for them', /^ {4}if: github\.event_name == 'workflow_dispatch'$/m.test(KEYS_JOB) && /^ {4}needs:.*\bkeys-gate\b/m.test(JOBS['deploy-production'] || ''));
ok('…with the two keys, the project and the site, and nothing more', ['SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}', 'PROJECT_REF: ${{ secrets.SUPABASE_PROJECT_REF_PROD }}', 'NETLIFY_AUTH_TOKEN: ${{ secrets.NETLIFY_AUTH_TOKEN }}', 'NETLIFY_SITE_ID: ${{ vars.NETLIFY_SITE_ID }}'].every((l) => KEYS_JOB.includes(l)) && !/secrets\.(?!SUPABASE_ACCESS_TOKEN|SUPABASE_PROJECT_REF_PROD|NETLIFY_AUTH_TOKEN)/.test(KEYS_JOB));
ok('…reading only the file that says who publishes the pages', /^ {4}permissions:\n {6}contents: read\n(?! {6})/m.test(KEYS_JOB) && /sparse-checkout: scripts\/pages-go-live\.txt\n/.test(KEYS_JOB));
const keysOf = (wf) => wf.match(/id: keys-work\n[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/)?.[1].replace(/^ {10}/gm, '').replace(/\n+$/, '\n');
const KEYS = keysOf(DEPLOY);
ok('the keys step is found', !!KEYS && KEYS.includes('ask "$NETLIFY_AUTH_TOKEN"'));
ok('the weekly schema copy tries the keys with the very same lines', !!keysOf(read('.github/workflows/schema-dump.yml')) && keysOf(read('.github/workflows/schema-dump.yml')) === KEYS);
const kdir = await Deno.makeTempDir({ prefix: 'keys-gate-test-' });
await Deno.writeTextFile(`${kdir}/step.sh`, KEYS || 'exit 9');
// Answers by service: lines "supabase CODE" and "netlify CODE", taken in order for each (the last
// one repeating); DOWN is a call that gets no answer at all.
await Deno.writeTextFile(`${kdir}/curl`, `#!/bin/bash
url=""; for a in "$@"; do url="$a"; done
echo "$*" >> "${kdir}/calls"
case "$url" in *api.supabase.com*) who=supabase ;; *api.netlify.com*) who=netlify ;; *) who=other ;; esac
n=$(( $(cat "${kdir}/n.$who" 2>/dev/null || echo 0) + 1 )); echo "$n" > "${kdir}/n.$who"
line=$(grep "^$who " "${kdir}/answers" | sed -n "\${n}p"); [ -z "$line" ] && line=$(grep "^$who " "${kdir}/answers" | tail -n 1)
code="\${line#* }"
[ "$code" = DOWN ] && { printf '000'; exit 7; }
printf '%s' "$code"
`);
await Deno.chmod(`${kdir}/curl`, 0o755);
const KEYS_ENV = { SUPABASE_ACCESS_TOKEN: 'sbp_fakekey', PROJECT_REF: 'prodref', NETLIFY_AUTH_TOKEN: 'nfp_fakekey', NETLIFY_SITE_ID: 'site-123' };
async function keys(answers, env = KEYS_ENV, mode = 'release') {
  const work = await Deno.makeTempDir({ dir: kdir });
  if (mode !== null) { await Deno.mkdir(`${work}/scripts`); await Deno.writeTextFile(`${work}/scripts/pages-go-live.txt`, `${mode}\n`); }
  await Deno.writeTextFile(`${kdir}/answers`, answers.join('\n') + '\n');
  for (const f of ['calls', 'n.supabase', 'n.netlify', 'n.other']) await Deno.remove(`${kdir}/${f}`).catch(() => {});
  const { code, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${kdir}/step.sh`], cwd: work, stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${kdir}:${Deno.env.get('PATH')}`, KEYS_PAUSE_SECONDS: '0', ...env },
  }).output();
  const calls = (await Deno.readTextFile(`${kdir}/calls`).catch(() => '')).trim().split('\n').filter(Boolean);
  return { code, log: new TextDecoder().decode(stdout), calls };
}
let kg = await keys(['supabase 200', 'netlify 200']);
ok('both keys work: the release can go', kg.code === 0 && kg.log.includes('The deploy key works') && kg.log.includes('The pages key works'), kg.log.trim());
ok('…one read each: production\'s functions with the deploy key, the app\'s site with the pages key', kg.calls.length === 2
  && kg.calls.some((c) => c.includes('Authorization: Bearer sbp_fakekey') && c.endsWith('https://api.supabase.com/v1/projects/prodref/functions'))
  && kg.calls.some((c) => c.includes('Authorization: Bearer nfp_fakekey') && c.endsWith('https://api.netlify.com/api/v1/sites/site-123')), kg.calls.join(' | '));
ok('…and neither key reaches the log', !kg.log.includes('sbp_fakekey') && !kg.log.includes('nfp_fakekey'));
kg = await keys(['supabase 200', 'netlify 404']);
ok('a pages key from another Netlify login (Nov 23): nothing goes out, and it says how to make the right one', kg.code === 1 && kg.log.includes('::error title=Keys::Netlify refused the pages key, NETLIFY_AUTH_TOKEN (HTTP 404)') && kg.log.includes('the login that owns studio-os-dds'), kg.log.trim());
kg = await keys(['supabase 401', 'netlify 200']);
ok('an expired deploy key: nothing goes out, and it says where to make a new one', kg.code === 1 && kg.log.includes('::error title=Keys::Supabase refused the deploy key, SUPABASE_ACCESS_TOKEN (HTTP 401)') && kg.log.includes('Access Tokens'), kg.log.trim());
ok('…and the other key is still tried, so one run names every key that needs fixing', kg.calls.length === 2 && kg.log.includes('The pages key works'));
kg = await keys(['supabase 503', 'supabase 200', 'netlify DOWN', 'netlify 200']);
ok('a service that doesn\'t answer is asked again', kg.code === 0 && kg.calls.length === 4, kg.log.trim());
kg = await keys(['supabase 200', 'netlify 502']);
ok('…three times, and then nothing goes out', kg.code === 1 && kg.calls.length === 4 && kg.log.includes('Netlify didn\'t say whether the pages key works (HTTP 502, 3 tries)'), kg.log.trim());
kg = await keys(['supabase 200', 'netlify 200'], { ...KEYS_ENV, NETLIFY_AUTH_TOKEN: '' });
ok('a pages key that isn\'t set stops the release before anything goes out, asking Netlify nothing', kg.code === 1 && kg.calls.length === 1 && kg.log.includes('NETLIFY_AUTH_TOKEN or the variable NETLIFY_SITE_ID isn\'t set'), kg.log.trim());
kg = await keys(['supabase 200', 'netlify 200'], { ...KEYS_ENV, SUPABASE_ACCESS_TOKEN: '' });
ok('…and so does a deploy key that isn\'t set', kg.code === 1 && kg.log.includes('SUPABASE_ACCESS_TOKEN or SUPABASE_PROJECT_REF_PROD isn\'t set'), kg.log.trim());
kg = await keys(['supabase 200', 'netlify 401'], KEYS_ENV, 'merge');
ok('while Netlify publishes at merge, the pages key isn\'t needed or tried', kg.code === 0 && kg.calls.length === 1 && kg.log.includes('The pages key isn\'t needed'), kg.log.trim());
kg = await keys(['supabase 200', 'netlify 401'], KEYS_ENV, null);
ok('with no checkout (the weekly copy), the pages key is always tried', kg.code === 1 && kg.calls.length === 2 && kg.log.includes('Netlify refused the pages key'), kg.log.trim());
await Deno.remove(kdir, { recursive: true });

// ── Builder item 508: the release checks the server runs it, before the pages go out ───
// The server names the commit the release stamped in its public status (lib/build_stamp.ts).
const VERSION = DEPLOY.match(/id: server-version\n[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/)?.[1].replace(/^ {10}/gm, '');
ok('the server version step is found', !!VERSION);
const prod = JOBS['deploy-production'] || '';
const where = (s) => prod.indexOf(s);
ok('…after the server is stamped and deployed, and before the pages go out', where('id: server-version') > where('- name: Deploy presence (PRODUCTION)') && where('- name: Deploy presence (PRODUCTION)') > where('- name: Stamp the server with this commit') && where('- name: Stamp the server with this commit') > 0 && where('id: server-version') < where('- name: Publish the pages with this release'));
const vdir = await Deno.makeTempDir({ prefix: 'server-version-test-' });
await Deno.writeTextFile(`${vdir}/step.sh`, VERSION || 'exit 9');
await Deno.writeTextFile(`${vdir}/curl`, `#!/bin/bash
url=""; for a in "$@"; do url="$a"; done
echo "$url" >> "${vdir}/calls"
n=$(( $(cat "${vdir}/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "${vdir}/n"
line=$(sed -n "\${n}p" "${vdir}/answers"); [ -z "$line" ] && line=$(tail -n 1 "${vdir}/answers")
[ "$line" = DOWN ] && exit 7
printf '%s' "$line"
`);
await Deno.chmod(`${vdir}/curl`, 0o755);
async function serverVersion(answers) {
  await Deno.writeTextFile(`${vdir}/answers`, answers.join('\n') + '\n');
  for (const f of ['n', 'calls']) await Deno.remove(`${vdir}/${f}`).catch(() => {});
  const { code, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${vdir}/step.sh`], stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${vdir}:${Deno.env.get('PATH')}`, PROJECT_REF: 'prodref', SHA: 'abcdef0123456789', VERSION_PAUSE_SECONDS: '0' },
  }).output();
  const calls = (await Deno.readTextFile(`${vdir}/calls`).catch(() => '')).trim().split('\n').filter(Boolean);
  return { code, log: new TextDecoder().decode(stdout), calls };
}
const serverSays = (v) => JSON.stringify({ data: { ok: true, version: v } });
let sv = await serverVersion([serverSays('abcdef01')]);
ok('the server says it is this release: on to the smoke tests', sv.code === 0 && sv.calls.length === 1 && sv.calls[0] === 'https://prodref.supabase.co/functions/v1/presence/status' && sv.log.includes('The server runs this release, abcdef01.'), sv.log.trim());
sv = await serverVersion([serverSays('0badc0de'), 'DOWN', serverSays('abcdef01')]);
ok('the old version still answering, or no answer, is asked again until the new one answers', sv.code === 0 && sv.calls.length === 3 && sv.log.includes('The server says 0badc0de yet'), sv.log.trim());
sv = await serverVersion([serverSays('0badc0de')]);
ok('a server that never says this release stops it before the pages go out, and says which version answers', sv.code === 1 && sv.calls.length === 12 && sv.log.includes('::error title=Server version::The server still says it is 0badc0de, not this release\'s abcdef01, after 12 tries'), sv.log.trim());
sv = await serverVersion(['{"data":{"ok":true}}']);
ok('…and so does one that names no version', sv.code === 1 && sv.log.includes('says it is no version at all'), sv.log.trim());
await Deno.remove(vdir, { recursive: true });

// ── Builder item 418: the rollback can put back the version that is live (`live`) ──
const WHICH = ROLLBACK.match(/id: which\n[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/)?.[1].replace(/^ {10}/gm, '');
ok('the rollback\'s choice of commit is found', !!WHICH);
const wdir = await Deno.makeTempDir({ prefix: 'rollback-which-test-' });
await Deno.writeTextFile(`${wdir}/which.sh`, WHICH || 'exit 9');
const github = await githubRuns(wdir);
const NEWEST = 'a'.repeat(40), LIVE = 'd'.repeat(40), PRIOR = 'c'.repeat(40), OLDER = 'b'.repeat(40), OTHER_COMMIT = 'e'.repeat(40);
const shipped = (head_sha, at, over = {}) => aRun(at, { head_sha, ...over });
async function which(asked, releases = [], undos = [], world = {}) {
  await github.holds({ runs: { 'deploy.yml': releases, 'rollback.yml': undos }, main: [NEWEST, LIVE, PRIOR, OLDER], ...world });
  await Deno.writeTextFile(`${wdir}/out`, '');
  const { code, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${wdir}/which.sh`], stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${wdir}:${Deno.env.get('PATH')}`, GH_TOKEN: 't', REPO: 'owner/repo', ASKED: asked, GITHUB_OUTPUT: `${wdir}/out` },
  }).output();
  return { code, log: new TextDecoder().decode(stdout), out: (await Deno.readTextFile(`${wdir}/out`)).trim(), calls: github.asked() };
}
let w = await which('abc1234');
ok('a commit given by hand is used as it is, asking GitHub nothing', w.code === 0 && w.out === 'ref=abc1234' && !w.calls.length);
w = await which('live', [shipped(LIVE, '2026-11-22T16:33:00Z')], [aRun('2026-11-20T10:00:00Z')]);
ok('live: the commit the last green release shipped', w.code === 0 && w.out === `ref=${LIVE}` && w.log.includes('live is dddddddd'), w.log.trim());
w = await which('live', [shipped(LIVE, '2026-11-22T16:33:00Z')], [aRun('2026-11-22T17:00:00Z')]);
ok('live, when a rollback went out after that release: refuses and asks for the commit', w.code === 1 && w.log.includes('A rollback went out after the last release') && !w.out);
w = await which('live');
ok('live, with no green release to read: refuses', w.code === 1 && w.log.includes('No green release was found'));
// builder item 509: `before` puts back the release before the last one (a release run again on the same commit isn't it)
w = await which('before', [shipped(LIVE, '2026-12-06T18:30:00Z'), shipped(LIVE, '2026-12-06T16:40:00Z'), shipped(PRIOR, '2026-12-06T15:10:00Z'), shipped(OLDER, '2026-12-06T09:10:00Z')], [aRun('2026-11-30T23:00:00Z')]);
ok('before: the newest green release that shipped another commit', w.code === 0 && w.out === `ref=${PRIOR}` && w.log.includes('before is cccccccc') && w.log.includes('live is dddddddd'), w.log.trim());
w = await which('before', [shipped(LIVE, '2026-12-06T18:30:00Z'), shipped(LIVE, '2026-12-06T16:40:00Z')]);
ok('before, when every green release shipped the same commit: refuses and asks for the commit', w.code === 1 && w.log.includes('No green release before the last one') && !w.out);
w = await which('before', [shipped(LIVE, '2026-12-06T18:30:00Z'), shipped(PRIOR, '2026-12-06T15:10:00Z')], [aRun('2026-12-06T19:00:00Z')]);
ok('before, when a rollback went out after the last release: refuses and asks for the commit', w.code === 1 && w.log.includes('A rollback went out after the last release') && w.log.includes('instead of before') && !w.out);
// `live` and `before` read main's own releases, started by hand, whatever else the list holds
const beside = (from) => Array.from({ length: 40 }, (_, i) => shipped(OTHER_COMMIT, new Date(Date.parse(from) + i * 60000).toISOString(), i % 2 ? { head_branch: 'try-it' } : { event: 'pull_request' }));
const LAST = shipped(LIVE, '2026-12-06T18:30:00Z'), FIRST = shipped(PRIOR, '2026-12-06T15:10:00Z');
w = await which('live', [...beside('2026-12-06T19:00:00Z'), LAST, FIRST]);
ok('live: main\'s own release, under forty newer green runs of another branch or another event', w.code === 0 && w.out === `ref=${LIVE}`, w.log.trim() || w.out);
w = await which('before', [LAST, ...beside('2026-12-06T16:00:00Z'), FIRST]);
ok('before: main\'s own release before that, with forty such runs between the two', w.code === 0 && w.out === `ref=${PRIOR}` && w.log.includes('live is dddddddd'), w.log.trim() || w.out);
// an undo is one that was started by hand, whichever branch it says
const notByHand = beside('2026-12-06T19:00:00Z').map((r) => ({ ...r, event: 'pull_request' }));
w = await which('live', [LAST], notByHand);
ok('…a run of another event isn\'t read as an undo', w.code === 0 && w.out === `ref=${LIVE}`, w.log.trim());
for (const [n, over] of [['main\'s own', {}], ['one that names another branch', { head_branch: 'try-it' }]]) {
  const undos = [...notByHand, aRun('2026-12-06T18:45:00Z', over), aRun('2026-12-06T10:00:00Z')], after = 'A rollback went out after the last release';
  w = await which('live', [LAST, FIRST], undos); const b = await which('before', [LAST, FIRST], undos);
  ok(`…an undo started by hand after the last release, ${n}: live and before both ask for the commit`, w.code === 1 && !w.out && w.log.includes(after) && b.code === 1 && !b.out && b.log.includes(after), `${w.code} ${w.log.trim()} | ${b.code} ${b.log.trim()}`);
}
w = await which('live', [LAST], [], { silent: ['rollback.yml'] });
ok('…when GitHub doesn\'t answer about the undos, it asks for the commit', w.code === 1 && !w.out && w.log.includes('Give the commit instead of live'), w.log.trim() || w.out);
// a rollback starts from main and nowhere else, before anything is read
{
  const first = ROLLBACK.slice(ROLLBACK.indexOf('\n    steps:\n')).split(/\n {6}(?=- )/)[1] || '';
  const body = (first.match(/\n {8}run: \|\n((?: {10}.*(?:\n|$)|\n)+)/)?.[1] || 'exit 9').replace(/^ {10}/gm, ''), holds = [...first.matchAll(/^ {10}(\w+): (\$\{\{ .+ \}\})$/gm)].map((m) => `${m[1]}=${m[2]}`).join();
  const from = async (REF) => { const o = await new Deno.Command('bash', { args: ['-ec', body], stdout: 'piped', stderr: 'null', clearEnv: true, env: { PATH: Deno.env.get('PATH'), REF } }).output(); return `${o.code} ${new TextDecoder().decode(o.stdout).trim()}`.trim(); };
  const said = []; for (const ref of ['refs/heads/try-it', 'refs/tags/main', 'refs/heads/not/main', 'refs/heads/main']) said.push(await from(ref));
  ok('the rollback\'s first step stops a run from another branch or from a tag called main, holding nothing but where it runs', holds === 'REF=${{ github.ref }}' && said.slice(0, 3).every((x) => x === '1 ::error title=Rollback::Run this from main. Nothing was done.') && said[3] === '0', `${holds} | ${said.join(' | ')}`);
}
// and the commit it picks is on main: GitHub is asked how main stands to it
w = await which('live', [LAST, FIRST], [], { main: [LIVE, PRIOR, OLDER] });
ok('live, when that commit is main\'s newest: put back', w.code === 0 && w.out === `ref=${LIVE}` && w.calls.some((c) => c.includes(`/compare/${LIVE}...main`)), w.log.trim());
for (const [n, world] of [['main has gone another way', { elsewhere: { [LIVE]: 'diverged', [PRIOR]: 'diverged' } }], ['main is behind it', { elsewhere: { [LIVE]: 'behind', [PRIOR]: 'behind' } }], ['GitHub doesn\'t know it', {}], ['GitHub doesn\'t answer about it', { main: [NEWEST, LIVE, PRIOR], silent: [`/compare/${LIVE}`, `/compare/${PRIOR}`] }]]) {
  w = await which('live', [LAST, FIRST], [], { main: [NEWEST, OLDER], ...world });
  const b = await which('before', [LAST, FIRST], [], { main: [NEWEST, LIVE, OLDER], ...world });
  ok(`live and before put back a commit that is on main; when ${n}, both ask for the commit instead`, w.code === 1 && !w.out && w.log.includes('::error title=Rollback::No green release was found to put back. Give the commit instead of live.')
    && b.code === 1 && !b.out && /^::error title=Rollback::No green release (before the last one )?was found to put back\. Give the commit instead of before\.$/m.test(b.log), `${w.code} ${w.log.trim()} | ${b.code} ${b.log.trim()}`);
}
w = await which('before', [LAST, FIRST], [], { main: [NEWEST, LIVE, OLDER], elsewhere: { [PRIOR]: 'diverged' } });
ok('before, when only the commit it would put back isn\'t on main: asks for the commit', w.code === 1 && !w.out && w.log.includes('No green release before the last one was found to put back. Give the commit instead of before.'), w.log.trim() || w.out);
w = await which('before', [LAST, FIRST], [], { main: [NEWEST, PRIOR, OLDER], elsewhere: { [LIVE]: 'diverged' } });
ok('before, when the last release\'s own commit isn\'t on main: asks too, since that release says what comes before it', w.code === 1 && !w.out && w.log.includes('Give the commit instead of before'), w.log.trim() || w.out);
ok('the run sheet names before beside live', read('docs/RUN-SHEET.md').includes('`ref` may be `before`'));
ok('the rollback checks out the commit it chose', ROLLBACK.includes('ref: ${{ steps.which.outputs.ref }}') && /ASKED: \$\{\{ github\.event\.inputs\.ref \}\}/.test(ROLLBACK));
await Deno.remove(wdir, { recursive: true });

// ── What a release itself reads from those lists: main's own runs ────────────
{
  const ldir = await Deno.makeTempDir({ prefix: 'release-lists-test-' }), hub = await githubRuns(ldir), out = (b) => new TextDecoder().decode(b);
  const stepOf = (name) => (DEPLOY.match(new RegExp(`- name: ${name}\\n[\\s\\S]*?run: \\|\\n((?: {10}.*\\n|\\n)+)`))?.[1] || 'exit 9').replace(/^ {10}/gm, '');
  const runs = async (body, env, cwd = ldir) => {
    await Deno.writeTextFile(`${ldir}/step.sh`, body); await Deno.writeTextFile(`${ldir}/summary`, '');
    const o = await new Deno.Command('bash', { args: ['-e', `${ldir}/step.sh`], cwd, stdout: 'piped', stderr: 'null', clearEnv: true,
      env: { PATH: `${ldir}:${Deno.env.get('PATH')}`, HOME: ldir, GIT_CONFIG_NOSYSTEM: '1', GH_TOKEN: 't', REPO: 'owner/repo', GITHUB_STEP_SUMMARY: `${ldir}/summary`, ...env } }).output();
    return { code: o.code, log: out(o.stdout), summary: Deno.readTextFileSync(`${ldir}/summary`) };
  };
  // the cost line counts today's releases. GitHub's `date` can read a day out of a time and a Mac's can't, so this one answers for both
  const day = `${ldir}/date`; await Deno.writeTextFile(day, '#!/bin/bash\n[ "$1" != -d ] || { echo "${2:0:10}"; exit 0; }\necho 2026-12-22\n'); await Deno.chmod(day, 0o755);
  await hub.holds({ runs: { 'deploy.yml': [aRun('2026-12-22T17:00:00Z', { id: 900, status: 'in_progress', conclusion: null }), aRun('2026-12-22T16:00:00Z', { head_branch: 'try-it' }), aRun('2026-12-22T15:00:00Z', { event: 'pull_request' }), aRun('2026-12-22T14:00:00Z'), aRun('2026-12-22T13:00:00Z', { conclusion: 'failure' }), aRun('2026-12-21T14:00:00Z')] } });
  let l = await runs(stepOf('Releases today and their hosting credits'), { RUN_ID: '900', CREDITS_PER_RELEASE: '15' });
  ok('the cost line counts main\'s own releases today: the one before this and this one', l.code === 0 && l.log.includes('Release 2 today (2026-12-22, Pacific): about 30 hosting credits') && !l.log.includes('::warning') && l.summary.includes('Release 2 today'), l.log.trim());
  await Deno.remove(day);   // the real clock from here on
  // what a release carries is counted from main's own last release
  const repo = `${ldir}/repo`; await Deno.mkdir(repo);
  const git = async (...args) => out((await new Deno.Command('git', { args: ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], cwd: repo, stdout: 'piped', stderr: 'null', clearEnv: true, env: { PATH: Deno.env.get('PATH'), HOME: ldir, GIT_CONFIG_NOSYSTEM: '1' } }).output()).stdout).trim();
  await git('init', '--quiet'); const commits = [];
  for (const m of ['one', 'two', 'three', 'four']) { await git('commit', '--quiet', '--allow-empty', '-m', m); commits.push(await git('rev-parse', 'HEAD')); }
  await hub.holds({ runs: { 'deploy.yml': [aRun('2026-12-22T16:00:00Z', { head_sha: commits[2], head_branch: 'try-it' }), aRun('2026-12-22T15:00:00Z', { head_sha: commits[1], event: 'pull_request' }), aRun('2026-12-22T14:00:00Z', { head_sha: commits[0] })] } });
  l = await runs(stepOf('What this release carries'), { SHA: commits[3] }, repo);
  ok('the summary counts the commits since main\'s own last release', l.code === 0 && l.summary.includes(`This release: ${commits[3].slice(0, 8)}, 3 commit(s) since the last release (${commits[0].slice(0, 8)})`) && ['four', 'three', 'two'].every((m) => l.summary.includes(`- ${m}\n`)), l.summary.trim());
  // the browser gate, before this commit's own browser run has started a check: is that run waiting its turn, or replaced?
  const turnOf = async (...list) => {
    await hub.holds({ runs: { 'e2e.yml': list.map((r, i) => aRun(`2026-12-22T1${i}:00:00Z`, { head_sha: 'abc123', ...r })) }, answers: { '/check-runs': { check_runs: [] }, '/actions/artifacts': { artifacts: [] }, '/git/commits/': { tree: { sha: 'f'.repeat(40) } } } });
    return (await runs(GATE || 'exit 9', { SHA: 'abc123', POLL_SECONDS: '0', START_MINUTES: '0', WAIT_MINUTES: '0' })).log;
  };
  const waiting = { status: 'queued', conclusion: null }, cancelled = { conclusion: 'cancelled' }, aside = [{ head_branch: 'try-it' }, { event: 'pull_request' }];
  for (const event of ['push', 'schedule', 'workflow_dispatch']) ok(`main's own browser run on this commit counts, started by ${event}`, (await turnOf({ event, ...waiting })).includes('waiting its turn') && (await turnOf({ event, ...cancelled })).includes('A newer merge replaced'));
  for (const what of [waiting, cancelled]) { const log = await turnOf(...aside.map((a) => ({ ...a, ...what }))); ok(`…another branch's or another event's ${what.conclusion || what.status} run on the same commit isn't it`, log.includes('No browser check started on this commit') && !/waiting its turn|replaced/.test(log), log.trim()); }
  const log = await turnOf({ event: 'push', ...waiting }, { event: 'pull_request', ...cancelled }); ok('…and doesn\'t hide it', log.includes('waiting its turn') && !log.includes('replaced'), log.trim());
  await Deno.remove(ldir, { recursive: true });
}

// ── Every function, deployed and rolled back ─────────────────────────────────
const FUNCTIONS = new URL('supabase/functions/', ROOT);
const hasIndex = (name) => { try { return Deno.statSync(new URL(`${name}/index.ts`, FUNCTIONS)).isFile; } catch { return false; } };
const functions = [...Deno.readDirSync(FUNCTIONS)].filter((f) => f.isDirectory && hasIndex(f.name)).map((f) => f.name).sort();
ok('the folder listing finds the functions', functions.includes('presence') && functions.length >= 8, functions.join());
const deployed = (job) => new Set([...(JOBS[job] || '').matchAll(/functions deploy ([\w-]+) /g)].map((m) => m[1]));
const rolledBack = new Set((ROLLBACK.match(/for fn in ([\w -]+); do/)?.[1] || '').trim().split(/\s+/));
for (const name of functions) {
  ok(`production deploys ${name}`, deployed('deploy-production').has(name));
  ok(`rollback puts back ${name}`, rolledBack.has(name));
}
ok('rollback skips a function its ref doesn\'t have, and says so', ROLLBACK.includes('if [ ! -f "supabase/functions/$fn/index.ts" ]') && ROLLBACK.includes('::warning title=Not rolled back::'));
// The Free Tools smoke test deploy.yml runs after a deploy, line for line.
const freeTools = (wf) => wf.match(/- name: Smoke test — Free Tools functions answer and gate\n[\s\S]*?run: \|\n((?: {10}.*\n)+)/)?.[1].replace(/\$\{\{ secrets\.SUPABASE_PROJECT_REF_PROD \}\}|\$PROJECT_REF/g, 'REF');
ok('rollback smoke-tests the Free Tools exactly as a deploy does', !!freeTools(ROLLBACK) && freeTools(ROLLBACK) === freeTools(DEPLOY.slice(DEPLOY.indexOf('  deploy-production:'))));
ok('rollback checks presence still refuses a signed-out caller', ROLLBACK.includes('"$base/presence/connections"'));

// ── Builder item 754: an undo stamps the server with the commit it puts back, before redeploying it ──
ok('rollback stamps the server with the commit it put back, before it redeploys (was: the server said "dev")',
  ROLLBACK.indexOf('- name: Stamp the server with the commit put back') > ROLLBACK.indexOf('uses: actions/checkout')
  && ROLLBACK.indexOf('- name: Stamp the server with the commit put back') < ROLLBACK.indexOf('- name: Redeploy functions at the target ref')
  && ROLLBACK.includes(`sed -i "s/^export const BUILD = 'dev';$/export const BUILD = '\${sha:0:8}';/" "$f"`));
// Builder item 658: both steps run for real, on this repository's own stamp file in a commit of its own, so an undo
// leaves /status saying the same thing a release of that commit would.
{
  const F = 'supabase/functions/presence/lib/build_stamp.ts', real = read(F), gdir = await Deno.makeTempDir({ prefix: 'stamp-test-' });
  const stampOf = (wf, name) => (wf.match(new RegExp(`- name: ${name}\\n[\\s\\S]*?run: \\|\\n((?: {10}.*\\n|\\n)+)`))?.[1] || 'exit 9').replace(/^ {10}/gm, '');
  // a Mac's sed wants a word after -i, GitHub's doesn't
  await Deno.mkdir(`${gdir}/bin`);
  if (Deno.build.os === 'darwin') { await Deno.writeTextFile(`${gdir}/bin/sed`, `#!/bin/bash\n[ "$1" = -i ] && { shift; exec /usr/bin/sed -i '' "$@"; }\nexec /usr/bin/sed "$@"\n`); await Deno.chmod(`${gdir}/bin/sed`, 0o755); }
  const PATH = `${gdir}/bin:${Deno.env.get('PATH')}`;
  const sh = async (cwd, cmd, args, env = {}) => { const o = await new Deno.Command(cmd, { args, cwd, stdout: 'piped', stderr: 'piped', clearEnv: true, env: { PATH, HOME: gdir, GIT_CONFIG_NOSYSTEM: '1', ...env } }).output(); return { code: o.code, out: new TextDecoder().decode(o.stdout) }; };
  const put = async (name, body) => {   // a repository whose one commit holds the stamp file as given (null: none, as before item 564)
    const at = `${gdir}/${name}`; await Deno.mkdir(`${at}/${F}`.replace(/\/[^/]*$/, ''), { recursive: true });
    await Deno.writeTextFile(`${at}/README`, 'x'); if (body !== null) await Deno.writeTextFile(`${at}/${F}`, body);
    await sh(at, 'git', ['init', '--quiet']); await sh(at, 'git', ['add', '.']); await sh(at, 'git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '--quiet', '-m', 'one']);
    return { at, sha: (await sh(at, 'git', ['rev-parse', 'HEAD'])).out.trim() };
  };
  const undo = await put('undo', real), r = await sh(undo.at, 'bash', ['-e', '-c', stampOf(ROLLBACK, 'Stamp the server with the commit put back')]);
  const undone = Deno.readTextFileSync(`${undo.at}/${F}`);
  const rel = await put('release', real), d = await sh(rel.at, 'bash', ['-e', '-c', stampOf(DEPLOY, 'Stamp the server with this commit')], { SHA: undo.sha });
  ok('an undo writes the commit it put back into the server, and says so', r.code === 0 && undone.includes(`export const BUILD = '${undo.sha.slice(0, 8)}';`) && !undone.includes("BUILD = 'dev'") && r.out.includes(`stamped as ${undo.sha.slice(0, 8)}`), r.out.trim());
  ok('…exactly as a release of that commit would', d.code === 0 && Deno.readTextFileSync(`${rel.at}/${F}`) === undone);
  const old = await put('old', null), o = await sh(old.at, 'bash', ['-e', '-c', stampOf(ROLLBACK, 'Stamp the server with the commit put back')]);
  ok('…and an undo to a commit from before the stamp still goes, with a warning', o.code === 0 && o.out.includes('::warning title=Build stamp::'), o.out.trim());
  await Deno.remove(gdir, { recursive: true });
}

// ── Builder item 756: after a release and an undo, the Stripe webhook and the report unlock ──
// answer a read with 405 (they take posts alone). Only reads: nothing is posted to a live function
// from a release (the coordinator's review of PR 701: a post could raise an alarm or a notice).
// Three tries, 5 seconds apart, so a cold start can't fail a release. The step runs here with a
// stand-in curl, for each way the functions could answer.
const payStep = (wf) => wf.match(/- name: Smoke test — the Stripe webhook and the report unlock answer\n {8}env:\n {10}PROJECT_REF: .*\n {8}run: \|\n((?: {10}.*\n)+)/)?.[1];
ok('deploy and rollback both ask the Stripe webhook and the report unlock, line for line', !!payStep(DEPLOY) && payStep(DEPLOY) === payStep(ROLLBACK));
ok('…after the Free Tools check in each', DEPLOY.indexOf('the report unlock answer\n') > DEPLOY.indexOf('Free Tools smoke passed') && ROLLBACK.indexOf('the report unlock answer\n') > ROLLBACK.indexOf('Free Tools smoke passed'));
ok('…with reads only: nothing is posted to a live function from a release', !!payStep(DEPLOY) && !/-X POST|-d /.test(payStep(DEPLOY)));
{
  const pdir = await Deno.makeTempDir({ prefix: 'pay-smoke-test-' });
  await Deno.writeTextFile(`${pdir}/step.sh`, (payStep(DEPLOY) || 'exit 9').replace(/^ {10}/gm, ''));
  // the stand-in answers each function from ${pdir}/answers, "<function> <code>,<code>,…", one code per
  // try in turn (the last one again after that); DOWN is a connection that fails
  await Deno.writeTextFile(`${pdir}/curl`, `#!/bin/bash
m=GET; url=""
while [ $# -gt 0 ]; do case "$1" in -X) m="$2"; shift ;; -o|-w|--max-time|-H|-d) shift ;; -*) ;; *) url="$1" ;; esac; shift; done
fn=\${url##*/}; echo "$m $fn" >> "${pdir}/calls"
n=$(grep -c " $fn$" "${pdir}/calls")
codes=$(awk -v f="$fn" '$1==f {print $2}' "${pdir}/answers")
code=$(echo "$codes" | tr ',' '\n' | sed -n "\${n}p"); [ -z "$code" ] && code=$(echo "$codes" | tr ',' '\n' | tail -n 1)
[ "$code" = DOWN ] && { printf '000'; exit 7; }
printf '%s' "\${code:-500}"
`);
  await Deno.chmod(`${pdir}/curl`, 0o755);
  const run = async (answers) => {
    await Deno.writeTextFile(`${pdir}/answers`, answers.join('\n') + '\n');
    await Deno.remove(`${pdir}/calls`).catch(() => {});
    const { code, stdout } = await new Deno.Command('bash', { args: ['-e', `${pdir}/step.sh`], stdout: 'piped', stderr: 'null', clearEnv: true, env: { PATH: `${pdir}:${Deno.env.get('PATH')}`, PROJECT_REF: 'prodref', SMOKE_PAUSE_SECONDS: '0' } }).output();
    return { code, log: new TextDecoder().decode(stdout), calls: (await Deno.readTextFile(`${pdir}/calls`).catch(() => '')).trim().split('\n').filter(Boolean) };
  };
  let r = await run(['stripe-webhook 405', 'unlock-report 405']);
  ok('both up: passed, one read each and no post', r.code === 0 && r.calls.join() === 'GET stripe-webhook,GET unlock-report' && r.log.includes('report unlock smoke passed'), r.log.trim());
  r = await run(['stripe-webhook 503,405', 'unlock-report 405']);
  ok('a webhook starting cold (503, then 405) passes on its second try', r.code === 0 && r.calls.filter((c) => c.endsWith('stripe-webhook')).length === 2 && r.log.includes('Not yet: stripe-webhook answered 503'), r.log.trim());
  r = await run(['stripe-webhook 503', 'unlock-report 405']);
  ok('a webhook that doesn\'t answer in three tries fails the step, and says which', r.code === 1 && r.calls.filter((c) => c.endsWith('stripe-webhook')).length === 3 && /stripe-webhook expected 405 for a read, got 503 after 3 tries/.test(r.log), r.log.trim());
  r = await run(['stripe-webhook 405', 'unlock-report DOWN']);
  ok('an unlock that doesn\'t answer at all fails the step (got 000)', r.code === 1 && /unlock-report expected 405 for a read, got 000 after 3 tries/.test(r.log), r.log.trim());
  ok('…and no try ever posts', !r.calls.some((c) => c.startsWith('POST')));
  await Deno.remove(pdir, { recursive: true });
}

// ── The free tools' pages after a release: each address gets 7 tries over 90 seconds ──
// Nov 23 2026, 10:41 UTC: the first release that published its own pages went red here, the
// report page still answering from the old copy at Netlify's edge; by hand it passed minutes
// later. The real step runs here against a stand-in curl, so no network.
const PAGES_STEP = DEPLOY.match(/- name: Smoke test — Free Tools pages on the static host\n {8}run: \|\n((?: {10}.*\n)+)/)?.[1] || '';
ok('the static-host smoke step is found', PAGES_STEP.includes('page "report page smoke FAILED"'));
ok('…and gives each address 7 tries, 15 seconds apart: 90 seconds', /tries="\$\{SMOKE_TRIES:-7\}"; pause="\$\{SMOKE_PAUSE_SECONDS:-15\}"/.test(PAGES_STEP));
const sdir = await Deno.makeTempDir({ prefix: 'pages-smoke-test-' });
await Deno.writeTextFile(`${sdir}/step.sh`, PAGES_STEP);
await Deno.writeTextFile(`${sdir}/curl`, `#!/bin/bash
out=""; url=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift ;; -w|--max-time) shift ;; -*) ;; *) url="$1" ;; esac; shift; done
echo "$url" >> "${sdir}/calls"
n=$(( $(cat "${sdir}/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "${sdir}/n"
line=$(sed -n "\${n}p" "${sdir}/answers"); [ -z "$line" ] && line=$(tail -n 1 "${sdir}/answers")
[ "$line" = DOWN ] && exit 7
code=\${line%% *}; body=\${line#* }
printf '%s' "$body" > "$out"
printf '%s' "$code"
`);
await Deno.chmod(`${sdir}/curl`, 0o755);
async function smoke(answers, env = {}) {
  await Deno.writeTextFile(`${sdir}/answers`, answers.join('\n') + '\n');
  for (const f of ['n', 'calls']) await Deno.remove(`${sdir}/${f}`).catch(() => {});
  const { code, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${sdir}/step.sh`], stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${sdir}:${Deno.env.get('PATH')}`, TMPDIR: sdir, SMOKE_PAUSE_SECONDS: '0', ...env },
  }).output();
  const calls = (await Deno.readTextFile(`${sdir}/calls`).catch(() => '')).trim().split('\n').filter(Boolean);
  return { code, log: new TextDecoder().decode(stdout), calls };
}
const FORM = '200 <form id="srForm"></form>', LOADER = '200 https://challenges.cloudflare.com/turnstile/v0/api.js', REPORT = '200 <main id="trReport"></main>', OLD = '200 <main>an older copy</main>';
// Builder item 461: privacy and the AI disclaimer, each with the files it names (in the order the
// step asks for them: sorted, once each), then each of those files from the tools host
const PRIVACY = '200 <link rel="stylesheet" href="/v/aaa111/brand.css"><link rel="stylesheet" href="/v/bbb222/public-frame.css"><script src="/v/ccc333/public-frame.js" defer></script><h1>Privacy policy</h1><a href="/v/bbb222/public-frame.css">again</a>';
const DISCLAIMER = '200 <link rel="stylesheet" href="/v/aaa111/brand.css"><link rel="stylesheet" href="/v/ddd444/styles.css"><script src="/v/eee555/nav.js"></script><script src="/v/fff666/analytics.js"></script><h1 class="reveal">AI disclaimer</h1>';
const FILE = '200 body{}', TOOLS = 'https://tools.davisdigitalstudio.com';
const LEGAL = [PRIVACY, FILE, FILE, FILE, DISCLAIMER, FILE, FILE, FILE, FILE];
let sm = await smoke([FORM, LOADER, FORM, REPORT, ...LEGAL]);
ok('every page and file answers on the first try: passed, one call each', sm.code === 0 && sm.calls.length === 13 && sm.log.includes('Free Tools pages smoke passed'), sm.log.trim());
const LEGAL_CALLS = [
  `${TOOLS}/privacy`, `${TOOLS}/v/aaa111/brand.css`, `${TOOLS}/v/bbb222/public-frame.css`, `${TOOLS}/v/ccc333/public-frame.js`,
  `${TOOLS}/ai-disclaimer`, `${TOOLS}/v/aaa111/brand.css`, `${TOOLS}/v/ddd444/styles.css`, `${TOOLS}/v/eee555/nav.js`, `${TOOLS}/v/fff666/analytics.js`];
ok('…privacy and the AI disclaimer come after the report, each followed by every style sheet and script it names, from the tools host',
  JSON.stringify(sm.calls.slice(4)) === JSON.stringify(LEGAL_CALLS), sm.calls.slice(4).join(' '));
sm = await smoke([FORM, LOADER, FORM, OLD, OLD, REPORT, ...LEGAL]);
ok('the report page is the old copy for two tries, then right: passed on its third try',
  sm.code === 0 && sm.calls.length === 15 && sm.calls.slice(3, 6).every((u) => u.endsWith('/report/00000000-0000-4000-8000-000000000000')) && sm.log.includes('Not yet'), sm.log.trim());
sm = await smoke([FORM, 'DOWN', LOADER, FORM, REPORT, ...LEGAL]);
ok('a network failure counts as not yet, and is tried again', sm.code === 0 && sm.calls.length === 14 && sm.log.includes('(HTTP 000)'), sm.log.trim());
sm = await smoke([FORM, LOADER, FORM, REPORT, PRIVACY, FILE, '301 Moved']);
ok('item 461: a file the privacy page names that forwards to another host fails the release, naming the file',
  sm.code === 1 && sm.calls.length === 13 && sm.log.includes("privacy page smoke FAILED: /v/bbb222/public-frame.css doesn't answer from the tools host (HTTP 301, after 7 tries)"), sm.log.trim());
sm = await smoke([FORM, LOADER, FORM, REPORT, PRIVACY, FILE, FILE, FILE, '200 <h1>Something else</h1>']);
ok('…and an AI disclaimer page that isn’t the page fails the same way',
  sm.code === 1 && sm.calls.length === 15 && sm.log.includes('AI disclaimer page smoke FAILED (HTTP 200, after 7 tries)'), sm.log.trim());
sm = await smoke([FORM, LOADER, FORM, REPORT, '200 <h1>Privacy policy</h1>']);
ok('…and so does a privacy page that names no style sheet or script', sm.code === 1 && sm.calls.length === 5 && sm.log.includes('privacy page smoke FAILED (it names no style sheet or script)'), sm.log.trim());
sm = await smoke([FORM, LOADER, FORM, OLD]);
ok('still wrong after 7 tries: the release fails, saying which page, what it answered and how many tries',
  sm.code === 1 && sm.calls.length === 10 && sm.log.includes('report page smoke FAILED (HTTP 200, after 7 tries)'), sm.log.trim());
sm = await smoke(['404 Not Found']);
ok('a page that answers 404 fails the same way, and the first page that fails stops the step',
  sm.code === 1 && sm.calls.length === 7 && sm.log.includes('site-review page smoke FAILED (no form) (HTTP 404, after 7 tries)'), sm.log.trim());
ok('the step leaves no answer file behind', [...Deno.readDirSync(sdir)].every((e) => !e.name.startsWith('tmp.')));
await Deno.remove(sdir, { recursive: true });

const passedN = results.filter((x) => x.p).length;
console.log(`\n════ DEPLOY GATE: ${passedN}/${results.length} ${passedN === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passedN !== results.length) Deno.exit(1);
