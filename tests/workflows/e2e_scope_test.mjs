// ── e2e.yml: can `browser` be a required check, and does it skip only safely? ─
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/e2e_scope_test.mjs
// Runs the workflow's real decision step (bash -e, only that step's env) inside
// real shallow clones, checked out the way GitHub checks them out. No network.
// A wrong skip reads as a green check with nothing tested, so every case that
// must run the suite is pinned here. It lives outside the browser suite because
// a broken gate must not be what decides whether its own test runs.
// It also runs the `browser` job's verdict step, the device step's choice of tests
// and the summary script, each with made-up inputs, and reads the nightly strict run.

const ROOT = new URL('../../', import.meta.url);
const WORKFLOW = Deno.readTextFileSync(new URL('.github/workflows/e2e.yml', ROOT));

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };

// A step's script: the block under `run: |` in the step that carries `marker`.
const script = (marker) => WORKFLOW.match(new RegExp(`${marker}\\n[\\s\\S]*?run: \\|\\n((?: {10}.*\\n|\\n)+)`))?.[1].replace(/^ {10}/gm, '');
const SCOPE = script('id: scope');
// Each job's lines, by name, and a job's steps.
const JOBS = Object.fromEntries([...WORKFLOW.slice(WORKFLOW.indexOf('\njobs:\n')).matchAll(/^ {2}([\w-]+):\n((?:(?: {4}.*)?\n)*)/gm)].map((m) => [m[1], m[2]]));
const stepsOf = (job) => (job || '').slice((job || '').indexOf('    steps:')).split(/^ {6}- /m).slice(1);
const STEPS = stepsOf(JOBS.scope);
const DEVICE_STEPS = stepsOf(JOBS.devices);

