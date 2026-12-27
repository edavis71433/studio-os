// ── restore-drill.yml: the restore drill, and its refusal to touch production (builder items 415, 507) ──
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/restore_drill_test.mjs
// The drill itself needs a throwaway Supabase project, which costs money, so it runs only by
// hand with Eric's yes (docs/RUN-SHEET.md, "Restore"). What can be proved without one is
// proved here: the workflow starts only by hand behind a typed phrase, refuses without the
// drill's database and the passphrase, loads from the copies and is never given production's
// database address (builder item 507), and the real scripts/restore-drill.sh stops before
// it reads or writes anything when the drill project is production or isn't empty
// (stand-in psql, npx, openssl and curl that log every call). database_copy_test.mjs loads a
// real copy through the drill. Its first step and its choice of copies run here too, the choice
// against github_runs.mjs, which answers as GitHub does.
import { aRun, githubRuns } from './github_runs.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const SCRIPT = decodeURIComponent(new URL('scripts/restore-drill.sh', ROOT).pathname);
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };

// ── The workflow's shape ─────────────────────────────────────────────────────
const WF = read('.github/workflows/restore-drill.yml');
ok('starts only by hand: no schedule, no push, no pull request', /^on:\n {2}workflow_dispatch:/m.test(WF) && !/^ {2}(schedule|push|pull_request):/m.test(WF));
ok('behind a typed phrase that arrives as data', WF.includes('CONFIRM: ${{ github.event.inputs.confirm }}') && WF.includes('[ "$CONFIRM" = restore-drill ]'));
ok('refuses without the drill\'s database or the passphrase, before checking anything out', WF.indexOf('DRILL_DB_URL (the throwaway project') > 0 && WF.indexOf('DRILL_DB_URL (the throwaway project') < WF.indexOf('actions/checkout'));
ok('restores the database and the files from their copies\' artifacts', WF.includes('pick database-copy.yml "$ASKED_DATABASE"') && WF.includes('pick storage-copy.yml "$ASKED_FILES"') && WF.includes('name: database-encrypted') && WF.includes('name: uploaded-files-encrypted'));
ok('may read the repository and the runs, nothing else', /^permissions:\n {2}contents: read\n {2}actions: read\n(?! {2})/m.test(WF));
// builder item 614: the one upload is a named site's rows, encrypted (site_rows_test.mjs holds its shape)
ok('uploads nothing from a whole drill: the one upload is a named site\'s encrypted rows', (WF.match(/upload-artifact/g) || []).length === 1 && /if: github\.event\.inputs\.site != ''\n {8}uses: actions\/upload-artifact/.test(WF) && WF.includes('name: site-rows-encrypted'));
ok('nothing can pass on its own failure', !WF.includes('continue-on-error'));
// builder item 507: on the day production is lost there is nothing to read from it
const SCRIPT_TEXT = read('scripts/restore-drill.sh');
ok('507: never given production\'s database address, and dumps nothing: it loads from the copies', !WF.includes('SUPABASE_DB_URL') && !WF.includes('db dump') && !SCRIPT_TEXT.includes('PROD_DB_URL') && !SCRIPT_TEXT.includes('db dump') && !/^\s*npx /m.test(SCRIPT_TEXT));

