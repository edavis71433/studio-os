// ── The copies, the restores, the undo and the publish journey start from main (builder item 1024) ──
//   deno run --allow-read --allow-write --allow-run tests/workflows/from_main_test.mjs
// Seven workflows work with a copy of the data, with production or with the test team's token, and each runs
// main's own lines and no others: the first step of every job of theirs that holds a secret asks where the run
// was started, and stops there unless that is main. A job that waits for one that asks is covered by it.
// The release's own jobs do the same, or run for main alone, and are held apart below.
// The step is run here for real, given what GitHub gives it. The runs that start by themselves always stand on
// main, so the schedule's own event goes on, silently, in each workflow that has one, to the very steps it
// always had; database_copy_test.mjs, storage_copy_test.mjs and schema_dump_test.mjs run those as a schedule.

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? `  (${String(note).slice(0, 600)})` : ''}`); };
const text = new TextDecoder();

// what each one's refusal is headed, and what it says
const THEIRS = {
  'database-copy': ['Database copy'], 'storage-copy': ['Copy of uploaded files'], 'schema-dump': ['Schema copy'], 'publish-journey': ['Publish journey'],
  'restore-drill': ['Restore drill'], 'restore-rehearsal': ['Restore rehearsal', 'Failed. Step: the branch. '], rollback: ['Rollback'],
};
const DAILY = ['database-copy', 'storage-copy', 'schema-dump'], ALONE = [...DAILY, 'restore-rehearsal'];   // these start by themselves; the journey's schedule is written and switched off
const jobsOf = (yml) => yml.slice(yml.indexOf('\njobs:\n') + 6).split(/\n(?= {2}[a-z][\w-]*:\n)/).filter((j) => j.trim()).map((j) => ({
  name: j.match(/^\n? {2}([\w-]+):/)?.[1], text: j, needs: (j.match(/^ {4}needs: \[?([\w, -]+)\]?$/m)?.[1] || '').split(/,\s*/).filter(Boolean),
  steps: j.slice(j.indexOf('\n    steps:\n')).split(/\n {6}(?=- )/).slice(1),
}));

const dir = await Deno.makeTempDir({ prefix: 'from-main-test-' });
/** Runs a step's own lines with what its `env` names, as GitHub fills it in. */
async function step(body, github) {
  const env = Object.fromEntries([...(body.match(/\n {8}env:\n((?: {10}.*\n)+)/)?.[1] || '').matchAll(/^ {10}(\w+): \$\{\{ (.+) \}\}$/gm)].map((m) => [m[1], github[m[2]] ?? '']));
  await Deno.writeTextFile(`${dir}/step.sh`, (body.match(/\n {8}run: \|\n((?: {10}.*(?:\n|$)|\n)+)/)?.[1] || 'exit 9').replace(/^ {10}/gm, ''));
  const { code, stdout, stderr } = await new Deno.Command('bash', { args: ['-e', `${dir}/step.sh`], cwd: dir, stdout: 'piped', stderr: 'piped', clearEnv: true, env: { PATH: '/usr/bin:/bin', ...env } }).output();
  return { code, log: (text.decode(stdout) + text.decode(stderr)).trim(), env: Object.keys(env).join() };
}
const asks = (job) => /^- name: Refuse from anywhere but main\n/.test(job?.steps[0] || '');

for (const [file, [title, before = '']] of Object.entries(THEIRS)) {
  const yml = read(`.github/workflows/${file}.yml`), jobs = jobsOf(yml), holding = jobs.filter((j) => /\bsecrets\./.test(j.text));
  const covered = (j) => asks(j) || j.needs.some((n) => asks(jobs.find((x) => x.name === n)));
  ok(`${file}: every job that holds a secret starts by asking where it was started, or waits for one that does (${holding.length})`, holding.length > 0 && holding.every(covered), holding.filter((j) => !covered(j)).map((j) => j.name).join(', '));
  ok(`${file}: no job of it is skipped instead, which would end green with nothing done`, !/^ {4}if:/m.test(yml.slice(yml.indexOf('\njobs:\n'))));
  const first = jobs.filter(asks).map((j) => j.steps[0]);
  ok(`${file}: that step is there, the same in each job that has it`, first.length > 0 && new Set(first.map((s) => s.trimEnd())).size === 1, first.length);
  const body = first[0] || '';
  for (const [from, ref] of [['another branch', 'refs/heads/try-it'], ['a tag called main', 'refs/tags/main'], ['a branch whose name ends in main', 'refs/heads/not/main'], ['no branch at all', '']]) {
    const r = await step(body, { 'github.ref': ref, 'github.event_name': 'workflow_dispatch' });
    ok(`${file}: from ${from} it stops, says so, and holds nothing but where it runs`, r.code === 1 && r.env === 'REF' && r.log === `::error title=${title}::${before}Run this from main. Nothing was done.`, `${r.code} ${r.env} ${r.log}`);
  }
  const hand = await step(body, { 'github.ref': 'refs/heads/main', 'github.event_name': 'workflow_dispatch' });
  ok(`${file}: by hand from main it goes on, without a word`, hand.code === 0 && hand.log === '', `${hand.code} ${hand.log}`);
  if (!ALONE.includes(file) && file !== 'publish-journey') continue;
  // the schedule's own event. GitHub starts it on the default branch, so this is what the step is given
  const planned = file === 'publish-journey' ? yml.replace(/^ {2}# schedule:\n {2}# {3}(- cron: "[^"]+")$/m, '  schedule:\n    $1') : yml;
  ok(`${file}: ${file === 'publish-journey' ? 'its schedule is written, switched off, and is one line long' : 'it starts by itself'}`, /^ {2}schedule:\n {4}- cron: "[\d* ]+"/m.test(planned) && /^ {2}workflow_dispatch:$/m.test(planned));
  const own = await step(body, { 'github.ref': 'refs/heads/main', 'github.event_name': 'schedule' });
  ok(`${file}: the schedule's own event goes on, without a word`, own.code === 0 && own.log === '' && !/event/.test(body), `${own.code} ${own.log}`);
}
// the release's own jobs: each that holds a secret asks first as well, or runs for main alone
const release = jobsOf(read('.github/workflows/deploy.yml')).filter((j) => /\bsecrets\./.test(j.text));
const only = (j) => /^ {4}if: .*github\.ref == 'refs\/heads\/main'$/m.test(j.text);
for (const j of release.filter((j) => !only(j))) {
  const at = async (ref) => await step(j.steps[0], { 'github.ref': ref, 'github.event.inputs.confirm': 'deploy-production' });
  const [off, on] = [await at('refs/heads/try-it'), await at('refs/heads/main')];
  ok(`release, ${j.name}: its first step holds no secret, stops anywhere but on main, and goes on there`, !/secrets\./.test(j.steps[0]) && off.code === 1 && /main/.test(off.log) && on.code === 0 && on.log === '', `${off.code} ${off.log} | ${on.code} ${on.log}`);
}
// …and after it the two that asked nothing before have the steps they always had, so a release from main goes on as it did
const named = (j) => j.steps.map((s) => s.match(/^- (?:name|uses): (.+?)(?:@| #|\n|$)/)?.[1]).join(' | ');
for (const [name, then] of [['keys-gate', 'actions/checkout | Keys work'], ['ledger-gate', 'actions/checkout | Database changes are in place']]) {
  const j = release.find((x) => x.name === name);
  ok(`release, ${name}: it asks first, and then its steps are the ones it always had, in their order`, asks(j) && named(j) === `Refuse from anywhere but main | ${then}`, j && named(j));
}
ok('release: the two say the same words', new Set(release.filter(asks).map((j) => j.steps[0].split('\n').slice(0, 5).join('\n'))).size === 1 && release.filter(asks).length === 2, release.filter(asks).length);
ok('release: its jobs that hold a secret were found', release.length >= 4, release.map((j) => j.name).join(', '));
// a new one that starts by itself and holds a secret belongs in the list above
const unasked = [...Deno.readDirSync(new URL('.github/workflows/', ROOT))].map((e) => e.name).filter((n) => { const y = read(`.github/workflows/${n}`); return /^ {2}schedule:/m.test(y) && /\bsecrets\./.test(y) && !ALONE.includes(n.replace('.yml', '')); });
ok('every workflow that starts by itself and holds a secret is one of these', unasked.length === 0, unasked.join(', '));

await Deno.remove(dir, { recursive: true });
const passed = results.filter((x) => x.p).length;
console.log(`\n════ FROM MAIN (1024): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