const text = new TextDecoder();
async function sh(cwd, cmd, ...args) {
  const { code, stdout, stderr } = await new Deno.Command(cmd, { args, cwd, stdout: 'piped', stderr: 'piped' }).output();
  if (code !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${text.decode(stderr)}`);
  return text.decode(stdout).trim();
}

const dir = await Deno.makeTempDir({ prefix: 'e2e-scope-test-' });
const origin = `${dir}/origin`;
const git = (...args) => sh(origin, 'git', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args);

async function write(path, body) {
  await Deno.mkdir(`${origin}/${path}`.replace(/\/[^/]*$/, ''), { recursive: true });
  await Deno.writeTextFile(`${origin}/${path}`, body);
}

// One file of each kind, so a case can edit, delete or move any of them.
const TREE = ['index.html', '_redirects', 'docs/plan.md', 'README.md'];
await Deno.mkdir(origin);
await git('init', '--quiet', '-b', 'main');
await git('config', 'uploadpack.allowAnySHA1InWant', 'true'); // as GitHub allows
for (const f of TREE) await write(f, 'first\n');
await git('add', '.');
await git('commit', '--quiet', '-m', 'base');
const BASE = await git('rev-parse', 'HEAD');

// Runs the real step in a clone at `ref`, at the same depth as the workflow's checkout.
let n = 0;
async function decide(ref, env) {
  const [work, output, summary] = [`${dir}/w${++n}`, `${dir}/o${n}`, `${dir}/s${n}`];
  await sh(dir, 'git', 'clone', '--quiet', '--depth=2', '--branch', ref, `file://${origin}`, work);
  await Deno.writeTextFile(`${dir}/step.sh`, SCOPE);
  await Deno.writeTextFile(output, '');
  const { code, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${dir}/step.sh`], cwd: work, stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: Deno.env.get('PATH'), HOME: dir, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, ...env },
  }).output();
  const lines = Deno.readTextFileSync(output).trim().split('\n'), got = (k) => lines.find((l) => l.startsWith(`${k}=`));
  const parts = (() => { try { return JSON.parse((got('parts') || '').slice(6)); } catch { return null; } })();   // builder item 767: the machines, and the files tested
  return { code, log: text.decode(stdout), run: got('run') || '', parts, tree: (got('tree') || '').slice(5), outputs: lines.length, summary: Deno.readTextFileSync(summary) };
}

// Applies a change on a branch off the base commit.
async function branch(name, change) {
  await git('checkout', '--quiet', '-b', name, BASE);
  await change();
  await git('add', '-A');
  await git('commit', '--quiet', '--allow-empty', '-m', name);
}

// A pull request as GitHub checks it out: a trial merge whose first parent is the base.
async function pullRequest(change) {
  const name = `pr-${++n}`;
  await branch(name, change);
  await git('checkout', '--quiet', '-b', `${name}-merge`, BASE);
  await git('merge', '--quiet', '--no-ff', '-m', 'trial merge', name);
  return decide(`${name}-merge`, { EVENT: 'pull_request', BEFORE: '' });
}

const edit = (...paths) => async () => { for (const p of paths) await write(p, 'changed\n'); };

// ── Static: the shape a required check depends on ────────────────────────────
ok('no path filter, so a pull request always gets a `browser` result', !/^\s*paths(-ignore)?:/m.test(WORKFLOW));
ok('no branch filter on pull requests', /^ {2}pull_request:\n {2}workflow_dispatch:/m.test(WORKFLOW));
ok('five jobs: the decision, the devices, the check to require, the record of what passed, and the strict run', Object.keys(JOBS).join() === 'scope,devices,browser,passed-files,strict', Object.keys(JOBS).join());
// GitHub names a job's check after its `name:`, or its key when there is none.
ok('the check to require is called browser', !!JOBS.browser && !/^ {4}name:/m.test(JOBS.browser));
// A job that is skipped reports as a pass, so the check to require must run whatever happened before it.
ok('browser always runs, so it always reports', /^ {4}if: always\(\)$/m.test(JOBS.browser));
ok('browser reads how the decision and the devices ended', /^ {4}needs: \[scope, devices\]$/m.test(JOBS.browser));
ok('no device is called browser: each machine is named for its device and part', /^ {4}name: browser on \$\{\{ matrix\.project \}\} \(\$\{\{ matrix\.shard \}\} of \$\{\{ matrix\.shards \}\}\)$/m.test(JOBS.devices));
// GitHub matches a required check by name alone, so a job called browser anywhere else could answer for this one.
for (const { name } of Deno.readDirSync(new URL('.github/workflows/', ROOT))) {
  if (name === 'e2e.yml' || !name.endsWith('.yml')) continue;
  const other = Deno.readTextFileSync(new URL(`.github/workflows/${name}`, ROOT));
  ok(`${name} has no job called browser`, !/^ {2}browser:$/m.test(other) && !/^ {4}name: browser\s*$/m.test(other));
}
ok('the decision has no if: of its own, which could skip it', !/^ {4}if:/m.test(JOBS.scope));
ok('the decision hands on its answer, the machines and the files tested', /^ {4}outputs:\n {6}run: \$\{\{ steps\.scope\.outputs\.run \}\}\n {6}parts: \$\{\{ steps\.scope\.outputs\.parts \}\}\n {6}tree: \$\{\{ steps\.scope\.outputs\.tree \}\}$/m.test(JOBS.scope));
ok('the checkout reaches the first parent', /actions\/checkout@\S+(?: #[^\n]*)?\n {8}with:\n {10}fetch-depth: 2\n/.test(STEPS[0]));
ok('the decision comes straight after the checkout, and is the last step', STEPS.length === 2 && STEPS[1].includes('id: scope'));
ok('the devices run only on the decision\'s yes', /^ {4}needs: scope$/m.test(JOBS.devices) && /^ {4}if: needs\.scope\.outputs\.run == 'true'$/m.test(JOBS.devices));
ok('nothing can pass on its own failure', !WORKFLOW.includes('continue-on-error'));
// The two steps that report on a failed run have to run after one; nothing else may be skipped.
const reporting = DEVICE_STEPS.filter((st) => /^ {8}if:/m.test(st));
ok('every device step runs, apart from the two that report', reporting.length === 2 && reporting.every((st) => st.includes('if: ${{ !cancelled() }}') && /e2e-summary\.mjs|upload-artifact/.test(st)));

// ── Who is stopped (Nov 11 2026) ─────────────────────────────────────────────
// A pull request pushed again stops its older run. A push to main is never stopped while it
// runs. Builder item 640: pushes to main take turns in one group, one running and one waiting,
// and a newer merge replaces the waiting one, so a batch of merges doesn't queue a run each on
// the free plan's 20 jobs at once; deploy.yml counts a run waiting its turn as on its way.
const stop = WORKFLOW.match(/^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: (.+)$/m);
ok('the stop rule is set for the whole run, ahead of the jobs', !!stop && WORKFLOW.indexOf('\nconcurrency:') < WORKFLOW.indexOf('\njobs:'), stop?.[0]);
ok('only a pull request is cancelled by a newer push', stop?.[2] === "${{ github.event_name == 'pull_request' }}", stop?.[2]);
ok('a pull request\'s runs share one group, named by its number', !!stop?.[1].includes("github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number)"), stop?.[1]);
ok('pushes to main take turns in one group, e2e-main', !!stop?.[1].includes("|| github.event_name == 'push' && 'main' ||"), stop?.[1]);
ok('a manual run and the nightly run keep a group of their own, their run id', /^e2e-\$\{\{ .* \|\| github\.run_id \}\}$/.test(stop?.[1] || ''), stop?.[1]);
ok('no job sets a stop rule of its own', !/^ {4}concurrency:/m.test(WORKFLOW));

// ── The devices ──────────────────────────────────────────────────────────────
const CONFIG = Deno.readTextFileSync(new URL('playwright.config.ts', ROOT));
const projects = [...CONFIG.matchAll(/\{ name: '([\w-]+)'/g)].map((m) => m[1]);
// Builder item 419: each device is split into parts (Playwright's --shard), one machine each.
// Builder item 767: the decision hands out the machines, so the tablet's one part on a pull request
// and on main starts one machine, not three (two of them ran nothing for 40 seconds).
ok('the machines are the ones the decision hands out', /^ {8}include: \$\{\{ fromJSON\(needs\.scope\.outputs\.parts\) \}\}$/m.test(JOBS.devices || ''));
const madeOf = {};
for (const EVENT of ['pull_request', 'push', 'schedule', 'workflow_dispatch']) madeOf[EVENT] = (await decide('main', { EVENT, BEFORE: BASE })).parts || [];
const partsOf = (p, event) => madeOf[event].filter((x) => x.project === p);
for (const event of Object.keys(madeOf)) {
  ok(`${event}: each device in playwright.config.ts gets machines, and only those`, projects.length === 4 && madeOf[event].length > 0 && madeOf[event].every((x) => projects.includes(x.project)) && projects.every((p) => partsOf(p, event).length > 0), madeOf[event].map((x) => `${x.project} ${x.shard}/${x.shards}`).join(', '));
  for (const p of projects) {
    const list = partsOf(p, event), n = list[0]?.shards;
    ok(`${event}, ${p}: each part from 1 to ${n} once, and every part agrees how many there are`, !!n && list.length === n && list.every((x) => x.shards === n) && list.map((x) => x.shard).sort((a, b) => a - b).join() === Array.from({ length: n }, (_, i) => i + 1).join(), list.map((x) => `${x.shard}/${x.shards}`).join(', '));
  }
  // the Nov 30 speed test: the phone's three parts took 20 to 29 minutes and the desktop's 12 and 20
  ok(`${event}: the phone in five parts and the desktop in three (item 419, the Nov 30 speed test)`, partsOf('desktop-chromium', event).length === 3 && partsOf('mobile', event).length === 5);
  ok(`${event}: the longest parts come first, so they start first when machines are busy`, madeOf[event][0]?.project === 'mobile' && madeOf[event].at(-1)?.project === 'tablet');
}
ok('the tablet is one part on a pull request and on main, where it runs its touch and layout tests alone (item 767)', partsOf('tablet', 'pull_request').length === 1 && partsOf('tablet', 'push').length === 1);
// Builder item 1052: with three, a part took 21 to 40 minutes, and on Dec 23 and 25 2026 the 40-minute cap cut the night off.
ok('…and six in the nightly run and a run by hand, where it runs in full (item 1052)', partsOf('tablet', 'schedule').length === 6 && partsOf('tablet', 'workflow_dispatch').length === 6);
// Builder item 843: Chrome at an Android phone's size, for what a visitor opens: published pages, booking and forms.
const visitorSpecs = [...(CONFIG.match(/const VISITOR_SPECS = \[([^\]]*)\]/)?.[1] || '').matchAll(/'([\w-]+)'/g)].map((m) => m[1]);
const notThere = visitorSpecs.filter((n) => { try { return !Deno.statSync(new URL(`../e2e/${n}.spec.ts`, import.meta.url)).isFile; } catch { return true; } });
ok('Chrome runs at an Android phone\'s size, one machine, on the visitor\'s tests alone (item 843)', /\{ name: 'android', use: \{ \.\.\.devices\['Pixel 7'\] \}, testMatch: VISITOR_SPECS\.map\(/.test(CONFIG) && Object.keys(madeOf).every((e) => partsOf('android', e).length === 1));
ok('…every file it names is there, so one that is renamed isn\'t dropped in silence', visitorSpecs.length > 0 && notThere.length === 0, notThere.join(', '));
ok('…and it holds published pages, booking and forms', ['published-sites-nov-29', 'booking-471', 'forms-474'].every((n) => visitorSpecs.includes(n)));
// Four workers were measured slower than two on the phone's WebKit, and timed out a test (item 419).
ok('each machine runs two workers, the number measured fastest', /^ {2}workers: process\.env\.CI \? 2 : undefined,$/m.test(CONFIG));

// Builder item 979: Linux gives the ports from 32768 to 60999 to connections of its own. The guard every browser goes
// through picked its ports there, and when one was taken the whole machine ran nothing. Every pick now, for any process.
{
  const pick = CONFIG.match(/^if \(!process\.env\.LIVE_GUARD_PORT\) process\.env\.LIVE_GUARD_PORT = String\((.+)\);$/m)?.[1];
  const slots = Number(Deno.readTextFileSync(new URL('tests/e2e/live-guard.setup.ts', ROOT)).match(/^export const SLOTS = (\d+);$/m)?.[1]);
  const portOf = new Function('process', `return ${pick || 'NaN'};`), ports = Array.from({ length: 65536 }, (_, pid) => portOf({ pid: pid + 1 }));
  const low = Math.min(...ports), high = Math.max(...ports) + slots - 1;
  ok('the guard’s ports are never ones Linux gives away, nor the test server’s (item 979)', low > 4173 && high < 32768, `${low} to ${high}`);
  ok('two runs side by side get ports of their own (item 979)', ports.slice(1).every((p, i) => Math.abs(p - ports[i]) >= slots));
}
// Two parts uploading under one name make the second upload fail, and that part with it.
ok('each part uploads its report under a name of its own', /^ {10}name: playwright-report-\$\{\{ matrix\.project \}\}-\$\{\{ matrix\.shard \}\}-of-\$\{\{ matrix\.shards \}\}$/m.test(JOBS.devices || ''));
ok('one device failing doesn\'t cancel the others', /^ {6}fail-fast: false$/m.test(JOBS.devices));
const lock = JSON.parse(Deno.readTextFileSync(new URL('package-lock.json', ROOT)));
const pw = lock.packages?.['node_modules/@playwright/test']?.version;
const image = JOBS.devices?.match(/^ {6}image: (\S+)$/m)?.[1] || '';
ok('the devices run in Playwright\'s own image, at the version package-lock.json installs', !!pw && image.replace(/@sha256:[0-9a-f]{64}$/, '') === `mcr.microsoft.com/playwright:v${pw}-noble`, `${image} for ${pw}`);
ok('Playwright\'s two packages are on the same version', lock.packages?.['node_modules/playwright-core']?.version === pw);
// A device stopped by its cap leaves no `browser` pass, and deploy.yml waits its time out for nothing.
const cap = Number(JOBS.devices?.match(/^ {4}timeout-minutes: (\d+)$/m)?.[1]);
ok('a part may take 40 minutes (a part takes 10 to 25; before item 419 a whole device took up to 69)', cap === 40, String(cap));
const gateWait = Number(Deno.readTextFileSync(new URL('.github/workflows/deploy.yml', ROOT)).match(/\$\{WAIT_MINUTES:-(\d+)\}/)?.[1]);
ok('a device\'s cap stays under the time deploy.yml waits for the check', cap > 0 && gateWait > cap, `${cap} < ${gateWait}`);

// The device step's real script, with a stand-in npx that prints what it was asked to run.
const RUN_DEVICE = script('name: Run the browser suite on this device\\n {8}env:\\n[\\s\\S]*?SHARD: .*');
const bin = await Deno.makeTempDir({ prefix: 'e2e-device-bin-' });
await Deno.writeTextFile(`${bin}/npx`, '#!/bin/sh\necho "$@"\n');
await Deno.chmod(`${bin}/npx`, 0o755);
await Deno.writeTextFile(`${bin}/step.sh`, RUN_DEVICE || 'exit 9');
async function device(PROJECT, EVENT, SHARD = '1/3') {
  const { code, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${bin}/step.sh`], stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${bin}:${Deno.env.get('PATH')}`, PROJECT, EVENT, SHARD },
  }).output();
  return { code, ran: new TextDecoder().decode(stdout).trim() };
}
ok('the step hands each machine its part', JOBS.devices?.includes('SHARD: ${{ matrix.shard }}/${{ matrix.shards }}'));
// on a pull request and on main the tablet's touch and layout tests (about 6 minutes) are its one part
for (const event of ['pull_request', 'push']) {   // item 419: main's release waits for these; the rest runs nightly
  const t = await device('tablet', event, '1/1');
  ok(`on ${event === 'push' ? 'main' : 'a pull request'} the tablet runs all its touch and layout tests in its one part`, t.code === 0 && t.ran === 'playwright test --project=tablet --grep @touch|@layout', t.ran);
}
ok('no machine is started to run nothing (item 767)', !/"suites":\[\]/.test(JOBS.devices || ''));
for (const [p, e, part] of [['tablet', 'schedule', '1/6'], ['tablet', 'schedule', '6/6'], ['tablet', 'workflow_dispatch', '2/6'], ['desktop-chromium', 'pull_request', '1/3'], ['desktop-chromium', 'schedule', '3/3'], ['mobile', 'pull_request', '5/5'], ['mobile', 'push', '1/5']]) {
  const r = await device(p, e, part);
  ok(`${p} on ${e} runs everything in part ${part}`, r.code === 0 && r.ran === `playwright test --project=${p} --shard=${part}`, r.ran);
}
const nightly = WORKFLOW.match(/^ {2}schedule:\n {4}- cron: "([^"]+)"$/m)?.[1] || '';
ok('the tablet\'s full suite runs every night, with the desktop and the phone', nightly.split(' ').length === 5 && nightly.split(' ').slice(2).join(' ') === '* * *', nightly);
// A tag nobody carries would leave the tablet with nothing to run, and an empty run passes.
const specs = [...Deno.readDirSync(new URL('tests/e2e/', ROOT))].filter((e) => e.name.endsWith('.spec.ts'))
  .map((e) => Deno.readTextFileSync(new URL(`tests/e2e/${e.name}`, ROOT))).join('\n');
for (const tag of ['@touch', '@layout']) ok(`tests carry ${tag}`, specs.split(`{ tag: '${tag}' }`).length - 1 >= 3);

// ── The verdict: browser passes only on every device passing, or nothing to test ─
const VERDICT = script('id: verdict');
await Deno.writeTextFile(`${bin}/verdict.sh`, VERDICT || 'exit 9');
async function verdict(SCOPE, RUN, DEVICES) {
  const { code, stdout } = await new Deno.Command('bash', {
    args: ['-e', `${bin}/verdict.sh`], stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: Deno.env.get('PATH'), SCOPE, RUN, DEVICES },
  }).output();
  return { code, log: new TextDecoder().decode(stdout) };
}
const allPassed = await verdict('success', 'true', 'success');
ok('every device passed: browser passes', allPassed.code === 0);
const skippedSuite = await verdict('success', 'false', 'skipped');
ok('nothing to test: browser passes, and says it was a skip', skippedSuite.code === 0 && skippedSuite.log.includes('skipped, not passed'));
for (const [s, r, d, why] of [
  ['success', 'true', 'failure', 'a device failed'],
  ['success', 'true', 'cancelled', 'a device was cancelled'],
  ['success', 'true', 'skipped', 'the devices were skipped though the decision said run'],
  ['failure', '', 'skipped', 'the decision failed'],
  ['cancelled', '', 'skipped', 'the decision was cancelled'],
  ['success', '', 'skipped', 'the decision gave no answer'],
]) {
  const v = await verdict(s, r, d);
  ok(`${why}: browser fails`, v.code === 1 && v.log.includes('::error title=Browser check::'));
}

// ── Builder item 767: which files a full run passed on ─────────────────────────
// A release counts a run that passed on its very files (deploy.yml's browser gate, tests/workflows/deploy_gate_test.mjs).
// GitHub deletes a pull request's trial merge once it's merged, so the run writes down the git tree it tested.
const RECORD = JOBS['passed-files'] || '';
ok('the record is made after the verdict, and only when the suite ran', /^ {4}needs: \[scope, browser\]$/m.test(RECORD) && /^ {4}if: needs\.scope\.outputs\.run == 'true'$/m.test(RECORD));
ok('…so a failed verdict, a skipped suite or a cancelled run writes nothing (no always(), no !cancelled())', !/always\(\)|cancelled\(\)|failure\(\)/.test(RECORD) && !/^ {8}if:/m.test(RECORD));
ok('…its name is browser-passed- and the tree the decision named', /^ {10}name: browser-passed-\$\{\{ needs\.scope\.outputs\.tree \}\}$/m.test(RECORD));
ok('…it goes after 7 days, so an old green never stands in for today', /^ {10}retention-days: 7$/m.test(RECORD));
ok('…and the release\'s gate looks for that very name', Deno.readTextFileSync(new URL('.github/workflows/deploy.yml', ROOT)).includes('/actions/artifacts?name=browser-passed-$tree&'));
const NAME_TREE = script('- name: Name the files that passed');
await Deno.writeTextFile(`${bin}/tree.sh`, NAME_TREE || 'exit 9');
const nameTree = async (TREE) => (await new Deno.Command('bash', { args: ['-e', `${bin}/tree.sh`], cwd: bin, stdout: 'null', stderr: 'null', clearEnv: true, env: { PATH: Deno.env.get('PATH'), TREE } }).output()).code;
ok('a tree is written down; anything else fails the record', await nameTree('a'.repeat(40)) === 0 && Deno.readTextFileSync(`${bin}/tree.txt`).trim() === 'a'.repeat(40) && await nameTree('') === 1 && await nameTree('abc') === 1 && await nameTree(`${'a'.repeat(40)}\nx`) === 1);
{
  // Real git: a pull request tested as GitHub checks it out, then squash merged
  const treeOf = (ref) => git('rev-parse', `${ref}^{tree}`);
  await branch('squashed', edit('index.html'));
  await git('checkout', '--quiet', '-b', 'squashed-trial', BASE); await git('merge', '--quiet', '--no-ff', '-m', 'trial merge', 'squashed');
  const tested = await decide('squashed-trial', { EVENT: 'pull_request', BEFORE: '' });
  ok('the run names the tree of the trial merge it tested', /^[0-9a-f]{40}$/.test(tested.tree) && tested.tree === await treeOf('squashed-trial'), tested.tree);
  const squash = async (onto, name) => { await git('checkout', '--quiet', '-b', name, onto); await git('merge', '--quiet', '--squash', 'squashed'); await git('commit', '--quiet', '-m', 'squashed (#1)'); return treeOf(name); };
  ok('squash merged onto the main it was tested with: the same files, so the same tree', await squash(BASE, 'main-as-tested') === tested.tree);
  await branch('main-moved', edit('README.md'));
  ok('…while on a main that has moved on it is another tree, and the release waits', await squash('main-moved', 'main-moved-merge') !== tested.tree);
  const skipped = await pullRequest(edit('docs/plan.md'));
  ok('a pull request the suite skipped says so, whatever its tree (and so writes no record)', skipped.run === 'run=false' && skipped.tree.length === 40);
}

// ── Builder item 885: the nightly strict run of the quick suites ─────────────
const STRICT = JOBS.strict || '', CI = Deno.readTextFileSync(new URL('.github/workflows/ci.yml', ROOT));
const denoIn = (src) => src.match(/denoland\/setup-deno@[^\n]+\n\s+with:\n\s+deno-version: "[^"]+"/)?.[0].replace(/\s+/g, ' ');
ok('the strict run is for the night and a run by hand, so a pull request and main get no slower', /^ {4}if: github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'$/m.test(STRICT));
ok('…nothing waits for it, and it waits for nothing', !/^ {4}needs:/m.test(STRICT) && !Object.values(JOBS).some((job) => /needs:.*\bstrict\b/.test(job)));
ok('…it is the same sweep a pull request runs, on the same Deno, with NOT NULL held as well', /^ {8}env:\n {10}FAKE_PGRST_NOT_NULL: all\n {8}run: bash scripts\/ci-pure-tests\.sh$/m.test(STRICT) && !!denoIn(STRICT) && denoIn(STRICT) === denoIn(CI));
ok('…and a pull request\'s run doesn\'t ask for it', !CI.includes('FAKE_PGRST_'));

// ── The summary names each flaky and failed test ─────────────────────────────
const fixture = {
  stats: { expected: 1203, flaky: 1, unexpected: 1, skipped: 30 },
  suites: [{ title: 'site-home.spec.ts', file: 'site-home.spec.ts', specs: [], suites: [{ title: 'Pages', file: 'site-home.spec.ts', specs: [
    { title: 'Add a link', file: 'site-home.spec.ts', line: 721, tests: [{ status: 'flaky' }] },
    { title: 'Remove a page', file: 'site-home.spec.ts', line: 760, tests: [{ status: 'unexpected' }] },
    { title: 'Rename a page', file: 'site-home.spec.ts', line: 790, tests: [{ status: 'expected' }] },
  ] }] }],
};
await Deno.writeTextFile(`${bin}/results.json`, JSON.stringify(fixture));
async function summary(file) {
  const { code, stdout } = await new Deno.Command(Deno.execPath(), {
    args: ['run', '--allow-read', decodeURIComponent(new URL('scripts/e2e-summary.mjs', ROOT).pathname), file, 'tablet'], stdout: 'piped', stderr: 'piped',
  }).output();
  return { code, text: new TextDecoder().decode(stdout) };
}
const sum = await summary(`${bin}/results.json`);
ok('the summary counts the run', sum.code === 0 && sum.text.includes('1,203 passed, 1 flaky, 1 failed, 30 skipped.'), sum.text.split('\n')[2]);
ok('the summary names the flaky test with its place', sum.text.includes('- `site-home.spec.ts:721` Pages › Add a link'));
ok('the summary names the failed test', /\*\*Failed:\*\*\n\n- `site-home\.spec\.ts:760` Pages › Remove a page/.test(sum.text));
ok('a passing test is not named', !sum.text.includes('Rename a page'));
const none = await summary(`${bin}/missing.json`);
ok('no results file: the summary says the run stopped, and the step still exits 0', none.code === 0 && none.text.includes('No results'));
await Deno.remove(bin, { recursive: true });

// ── Pull requests: nothing the suite can reach may skip it ───────────────────
const MUST_RUN = [
  // Specs read these from disk, or serve them to a page
  'index.html', 'about.css', 'site-review.js', 'shell.js', 'shell.css', 'sw.js',
  '_redirects', '_headers', 'sitemap.xml', 'tools-sitemap.xml', 'robots.txt', 'tools-robots.txt',
  'security.txt', 'manifest.json', 'manifest-app.json', 'eric-davis-small.jpg', 'tools-logo.webp', 'favicon.png',
  'fonts/inter.woff2', 'life/eric-dog.jpg', 'case-studies/example.html', 'vendor/lib.js',
  // Specs run these
  'scripts/build-public.sh', 'scripts/sync-marketing-chrome.mjs', 'scripts/marketing-chrome.template.html',
  // A spec imports this one from under a skipped folder
  'supabase/functions/presence/lib/site_roles.ts',
  // The suite and its toolchain
  'tests/e2e/shell.spec.ts', 'tests/e2e/__screenshots__/a.png', 'playwright.config.ts', 'package.json', 'package-lock.json',
  '.github/workflows/e2e.yml',
  // How the repo is built or read
  'netlify.toml', '.gitattributes',
  // Would reach dist/ through an asset folder and trip build-public.sh
  'case-studies/notes.md', 'vendor/dump.sql',
  // Nobody has shown these can't matter
  'brand-new-folder/thing.txt', 'brand-new-file.xyz', '.github/workflows/new-workflow.yml', 'tests/new-suite/a.mjs',
];
for (const file of MUST_RUN) {
  const r = await pullRequest(edit(file));
  ok(`runs for ${file}`, r.code === 0 && r.run === 'run=true', r.run);
}

const MAY_SKIP = [
  'docs/plan.md', 'docs/mockup.html', 'docs/café notes.md', 'supabase/functions/presence/index.ts', 'supabase/functions/presence/lib/other.ts', 'supabase/email.html',
  'runbooks/deploy.md', 'sql/seed.sql', 'templates/PROPOSAL-TEMPLATE.md',
  'tests/presence/render_test.mjs', 'tests/isolation/a.mjs', 'tests/smoke/a.mjs', 'tests/workflows/e2e_scope_test.mjs',
  '.github/workflows/ci.yml', '.github/workflows/deploy.yml', '.github/workflows/rollback.yml', '.github/workflows/schema-dump.yml',
  '.github/workflows/uptime.yml', '.github/workflows/rehearsal.yml', '.github/workflows/storage-copy.yml', '.github/workflows/restore-drill.yml', '.github/workflows/publish-journey.yml',
  '.github/workflows/database-copy.yml', '.github/workflows/restore-rehearsal.yml',
  // The page size budget and its check (builder item 506): ci.yml runs them, no spec reads them
  'scripts/page-size.mjs', 'scripts/page-size-budget.txt',
  'README.md', 'MASTER-CHECKLIST.md', '01-add-scheduler-columns.sql',
];
for (const file of MAY_SKIP) {
  const r = await pullRequest(edit(file));
  ok(`skips for ${file}`, r.code === 0 && r.run === 'run=false', r.run);
}

// ── What the specs depend on can't be skipped, wherever it lives ─────────────
// A spec can import a file or read one by path, which puts that file in the suite's
// reach even under a skipped folder. A failure here means: give the file its own
// `run=true` line above `supabase/*` in the step's `case`.
const isFile = (u) => { try { return Deno.statSync(u).isFile; } catch { return false; } };
const inRepo = (u) => u.href.slice(ROOT.href.length);
const tsFiles = (dir) => [...Deno.readDirSync(dir)].flatMap((e) =>
  e.isDirectory ? tsFiles(new URL(`${e.name}/`, dir)) : e.name.endsWith('.ts') ? [new URL(e.name, dir)] : []);

const reached = new Set();
const queue = tsFiles(new URL('tests/e2e/', ROOT));
while (queue.length) {
  const file = queue.pop();
  const src = Deno.readTextFileSync(file);
  const imports = [...src.matchAll(/(?:from|import\()\s*['"`](\.\.?\/[^'"`]+)['"`]/g)]
    .map(([, s]) => [s, `${s}.ts`].map((p) => new URL(p, file)).find(isFile));
  const named = [...src.matchAll(/['"`]\/?([\w.-]+(?:\/[\w.-]+)+|[\w.-]+\.(?:md|sql))['"`]/g)]
    .map(([, s]) => new URL(s, ROOT)).filter(isFile);
  for (const u of [...imports, ...named]) {
    if (!u || !u.href.startsWith(ROOT.href) || reached.has(inRepo(u)) || inRepo(u).startsWith('tests/e2e/')) continue;
    reached.add(inRepo(u));
    if (/\.m?[jt]s$/.test(u.href)) queue.push(u);
  }
}
ok('the guard finds what a spec imports from the server', reached.has('supabase/functions/presence/lib/site_roles.ts'), `${reached.size} files`);
for (const file of [...reached].sort()) {
  const r = await pullRequest(edit(file));
  ok(`runs for ${file}, which the specs reach`, r.code === 0 && r.run === 'run=true', r.run);
}

// ── Pull requests: the shape of the change ───────────────────────────────────
const mixed = await pullRequest(edit('docs/plan.md', 'supabase/x.ts', '_redirects'));
ok('one reachable file among many unrelated ones runs it', mixed.run === 'run=true');
const allOut = await pullRequest(edit('docs/plan.md', 'supabase/x.ts', 'README.md'));
ok('several unrelated files together skip it', allOut.run === 'run=false');
const removed = await pullRequest(() => Deno.remove(`${origin}/_redirects`));
ok('deleting a file the suite reads runs it', removed.run === 'run=true');
const movedOut = await pullRequest(() => git('mv', 'index.html', 'docs/index.html'));
ok('moving a page into docs/ runs it, because it left the site', movedOut.run === 'run=true');
const movedIn = await pullRequest(async () => { await Deno.mkdir(`${origin}/life`, { recursive: true }); await git('mv', 'docs/plan.md', 'life/plan.md'); });
ok('moving a doc into an asset folder runs it', movedIn.run === 'run=true');
const empty = await pullRequest(async () => {});
ok('an empty change runs it, since nothing proves it safe', empty.code === 0 && empty.run === 'run=true');
ok('the summary names the changed files', allOut.summary.includes('docs/plan.md') && allOut.summary.includes('did not run'));
ok('the summary says when the suite runs', mixed.summary.includes('is running'));
ok('the log says what was compared, so a failed comparison can be told from a real run', allOut.log.includes('Compared with HEAD^1: 3 changed files') && empty.log.includes(': 0 changed files'));
ok('the log carries no file names, which could be read as workflow commands', !allOut.log.includes('docs/plan.md'));

// ── Pushes: compare with what the branch was before the push ─────────────────
await branch('push-docs', edit('docs/plan.md'));
const pushDocs = await decide('push-docs', { EVENT: 'push', BEFORE: BASE });
ok('a docs push skips it', pushDocs.code === 0 && pushDocs.run === 'run=false');

await branch('push-many', edit('_redirects'));
await write('docs/plan.md', 'later\n');
await git('add', '-A');
await git('commit', '--quiet', '-m', 'a docs commit on top');
const pushMany = await decide('push-many', { EVENT: 'push', BEFORE: BASE });
ok('a push of several commits counts them all, not just the last', pushMany.code === 0 && pushMany.run === 'run=true');

const zeros = await decide('push-docs', { EVENT: 'push', BEFORE: '0'.repeat(40) });
ok('a new branch runs it', zeros.code === 0 && zeros.run === 'run=true');
const gone = await decide('push-docs', { EVENT: 'push', BEFORE: 'f'.repeat(40) });
ok('a force push whose old commit is gone runs it', gone.code === 0 && gone.run === 'run=true');
const missing = await decide('push-docs', { EVENT: 'push', BEFORE: '' });
ok('a push with no old commit runs it', missing.code === 0 && missing.run === 'run=true');

// ── Manual runs: someone asked ───────────────────────────────────────────────
const manual = await decide('push-docs', { EVENT: 'workflow_dispatch', BEFORE: '' });
ok('a manual run always runs it', manual.code === 0 && manual.run === 'run=true' && manual.log.includes('Compared with nothing'));
const night = await decide('push-docs', { EVENT: 'schedule', BEFORE: '' });
ok('the nightly run always runs it', night.code === 0 && night.run === 'run=true' && night.log.includes('Compared with nothing'));

await Deno.remove(dir, { recursive: true });
const passed = results.filter((x) => x.p).length;
console.log(`\n════ E2E SCOPE: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