// ── Its first step, and which copies it takes, run for real ──────────────────
const dir = await Deno.makeTempDir({ prefix: 'restore-drill-test-' });
{
  const STEPS = WF.slice(WF.indexOf('\n    steps:\n')).split(/\n {6}(?=- )/).slice(1);
  const work = `${dir}/steps`; await Deno.mkdir(work);
  const github = await githubRuns(work);
  // a step's own lines, given only what its `env` names
  const step = async (body, given = {}) => {
    const env = Object.fromEntries([...(body.match(/\n {8}env:\n((?: {10}.*\n)+)/)?.[1] || '').matchAll(/^ {10}(\w+): \$\{\{ (.+) \}\}$/gm)].map((m) => [m[1], given[m[2]] ?? '']));
    await Deno.writeTextFile(`${work}/step.sh`, (body.match(/\n {8}run: \|\n((?: {10}.*(?:\n|$)|\n)+)/)?.[1] || 'exit 9').replace(/^ {10}/gm, '')); await Deno.writeTextFile(`${work}/out`, '');
    const { code, stdout } = await new Deno.Command('bash', { args: ['-e', `${work}/step.sh`], cwd: work, stdout: 'piped', stderr: 'null', clearEnv: true, env: { PATH: `${work}:${Deno.env.get('PATH')}`, GITHUB_OUTPUT: `${work}/out`, ...env } }).output();
    return { code, log: new TextDecoder().decode(stdout).trim(), out: Deno.readTextFileSync(`${work}/out`).trim().split('\n').filter(Boolean).join(' '), env: Object.keys(env), asked: github.asked() };
  };
  await github.holds({});
  for (const [n, ref] of [['another branch', 'refs/heads/try-it'], ['a tag called main', 'refs/tags/main'], ['a branch whose name ends in main', 'refs/heads/not/main']]) {
    const f = await step(STEPS[0], { 'github.ref': ref });
    ok(`the first step, from ${n}: stops, holding nothing but where it runs`, f.code === 1 && f.log === '::error title=Restore drill::Run this from main. Nothing was done.' && f.env.join() === 'REF', `${f.code} ${f.log} ${f.env.join()}`);
  }
  const m = await step(STEPS[0], { 'github.ref': 'refs/heads/main' });
  ok('…from main: goes on, without a word', m.code === 0 && m.log === '', `${m.code} ${m.log}`);

  const PICK = STEPS.find((s) => /\n {8}id: copy\n/.test(s)) || '';
  const MAIN = '0'.repeat(40), OFF = 'f'.repeat(40);   // a commit main holds, and one it doesn't
  const pick = async (world, { site = '', database = '', files = '' } = {}) => { await github.holds({ main: [MAIN], ...world }); return await step(PICK, { 'github.token': 't', 'github.repository': 'owner/repo', 'github.event.inputs.database_run': database, 'github.event.inputs.copy_run': files, 'github.event.inputs.site': site }); };
  // the copies' own runs, and beside them newer green ones of another branch or another event
  const beside = (id) => [aRun('2026-12-22T20:00:00Z', { id, head_branch: 'try-it' }), aRun('2026-12-22T19:00:00Z', { id: id + 1, head_branch: 'try-it', event: 'schedule' }), aRun('2026-12-22T18:00:00Z', { id: id + 2, event: 'pull_request' }), aRun('2026-12-22T17:00:00Z', { id: id + 3, event: 'push' })];
  const daily = (at, id, over = {}) => aRun(at, { id, event: 'schedule', ...over });
  const copies = { 'database-copy.yml': [...beside(910), daily('2026-12-22T16:00:00Z', 105, { conclusion: 'failure' }), daily('2026-12-21T16:00:00Z', 104), daily('2026-12-20T16:00:00Z', 103)], 'storage-copy.yml': [...beside(920), daily('2026-12-21T15:00:00Z', 204), daily('2026-12-20T15:00:00Z', 203)] };
  let p = await pick({ runs: copies });
  ok('it takes main\'s own newest green copies, whatever else the lists hold', p.code === 0 && p.out === 'database=104 files=204', `${p.code} ${p.out} ${p.log}`);
  p = await pick({ runs: { 'database-copy.yml': [...copies['database-copy.yml'], aRun('2026-12-21T18:00:00Z', { id: 106 })], 'storage-copy.yml': [...copies['storage-copy.yml'], aRun('2026-12-19T18:00:00Z', { id: 206 })] } });
  ok('…a copy started by hand counts like a scheduled one: the newer of the two', p.code === 0 && p.out === 'database=106 files=204', `${p.code} ${p.out}`);
  p = await pick({ runs: copies }, { site: '00000000-0000-4000-8000-000000000001' });
  ok('…for one site\'s rows, the database\'s copy alone', p.code === 0 && p.out === 'database=104' && !p.asked.some((a) => a.includes('storage-copy')), `${p.out} | ${p.asked.join(' | ')}`);
  p = await pick({ runs: copies }, { database: '77', files: '78' });
  ok('…runs named by hand are taken as they are, asking nothing', p.code === 0 && p.out === 'database=77 files=78' && !p.asked.length, `${p.out} | ${p.asked.join(' | ')}`);
  p = await pick({ runs: { ...copies, 'database-copy.yml': beside(910) } });
  ok('…with none of main\'s own, it says so and stops', p.code === 1 && !p.out && p.log === '::error title=Restore drill::No green \'Database copy\' run was found to restore from.', `${p.code} ${p.out} ${p.log}`);
  p = await pick({ runs: { ...copies, 'storage-copy.yml': beside(920) } });
  ok('…the files\' copy the same', p.code === 1 && !p.out && p.log === '::error title=Restore drill::No green \'Copy of uploaded files\' run was found to restore from.', `${p.code} ${p.out} ${p.log}`);
  p = await pick({ runs: copies, silent: ['database-copy'] });
  ok('…and when GitHub doesn\'t answer', p.code === 1 && !p.out && p.log.includes('No green \'Database copy\' run was found'), `${p.code} ${p.out} ${p.log}`);
  // builder item 1024: a copy counts when main holds the commit it was made from
  const off = (id) => aRun('2026-12-22T15:00:00Z', { id, head_sha: OFF });
  const both = { 'database-copy.yml': [off(930), ...copies['database-copy.yml']], 'storage-copy.yml': [off(940), ...copies['storage-copy.yml']] };
  for (const [n, elsewhere] of [['on another line than main\'s', { [OFF]: 'diverged' }], ['that isn\'t on main yet', { [OFF]: 'behind' }]]) { p = await pick({ runs: both, elsewhere }); ok(`copies made from a commit ${n} are passed over for the next`, p.code === 0 && p.out === 'database=104 files=204', `${p.code} ${p.out}`); }
  p = await pick({ runs: both });
  ok('…so are ones whose commit GitHub doesn\'t know any more', p.code === 0 && p.out === 'database=104 files=204', `${p.code} ${p.out}`);
  p = await pick({ runs: { ...both, 'database-copy.yml': [off(930)] }, elsewhere: { [OFF]: 'diverged' } });
  ok('…with no other it says so and stops', p.code === 1 && !p.out && p.log === '::error title=Restore drill::No green \'Database copy\' run was found to restore from.', `${p.code} ${p.out} ${p.log}`);
  p = await pick({ runs: copies, silent: ['/compare/'] });
  ok('…and it stops when GitHub doesn\'t say how main stands to the newest one, rather than take an older', p.code === 1 && !p.out && p.log.includes('No green \'Database copy\' run was found'), `${p.code} ${p.out} ${p.log}`);
  p = await pick({ runs: copies, silent: ['/compare/'] }, { database: '77', files: '78' });
  ok('…a run named by hand still needs no answer', p.code === 0 && p.out === 'database=77 files=78' && !p.asked.length, `${p.code} ${p.out}`);
  // the rehearsal chooses before it checks anything out, so it carries the same lines itself
  const choosing = (yml) => yml.match(/\n {10}# Which of these runs[\s\S]*?\n {10}\}\n/)?.[0];
  ok('the rehearsal chooses with the very same lines', !!choosing(WF) && choosing(WF) === choosing(read('.github/workflows/restore-rehearsal.yml')));
}

// ── The script's guards, run for real ────────────────────────────────────────
const bin = `${dir}/bin`;
await Deno.mkdir(bin);
for (const tool of ['npx', 'curl', 'openssl']) {
  await Deno.writeTextFile(`${bin}/${tool}`, `#!/bin/bash\necho "${tool} $*" >> "${dir}/calls"\nexit 1\n`);
  await Deno.chmod(`${bin}/${tool}`, 0o755);
}
// psql answers how many Studio OS tables the drill database already has.
await Deno.writeTextFile(`${bin}/psql`, `#!/bin/bash\necho "psql $*" >> "${dir}/calls"\ncat "${dir}/tables"\n`);
await Deno.chmod(`${bin}/psql`, 0o755);
const PROD = 'prodref';
async function drill(env, tables = '0') {
  await Deno.writeTextFile(`${dir}/tables`, `${tables}\n`);
  await Deno.remove(`${dir}/calls`).catch(() => {});
  const { code, stdout } = await new Deno.Command('bash', {
    args: [SCRIPT], cwd: dir, stdout: 'piped', stderr: 'null', clearEnv: true,
    env: { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: dir, TMPDIR: dir, PROD_REF: PROD,
      DRILL_DB_URL: 'postgresql://postgres.drillref:pw@pooler.example.invalid:6543/postgres', DRILL_REF: 'drillref',
      SUPABASE_ACCESS_TOKEN: 'sbp_fake', DB_ARCHIVE: `${dir}/database.enc`, ARCHIVE: `${dir}/copy.enc`, BACKUP_PASSPHRASE: 'p'.repeat(40), ...env },
  }).output();
  const calls = (await Deno.readTextFile(`${dir}/calls`).catch(() => '')).trim().split('\n').filter(Boolean);
  return { code, log: new TextDecoder().decode(stdout), calls };
}
let d = await drill({ DRILL_REF: PROD });
ok('the drill project is production: refuses, and runs nothing', d.code === 1 && d.log.includes('The drill project is production. Nothing was done.') && !d.calls.length);
d = await drill({ DRILL_DB_URL: `postgresql://postgres.${PROD}:pw@pooler.example.invalid:6543/postgres` });
ok('the drill database address points at production: refuses, and runs nothing', d.code === 1 && d.log.includes('points at production') && !d.calls.length);
d = await drill({ DRILL_DB_URL: 'postgresql://postgres.someoneelse:pw@pooler.example.invalid:6543/postgres' });
ok('the drill database address doesn\'t name the drill project: refuses, and runs nothing', d.code === 1 && d.log.includes('doesn\'t name the drill project') && !d.calls.length);
d = await drill({}, '74');
ok('the drill project already holds Studio OS tables: refuses after one read, and copies nothing', d.code === 1 && d.log.includes('already has 74 Studio OS tables') && d.calls.length === 1 && d.calls[0].startsWith('psql postgresql://postgres.drillref'));
d = await drill({});
ok('507: an empty drill project passes the guards and goes on to open the database copy (here the stand-in openssl stops it), reading nothing else', d.code === 1 && d.log.includes('The copy of the database didn\'t open') && d.calls.length === 2 && d.calls[0].startsWith('psql postgresql://postgres.drillref') && d.calls[1].startsWith('openssl enc -d ') && d.calls[1].includes(`-in ${dir}/database.enc`), d.calls.join(' | '));
ok('507: nothing it runs is pointed at production', !d.calls.some((c) => c.includes(PROD) || c.startsWith('npx') || c.startsWith('curl')));
for (const name of ['PROD_REF', 'DRILL_DB_URL', 'DRILL_REF', 'DB_ARCHIVE', 'ARCHIVE', 'BACKUP_PASSPHRASE']) {
  d = await drill({ [name]: '' });
  ok(`no ${name}: stops before anything`, d.code !== 0 && !d.calls.length);
}
// builder item 614: with a site, the files copy and the token aren't needed, but the site must be an id and have a place to go
d = await drill({ SITE_ID: 'Larkspur', SITE_OUT: `${dir}/site.enc` });
ok('614: a site that isn\'t an id: refuses, and runs nothing', d.code === 1 && d.log.includes('The site must be named by its id. Nothing was done.') && !d.calls.length);
d = await drill({ SITE_ID: '00000000-0000-4000-8000-000000000001', SITE_OUT: '' });
ok('614: a site with nowhere for its rows to go: stops before anything', d.code !== 0 && !d.calls.length);
d = await drill({ SITE_ID: '00000000-0000-4000-8000-000000000001', SITE_OUT: `${dir}/site.enc`, ARCHIVE: '', SUPABASE_ACCESS_TOKEN: '' });
ok('614: with a site, no files copy and no token are needed: it goes on to open the database copy', d.code === 1 && d.log.includes('The copy of the database didn\'t open') && d.calls[1]?.startsWith('openssl enc -d '), d.calls.join(' | '));
d = await drill({ SITE_ID: '00000000-0000-4000-8000-000000000001', SITE_OUT: `${dir}/site.enc`, DRILL_REF: PROD });
ok('614: with a site, the drill project is still never production', d.code === 1 && d.log.includes('The drill project is production. Nothing was done.') && !d.calls.length);

// The drill by hand unpacks every uploaded file. Its own lines, on copies made here.
const NAME = 'Larkspur Kitchen lease 555-0142.pdf', at = `${dir}/unpack`;
const sh = async (script) => { const r = await new Deno.Command('bash', { args: ['-c', script], stdout: 'piped', stderr: 'piped', clearEnv: true, env: { PATH: Deno.env.get('PATH'), HOME: dir, AT: at, NAME, BACKUP_PASSPHRASE: 'p'.repeat(40) } }).output(); return { code: r.code, said: new TextDecoder().decode(r.stdout) + new TextDecoder().decode(r.stderr) }; };
const TEXT = await Deno.readTextFile(SCRIPT);
const OPENS = TEXT.match(/^open_copy\(\) \{.*$/m)?.[0] || '', UNPACKS = TEXT.match(/^open_copy -in "\$ARCHIVE" \\\n.*$/m)?.[0] || '';
await sh('mkdir -p "$AT/src/files/b" "$AT/whole/files" "$AT/work/files/files/b/$NAME/in-the-way"; echo a > "$AT/src/files/b/$NAME"; printf "bucket\\tbytes\\tsha256\\tname\\n" > "$AT/src/manifest.tsv"; tar -C "$AT/src" -czf - . | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -salt -pass env:BACKUP_PASSPHRASE -out "$AT/copy.enc"');
const unpack = (work) => sh(`set -euo pipefail; WORK="$AT/${work}"; ARCHIVE="$AT/copy.enc"; fail() { echo "::error title=Restore drill::$*"; exit 1; }; ${OPENS}\n${UNPACKS}\n[ -s "$WORK/files/files/b/$NAME" ]`);
let u = await unpack('whole');
ok('the drill unpacks a whole copy of the files, without a word', !!OPENS && !!UNPACKS && u.code === 0 && u.said === '', `${u.code} ${u.said}`);
u = await unpack('work');
ok('…and one it can\'t write out stops it in the drill\'s own words, naming no file', u.code === 1 && /^::error title=Restore drill::The copy didn't open: [^\n]*\n$/.test(u.said) && !u.said.includes('Larkspur'), `${u.code} ${u.said}`);
await Deno.remove(dir, { recursive: true });

const passed = results.filter((x) => x.p).length;
console.log(`\n════ RESTORE DRILL (415, 507): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
