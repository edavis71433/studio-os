// ── deploy.yml and rollback.yml: what has to pass before production changes ──
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/deploy_gate_test.mjs
// Holds three things in place, each one broken before Nov 8 2026:
// - a production deploy runs ci.yml itself, not a weaker copy of it, and (item 212, Nov 12)
//   the walls-between-studios check, isolation.yml, and nothing deploys unless it passed;
// - it waits for the browser check on the commit it deploys, and stops unless it
//   passed (the real step runs here against a stand-in `gh`, so no network);
// - deploy and rollback both cover every function, and rollback smoke-tests the Free Tools.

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
ok('production waits for the gate, the browser check, the walls between studios and the database changes', /^ {4}needs: \[test, browser-gate, isolation, ledger-gate\]$/m.test(JOBS['deploy-production'] || ''));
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
ok('the browser gate may read checks and Actions runs, and nothing else', /^ {4}permissions:\n {6}checks: read\n {6}actions: read\n(?! {6})/m.test(JOBS['browser-gate'] || ''));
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
await Deno.writeTextFile(`${dir}/gh`, `#!/bin/bash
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
ok('…and an urgent release still needs the fast checks, the walls between studios and the database changes', /^ {4}needs: \[test, browser-gate, isolation, ledger-gate\]$/m.test(JOBS['deploy-production'] || '') && !/urgent/.test((JOBS.test || '') + (JOBS.isolation || '') + (JOBS['ledger-gate'] || '')));
const flaky = await gate(['FAIL', 'FAIL', 'completed success']);
ok('a failed read of the checks is tried again', flaky.code === 0 && flaky.calls.length === 3 && flaky.log.includes("Couldn't read the checks"));
const forever = await gate(['in_progress '], { WAIT_MINUTES: '0' });
ok('a browser check that never finishes stops the deploy in the end', forever.code === 1 && forever.log.includes("hadn't passed after 0 minutes"));

// The filter the step hands to gh, run by jq on made-up answers.
const FILTER = GATE?.match(/--jq '([^']+)'/)?.[1];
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
  const TURN = [...(GATE || '').matchAll(/--jq '([^']+)'/g)][1]?.[1];
  const jqTurn = async (body) => {
    const p = new Deno.Command('jq', { args: ['-r', TURN || '.'], stdin: 'piped', stdout: 'piped', stderr: 'piped' }).spawn();
    const w = p.stdin.getWriter(); await w.write(new TextEncoder().encode(JSON.stringify(body))); await w.close();
    const { code, stdout } = await p.output();
    return code === 0 ? new TextDecoder().decode(stdout).trim() : `jq exit ${code}`;
  };
  const wr = (status, conclusion = null) => ({ status, conclusion });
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
  ok('a device job from another app doesn\'t count', await jq({ check_runs: [run({ name: 'browser on tablet', app: { slug: 'someone-else' } })] }) === '');
  // Builder item 419: each device runs in parts, one machine each ("browser on mobile (2 of 3)").
  ok('a part of a device running means the check is under way', await jq({ check_runs: [run({ name: 'scope' }), run({ name: 'browser on mobile (2 of 3)', status: 'in_progress', conclusion: null })] }) === 'devices');
  ok('…and once the browser job exists it decides, whatever any part says', await jq({ check_runs: [run({ name: 'browser on tablet (3 of 3)', conclusion: 'failure' }), run({ name: 'browser on mobile (1 of 3)' }), run({ conclusion: 'failure' })] }) === 'completed failure');
}
await Deno.remove(dir, { recursive: true });

// ── Builder item 420: the database changes this commit needs are on production ───
// The real step, in a folder holding made-up migrations, with a stand-in curl that answers
// the way Supabase's API does. No network.
ok('the database check runs for every production deploy, with the deploy token and nothing more', /^ {4}if: github\.event_name == 'workflow_dispatch'$/m.test(JOBS['ledger-gate'] || '')
  && /^ {4}permissions:\n {6}contents: read\n(?! {6})/m.test(JOBS['ledger-gate'] || '')
  && (JOBS['ledger-gate'] || '').includes('SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}') && !/secrets\.(?!SUPABASE_ACCESS_TOKEN|SUPABASE_PROJECT_REF_PROD)/.test(JOBS['ledger-gate'] || ''));
ok('…and a rollback doesn\'t ask it (an older version runs on a newer database)', !/presence_change_ledger|ledger-gate/.test(ROLLBACK));
const LEDGER = DEPLOY.match(/id: ledger-gate\n[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/)?.[1].replace(/^ {10}/gm, '');
ok('the database check step is found', !!LEDGER);
const ldir = await Deno.makeTempDir({ prefix: 'ledger-gate-test-' });
await Deno.writeTextFile(`${ldir}/gate.sh`, LEDGER || 'exit 9');
await Deno.writeTextFile(`${ldir}/curl`, `#!/bin/bash
echo "$*" >> "${ldir}/calls"
out=""; while [ $# -gt 0 ]; do [ "$1" = -o ] && { out="$2"; shift; }; shift; done
cat > /dev/null
cp "${ldir}/body" "$out"
cat "${ldir}/code"
`);
await Deno.chmod(`${ldir}/curl`, 0o755);
async function ledgerGate(newest, code, body) {
  const work = await Deno.makeTempDir({ dir: ldir });
  await Deno.mkdir(`${work}/supabase/migrations`, { recursive: true });
  for (const f of ['0000_baseline.sql', '0247_health_counts.sql', `${newest}_newest.sql`, 'README.md']) await Deno.writeTextFile(`${work}/supabase/migrations/${f}`, '-- x\n');
  await Deno.writeTextFile(`${ldir}/body`, body);
  await Deno.writeTextFile(`${ldir}/code`, code);
  await Deno.remove(`${ldir}/calls`).catch(() => {});
  const { code: exit, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${ldir}/gate.sh`], cwd: work, stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${ldir}:${Deno.env.get('PATH')}`, SUPABASE_ACCESS_TOKEN: 'sbp_fake', PROJECT_REF: 'prodref' },
  }).output();
  const calls = await Deno.readTextFile(`${ldir}/calls`).catch(() => '');
  return { exit, log: new TextDecoder().decode(stdout), calls: calls.trim().split('\n').filter(Boolean) };
}
let lg = await ledgerGate('0261', '201', '[{"newest":261,"has":true}]');
ok('production has the newest change: the release goes', lg.exit === 0 && lg.log.includes('Production has database change 0261'), lg.log.trim());
ok('…asked once, of Supabase\'s API for production, with the deploy token', lg.calls.length === 1 && lg.calls[0].includes('https://api.supabase.com/v1/projects/prodref/database/query') && lg.calls[0].includes('Authorization: Bearer sbp_fake'), lg.calls[0]);
lg = await ledgerGate('0262', '201', '[{"newest":261,"has":false}]');
ok('production is a change behind: no release, and it says which packs to run', lg.exit === 1 && lg.log.includes('::error title=Database changes::This release needs database change 0262, and production\'s newest is 0261. Run the apply packs after 0261 in order'), lg.log.trim());
lg = await ledgerGate('0262', '201', '[{"newest":263,"has":false}]');
ok('a ledger without the change, even with newer ones, stops the release', lg.exit === 1);
lg = await ledgerGate('0261', '400', '{"message":"Failed to run sql query: ERROR:  42P01: relation \\"public.presence_change_ledger\\" does not exist"}');
ok('no ledger on production yet: no release, and it says to run APPLY-0260 first', lg.exit === 1 && lg.log.includes('Production has no change ledger yet') && lg.log.includes('APPLY-0260-prod.sql'), lg.log.trim());
lg = await ledgerGate('0261', '503', 'Service Unavailable');
ok('Supabase\'s API not answering: no release, and it says so', lg.exit === 1 && lg.log.includes('Couldn\'t read which database changes production has (Supabase\'s API answered HTTP 503)'));
lg = await ledgerGate('0261', '201', '{"unexpected":true}');
ok('an answer it can\'t read: no release', lg.exit === 1 && lg.log.includes('couldn\'t be read'));
lg = await ledgerGate('0259', '201', '[]');
ok('a commit whose newest change is from before the ledger asks nothing', lg.exit === 0 && lg.calls.length === 0 && lg.log.includes('from before the ledger'));
ok('the answer\'s body never reaches the log', !lg.log.includes('unexpected'));
await Deno.remove(ldir, { recursive: true });

// ── Builder item 418: the rollback can put back the version that is live (`live`) ──
const WHICH = ROLLBACK.match(/id: which\n[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/)?.[1].replace(/^ {10}/gm, '');
ok('the rollback\'s choice of commit is found', !!WHICH);
const wdir = await Deno.makeTempDir({ prefix: 'rollback-which-test-' });
await Deno.writeTextFile(`${wdir}/which.sh`, WHICH || 'exit 9');
await Deno.writeTextFile(`${wdir}/gh`, `#!/bin/bash
echo "$*" >> "${wdir}/calls"
case "$*" in *deploy.yml/runs*) cat "${wdir}/release" ;; *rollback.yml/runs*) cat "${wdir}/undone" ;; esac
`);
await Deno.chmod(`${wdir}/gh`, 0o755);
async function which(asked, release, undone) {
  await Deno.writeTextFile(`${wdir}/release`, release); await Deno.writeTextFile(`${wdir}/undone`, undone);
  await Deno.writeTextFile(`${wdir}/out`, ''); await Deno.remove(`${wdir}/calls`).catch(() => {});
  const { code, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${wdir}/which.sh`], stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${wdir}:${Deno.env.get('PATH')}`, GH_TOKEN: 't', REPO: 'owner/repo', ASKED: asked, GITHUB_OUTPUT: `${wdir}/out` },
  }).output();
  return { code, log: new TextDecoder().decode(stdout), out: (await Deno.readTextFile(`${wdir}/out`)).trim(), calls: (await Deno.readTextFile(`${wdir}/calls`).catch(() => '')).trim() };
}
const LIVE = 'd'.repeat(40);
let w = await which('abc1234', '', '');
ok('a commit given by hand is used as it is, asking GitHub nothing', w.code === 0 && w.out === 'ref=abc1234' && !w.calls);
w = await which('live', `${LIVE} 2026-11-22T16:33:00Z`, '2026-11-20T10:00:00Z');
ok('live: the commit the last green release shipped', w.code === 0 && w.out === `ref=${LIVE}` && w.log.includes('live is dddddddd'), w.log.trim());
w = await which('live', `${LIVE} 2026-11-22T16:33:00Z`, '2026-11-22T17:00:00Z');
ok('live, when a rollback went out after that release: refuses and asks for the commit', w.code === 1 && w.log.includes('A rollback went out after the last release') && !w.out);
w = await which('live', ' ', '');
ok('live, with no green release to read: refuses', w.code === 1 && w.log.includes('No green release was found'));
// builder item 509: `before` puts back the release before the last one (a release run again on the same commit isn't it)
const PRIOR = 'c'.repeat(40), OLDER = 'b'.repeat(40);
w = await which('before', `${LIVE} 2026-12-06T18:30:00Z\n${LIVE} 2026-12-06T16:40:00Z\n${PRIOR} 2026-12-06T15:10:00Z\n${OLDER} 2026-12-06T09:10:00Z`, '2026-11-30T23:00:00Z');
ok('before: the newest green release that shipped another commit', w.code === 0 && w.out === `ref=${PRIOR}` && w.log.includes('before is cccccccc') && w.log.includes('live is dddddddd'), w.log.trim());
w = await which('before', `${LIVE} 2026-12-06T18:30:00Z\n${LIVE} 2026-12-06T16:40:00Z`, '');
ok('before, when every green release shipped the same commit: refuses and asks for the commit', w.code === 1 && w.log.includes('No green release before the last one') && !w.out);
w = await which('before', `${LIVE} 2026-12-06T18:30:00Z\n${PRIOR} 2026-12-06T15:10:00Z`, '2026-12-06T19:00:00Z');
ok('before, when a rollback went out after the last release: refuses and asks for the commit', w.code === 1 && w.log.includes('A rollback went out after the last release') && w.log.includes('instead of before') && !w.out);
ok('the run sheet names before beside live', read('docs/RUN-SHEET.md').includes('`ref` may be `before`'));
ok('the rollback checks out the commit it chose', ROLLBACK.includes('ref: ${{ steps.which.outputs.ref }}') && /ASKED: \$\{\{ github\.event\.inputs\.ref \}\}/.test(ROLLBACK));
await Deno.remove(wdir, { recursive: true });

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
