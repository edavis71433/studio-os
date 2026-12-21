// ── One site's rows: the by-hand workflow, its scratch check, and the scripts' own guards (builder item 614) ──
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/site_rows_test.mjs
// "Bring back one site's rows" (site-rows.yml) adds a site's missing rows to production from a file
// the restore drill writes. It must only ever start by hand, from main, behind a typed phrase, after
// a dry run, and log counts. This holds those shapes in place, and runs the real
// scripts/site-rows-extract.sh and scripts/site-rows-load.sh with a stand-in psql (no database):
// they refuse before touching anything when they should, build the one-transaction stream the
// database runs (a dry run always ends in ROLLBACK), and never let a row reach their log, even when
// psql's error quotes one. site-rows-check.yml runs the same scripts against a real scratch
// Postgres (tests/site_rows/site_rows_db_test.mjs).

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const path = (p) => decodeURIComponent(new URL(p, ROOT).pathname);
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };
const text = new TextDecoder();

// ── site-rows.yml: by hand, from main, behind the phrase ─────────────────────────────
const WF = read('.github/workflows/site-rows.yml');
const ON = WF.slice(WF.indexOf('\non:\n'), WF.indexOf('\npermissions:'));
ok('starts only by hand: no schedule, no push, no pull request, never called by another workflow', /^ {2}workflow_dispatch:$/m.test(ON) && !/^ {2}(schedule|push|pull_request|pull_request_target|workflow_call|workflow_run|repository_dispatch):/m.test(ON));
const callers = [...Deno.readDirSync(new URL('.github/workflows/', ROOT))].filter((e) => e.name.endsWith('.yml') && read(`.github/workflows/${e.name}`).includes('workflows/site-rows.yml') && e.name !== 'site-rows.yml' && e.name !== 'site-rows-check.yml');
ok('no workflow runs it', callers.length === 0, callers.map((e) => e.name).join());
ok('its inputs: the drill run, the phrase, and a code that is blank for the dry run', /^ {6}drill_run:\n {8}description: .+\n {8}required: true$/m.test(ON) && /^ {6}phrase:\n {8}description: .+\n {8}required: true$/m.test(ON) && /^ {6}code:\n {8}description: "Leave blank for the dry run[^\n]*\n {8}required: false$/m.test(ON));
// a value typed into the form reaches a step as data, never as part of its script
const runs = [...WF.matchAll(/^ {8}run: \|\n((?: {10}.*\n|\n)*)/gm)].map((m) => m[1]).concat([...WF.matchAll(/^ {8}run: (?!\|)(.*)$/gm)].map((m) => m[1]));
ok('the typed values arrive as data, never inside a script', runs.length > 0 && runs.every((r) => !r.includes('${{')));
const STEPS = WF.slice(WF.indexOf('    steps:')).split(/^ {6}- /m).slice(1);
ok('the first step refuses from a branch other than main, without the phrase, the run or the passphrase, before anything is checked out',
  STEPS[0].includes('[ "$REF" = refs/heads/main ]') && STEPS[0].includes("grep -qE '^bring back [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'")
  && STEPS[0].includes('[ "${#BACKUP_PASSPHRASE}" -ge 32 ]') && STEPS[0].includes("grep -qE '^[0-9]+$'") && STEPS[1].includes('actions/checkout'));
const prodSteps = STEPS.filter((s) => s.includes('secrets.SUPABASE_DB_URL'));
ok('only the last step sees production\'s database address, and it runs the load script', prodSteps.length === 1 && prodSteps[0] === STEPS[STEPS.length - 1] && /bash scripts\/site-rows-load\.sh\n/.test(prodSteps[0]) && prodSteps[0].includes('PROD_REF: ${{ secrets.SUPABASE_PROJECT_REF_PROD }}'));
ok('it reads the site\'s encrypted rows from the drill run named, and uploads nothing', WF.includes('name: site-rows-encrypted') && WF.includes('run-id: ${{ github.event.inputs.drill_run }}') && !WF.includes('upload-artifact'));
ok('may read the repository and the runs, nothing else', /^permissions:\n {2}contents: read\n {2}actions: read\n(?! {2})/m.test(WF) && !/^ {4}permissions:/m.test(WF));
ok('one run at a time, and none is cancelled by the next', /^concurrency:\n {2}group: site-rows\n {2}cancel-in-progress: false$/m.test(WF));
ok('nothing can pass on its own failure, and no step is skipped', !WF.includes('continue-on-error') && !/^ {8}if:/m.test(WF));
ok('it has a time limit', /^ {4}timeout-minutes: \d+$/m.test(WF));

// ── site-rows-check.yml: the same scripts, on a scratch database only ──────────────────
const CHECK = read('.github/workflows/site-rows-check.yml');
ok('the scratch check reads no repository secret and never names production', !/secrets\./.test(CHECK) && !/SUPABASE_DB_URL|SUPABASE_PROJECT_REF|qksstlqzbhesadrrofgn/.test(CHECK));
ok('it runs on a pull request that changes the scripts, the two workflows, the drill or the test', ['.github/workflows/site-rows.yml', '.github/workflows/site-rows-check.yml', '.github/workflows/restore-drill.yml', 'scripts/site-rows-extract.sh', 'scripts/site-rows-load.sh', 'scripts/restore-drill.sh', 'tests/site_rows/**']
  .every((p) => new RegExp(`^ {6}- ${p.replace(/[.*]/g, (c) => '\\' + c)}$`, 'm').test(CHECK)) && /^ {2}pull_request:\n {4}paths:/m.test(CHECK) && !/^ {2}(schedule|push):/m.test(CHECK));
ok('on a Postgres of production\'s major version, made for the run, on this machine', /^ {8}image: postgres:17\.\d+(?:@sha256:[0-9a-f]{64})?$/m.test(CHECK) && /SCRATCH_PG: postgresql:\/\/postgres:scratch-only@localhost:25432$/m.test(CHECK));
ok('it runs the scratch test, which refuses any database not on this machine', /run: deno run --allow-read --allow-write --allow-run --allow-env tests\/site_rows\/site_rows_db_test\.mjs$/m.test(CHECK)
  && read('tests/site_rows/site_rows_db_test.mjs').includes("if (!/@(localhost|127\\.0\\.0\\.1)(:\\d+)?$/.test(PG))"));
ok('the Deno version matches ci.yml', CHECK.match(/deno-version: "([\d.]+)"/)?.[1] === read('.github/workflows/ci.yml').match(/deno-version: "([\d.]+)"/)?.[1]);
ok('nothing in it can pass on its own failure', !CHECK.includes('continue-on-error') && !/^ {6,}if:/m.test(CHECK));

// ── restore-drill.yml: the one upload is that site's encrypted rows ────────────────────
const DRILL_WF = read('.github/workflows/restore-drill.yml');
const uploads = [...DRILL_WF.matchAll(/uses: actions\/upload-artifact@\S+ # v[\d.]+\n {8}with:\n((?: {10}.*\n)+)/g)].map((m) => m[1]);
ok('the drill uploads one thing: that site\'s encrypted rows, kept 7 days, only when a site is named',
  uploads.length === 1 && uploads[0].includes('name: site-rows-encrypted') && uploads[0].includes('path: ${{ steps.drill.outputs.site_file }}') && uploads[0].includes('retention-days: 7')
  && uploads[0].includes('if-no-files-found: error') && /if: github\.event\.inputs\.site != ''\n {8}uses: actions\/upload-artifact/.test(DRILL_WF));
ok('with a site, no copy of the files is picked or fetched: the database is all it needs', /if \[ -n "\$SITE_ID" \]; then\n[^\n]*\n[^\n]*for one site's rows\.[^\n]*\n[^\n]*database=\$database[^\n]*\n {12}exit 0\n {10}fi\n {10}files=\$\(pick storage-copy\.yml/.test(DRILL_WF)
  && /if: github\.event\.inputs\.site == ''\n {8}with:\n {10}name: uploaded-files-encrypted/.test(DRILL_WF));
ok('the site is checked to be an id before anything is checked out', DRILL_WF.indexOf("SITE_ID: ${{ github.event.inputs.site }}") < DRILL_WF.indexOf('actions/checkout') && DRILL_WF.includes('Name the site by its id, or leave it blank for the whole drill.'));
const DRILL_SH = read('scripts/restore-drill.sh');
ok('with a site, the drill runs the extract once the database is back and checked, then stops before the files',
  DRILL_SH.indexOf('bash "$(dirname "$0")/site-rows-extract.sh"') > DRILL_SH.indexOf("so it calls nothing.\"") && DRILL_SH.indexOf('bash "$(dirname "$0")/site-rows-extract.sh"') < DRILL_SH.indexOf('# ── 2. The files')
  && /site-rows-extract\.sh" \|\| fail [^\n]*\n[\s\S]*?\n {2}exit 0\nfi\n/.test(DRILL_SH));
const EXTRACT = read('scripts/site-rows-extract.sh'), LOAD = read('scripts/site-rows-load.sh');
ok('the extract is never given production\'s database address and dumps nothing', !EXTRACT.includes('PROD_DB_URL') && !EXTRACT.includes('SUPABASE_DB_URL') && !/db dump/.test(EXTRACT) && !DRILL_WF.includes('SUPABASE_DB_URL'));
ok('both scripts encrypt and open with the daily copies\' own settings', EXTRACT.includes('SEAL=(openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -salt -pass env:BACKUP_PASSPHRASE)')
  && EXTRACT.includes('OPEN=(openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE)') && LOAD.includes('OPEN=(openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE)')
  && read('.github/workflows/database-copy.yml').includes('openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -salt -pass env:BACKUP_PASSPHRASE'));
ok('the load only adds: no UPDATE or DELETE of production\'s rows, every insert skips a row that is there', !/\b(UPDATE|DELETE FROM|TRUNCATE)\s+(public\.|%s|"public")/i.test(LOAD) && (LOAD.match(/INSERT INTO %s/g) || []).length === 1 && LOAD.includes('ON CONFLICT DO NOTHING RETURNING *'));
ok('the database\'s errors reach the log as a line and a code, never a message', LOAD.includes('-v VERBOSITY=sqlstate -v SHOW_CONTEXT=never') && EXTRACT.includes('-v VERBOSITY=sqlstate -v SHOW_CONTEXT=never')
  && LOAD.includes("sed -nE 's/^psql:[^:]*:([0-9]+): (ERROR|FATAL): +([0-9A-Z]{5}).*$/\\1 \\3/p'"));

// ── The scripts, run for real with a stand-in psql ───────────────────────────────────
const dir = await Deno.makeTempDir({ prefix: 'site-rows-test-' });
const bin = `${dir}/bin`;
await Deno.mkdir(bin);
const PASS = 'test-passphrase-'.repeat(3);
const SITE = '00000000-0000-4000-8000-000000000001', OTHER = '00000000-0000-4000-8000-000000000002';
const ROW_TEXT = 'ROW-TEXT';
// The stand-in: logs each call; answers the extract's three reads from fixtures; keeps what the
// load sends (its "database"), and answers it with STUB_OUT, or fails it with an error as wordy as
// psql can be, quoting a row, at STUB_FAIL ("line code").
await Deno.writeTextFile(`${bin}/psql`, `#!/usr/bin/env python3
import os, re, sys
args = sys.argv[1:]
with open(os.environ['STUB_CALLS'], 'a') as f: f.write('psql ' + ' '.join(args).replace('\\n', ' ') + '\\n')
joined = ' '.join(args)
if '-c' in args:
    q = args[args.index('-c') + 1]
    if 'from public.presence_sites where id' in q: print(os.environ.get('STUB_FOUND', '1')); sys.exit(0)
    if 'information_schema.columns' in q: sys.stdout.write(open(os.environ['STUB_TABLES']).read()); sys.exit(0)
    sys.exit(0)
src = args[args.index('-f') + 1]
script = sys.stdin.read() if src == '-' else open(src).read()
if src == '-':
    open(os.environ['STUB_SQL'], 'w').write(script)
    fail = os.environ.get('STUB_FAIL')
    if fail:
        line, code = fail.split()
        sys.stderr.write('psql:<stdin>:' + line + ': ERROR:  ' + code + '\\nDETAIL:  Failing row contains (${ROW_TEXT} home).\\n')
        sys.exit(3)
    sys.stdout.write(open(os.environ['STUB_OUT']).read().replace('\\\\t', '\\t'))
    sys.exit(0)
rows = {}
for block in open(os.environ['STUB_ROWS']).read().split('\\n\\n'):
    if block.strip(): name, _, body = block.partition('\\n'); rows[name] = body
for line in script.split('\\n'):
    m = re.match(r"^select '(COPY .* FROM stdin;)';$", line)
    if m: print(m.group(1).replace("''", "'")); continue
    m = re.match(r'^copy \\(select .* from ("public"\\."[^"]+") where "(\\w+)" = \\'([0-9a-f-]+)\\'\\) to stdout;$', line)
    if m:
        body = rows.get(m.group(1), '')
        if body: sys.stdout.write(body + '\\n')
        continue
    if line == "select '\\\\.';": print('\\\\.')
`, { mode: 0o755 });
const TABLES = `"public"."presence_sites"\tid\t"id", "name"\n"public"."presence_pages"\tsite_id\t"id", "site_id", "title"\n"public"."presence_tasks"\tsite_id\t"id", "site_id", "title"\n`;
const ROWS = `"public"."presence_sites"\n${SITE}\t${ROW_TEXT} site\n\n"public"."presence_pages"\np1\t${SITE}\t${ROW_TEXT} home\np2\t${SITE}\t${ROW_TEXT} it's about us\n\n"public"."presence_tasks"\n`;
await Deno.writeTextFile(`${dir}/tables.tsv`, TABLES);
await Deno.writeTextFile(`${dir}/rows.txt`, ROWS);
async function sh(script, env) {
  const tmp = await Deno.makeTempDir({ dir, prefix: 'run-' });
  await Deno.writeTextFile(`${dir}/calls`, '');
  for (const f of ['sql', 'summary']) await Deno.writeTextFile(`${dir}/${f}`, '');
  const r = await new Deno.Command('bash', { args: [path(script)], cwd: tmp, stdout: 'piped', stderr: 'piped', clearEnv: true,
    env: { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: dir, TMPDIR: tmp, STUB_CALLS: `${dir}/calls`, STUB_TABLES: `${dir}/tables.tsv`, STUB_ROWS: `${dir}/rows.txt`,
      STUB_SQL: `${dir}/sql`, STUB_OUT: `${dir}/out.tsv`, GITHUB_STEP_SUMMARY: `${dir}/summary`, BACKUP_PASSPHRASE: PASS, ...env } }).output();
  return { code: r.code, log: text.decode(r.stdout) + text.decode(r.stderr), calls: Deno.readTextFileSync(`${dir}/calls`).trim().split('\n').filter(Boolean),
    sql: Deno.readTextFileSync(`${dir}/sql`), summary: Deno.readTextFileSync(`${dir}/summary`), left: [...Deno.readDirSync(tmp)].map((e) => e.name) };
}
const FILE = `${dir}/site-rows-2026-12-06.sql.gz.enc`;
const EX = { PROD_REF: 'prodref', DRILL_REF: 'drillref', DRILL_DB_URL: 'postgresql://postgres.drillref:pw@pooler.example.invalid:5432/postgres', SITE_ID: SITE, SITE_OUT: FILE, COPY_MADE: '2026-12-01T09:11:00Z' };

// The extract's guards: each stops before any call
for (const [label, env, says] of [
  ['a site that isn\'t an id', { SITE_ID: 'Larkspur' }, 'named by its id'],
  ['a drill project that is production', { DRILL_REF: 'prodref' }, 'The drill project is production'],
  ['a drill address pointing at production', { DRILL_DB_URL: 'postgresql://postgres.prodref:pw@pooler.example.invalid:5432/postgres' }, 'points at production'],
  ['a drill address that doesn\'t name the drill project', { DRILL_DB_URL: 'postgresql://postgres.someone:pw@pooler.example.invalid:5432/postgres' }, 'doesn\'t name the drill project'],
]) {
  const x = await sh('scripts/site-rows-extract.sh', { ...EX, ...env });
  ok(`the extract refuses ${label}, and runs nothing`, x.code === 1 && x.log.includes(says) && !x.calls.length, x.log.slice(-200));
}
for (const name of ['PROD_REF', 'DRILL_DB_URL', 'DRILL_REF', 'SITE_ID', 'SITE_OUT', 'BACKUP_PASSPHRASE']) {
  const x = await sh('scripts/site-rows-extract.sh', { ...EX, [name]: '' });
  ok(`the extract with no ${name} stops before anything`, x.code !== 0 && !x.calls.length);
}
let x = await sh('scripts/site-rows-extract.sh', { ...EX, STUB_FOUND: '0' });
ok('the extract: a site the copy doesn\'t have is said, and no file is written', x.code === 1 && x.log.includes('The copy has no site with the id') && !exists(FILE));
x = await sh('scripts/site-rows-extract.sh', EX);
ok('the extract writes the file, talking only to the drill database', x.code === 0 && exists(FILE) && x.calls.length === 3 && x.calls.every((c) => c.startsWith(`psql ${EX.DRILL_DB_URL} `)), `${x.code} ${exists(FILE)} ${x.calls.map((c) => c.slice(0, 70)).join(' | ')}`);
ok('…and logs counts and table names, never a row', x.log.includes('3 rows from 2 of the 3 tables with a site column') && x.log.includes('"public"."presence_pages": 2') && !x.log.includes(ROW_TEXT) && !x.left.length, x.log);
const sealed = Deno.readFileSync(FILE);
ok('…the file is ciphertext', text.decode(sealed.slice(0, 8)) === 'Salted__' && !text.decode(sealed).includes(ROW_TEXT));
const plain = text.decode((await new Deno.Command('bash', { args: ['-c', 'openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:P -in "$1" | gzip -dc', '_', FILE], env: { P: PASS, PATH: Deno.env.get('PATH') }, stdout: 'piped' }).output()).stdout);
ok('…opening to the site, each table\'s rows in the copy\'s own form, and its list',
  plain.startsWith(`-- Studio OS site rows\n-- site ${SITE}\n-- from drillref\n-- copy made 2026-12-01T09:11:00Z\n-- written `)
  && plain.includes(`COPY "public"."presence_pages" ("id", "site_id", "title") FROM stdin;\np1\t${SITE}\t${ROW_TEXT} home\np2\t${SITE}\t${ROW_TEXT} it's about us\n\\.\n`)
  && plain.includes('COPY "public"."presence_tasks" ("id", "site_id", "title") FROM stdin;\n\\.\n')
  && plain.endsWith('-- rows\t"public"."presence_sites"\t1\n-- rows\t"public"."presence_pages"\t2\n-- rows\t"public"."presence_tasks"\t0\n-- end of the site rows: 3 tables, 3 rows\n'), plain.slice(-300));

// The load's guards: each stops before any call
const LD = { PROD_REF: 'prodref', PROD_DB_URL: 'postgresql://postgres.prodref:pw@pooler.example.invalid:5432/postgres', SITE_FILE: FILE, PHRASE: `bring back ${SITE}` };
for (const [label, env, says] of [
  ['without the words', { PHRASE: SITE }, 'Type bring back, one space'],
  ['with the id in capitals', { PHRASE: `bring back ${SITE.replace(/1$/, 'A')}` }, 'Type bring back, one space'],
  ['with more after the id', { PHRASE: `bring back ${SITE}; and more` }, 'Type bring back, one space'],
  ['with a code that isn\'t a code', { CODE: 'yes' }, 'The code is the eight letters and numbers'],
  ['against a database that isn\'t production', { PROD_DB_URL: 'postgresql://postgres.drillref:pw@pooler.example.invalid:5432/postgres' }, 'isn\'t production\'s'],
  ['with no file', { SITE_FILE: `${dir}/none.enc` }, 'There is no file'],
]) {
  x = await sh('scripts/site-rows-load.sh', { ...LD, ...env });
  ok(`the load refuses a phrase or setting ${label}, and runs nothing`, x.code === 1 && x.log.includes(says) && !x.calls.length, x.log.slice(-200));
}
for (const name of ['PROD_REF', 'PROD_DB_URL', 'SITE_FILE', 'BACKUP_PASSPHRASE']) {
  x = await sh('scripts/site-rows-load.sh', { ...LD, [name]: '' });
  ok(`the load with no ${name} stops before anything`, x.code !== 0 && !x.calls.length);
}
x = await sh('scripts/site-rows-load.sh', { ...LD, PHRASE: `bring back ${OTHER}` });
ok('the load refuses a file of another site, and runs nothing', x.code === 1 && x.log.includes('The file holds another site\'s rows') && !x.calls.length);
x = await sh('scripts/site-rows-load.sh', { ...LD, BACKUP_PASSPHRASE: 'not-the-passphrase-'.repeat(3) });
ok('the load: a wrong passphrase opens nothing and runs nothing', x.code === 1 && x.log.includes('didn\'t open, or isn\'t whole') && !x.calls.length);

// The dry run's stream
const OUT = (lines) => Deno.writeTextFileSync(`${dir}/out.tsv`, lines.join('\n') + '\n');
OUT(['count\t"public"."presence_sites"\t1\t0', 'count\t"public"."presence_pages"\t2\t2', 'count\t"public"."presence_tasks"\t0\t0', 'code\t3F9A-0C21', 'end-of-run\tdry']);
x = await sh('scripts/site-rows-load.sh', LD);
const statements = x.sql.split('\n');
ok('the dry run: one call to production, the whole stream on its input', x.code === 0 && x.calls.length === 1 && x.calls[0].startsWith(`psql ${LD.PROD_DB_URL} -X -q -At -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -v SHOW_CONTEXT=never -f -`), x.log.slice(-400));
ok('…one transaction, triggers quiet, with time limits, and the site and the file\'s fingerprint kept for the checks',
  x.sql.startsWith('BEGIN;\nSET LOCAL session_replication_role = replica;\nSET LOCAL lock_timeout = \'10s\';\n') && x.sql.includes(`SET LOCAL site_rows.site = '${SITE}';`) && /SET LOCAL site_rows\.file = '[0-9a-f]{64}';/.test(x.sql) && x.sql.includes("SET LOCAL site_rows.want = '';"));
ok('…each table\'s rows go into a staging table of their own, with production\'s columns, never straight into production',
  x.sql.includes('CREATE TEMP TABLE site_rows_s2 ON COMMIT DROP AS SELECT "id", "site_id", "title" FROM "public"."presence_pages" WITH NO DATA;\n')
  && x.sql.includes(`COPY site_rows_s2 ("id", "site_id", "title") FROM stdin;\np1\t${SITE}\t${ROW_TEXT} home\np2\t${SITE}\t${ROW_TEXT} it's about us\n\\.\n`)
  && x.sql.includes(`INSERT INTO site_rows_map (n, tbl, key, cols) VALUES (2, '"public"."presence_pages"', 'site_id', '"id", "site_id", "title"');`)
  && x.sql.includes(`INSERT INTO site_rows_map (n, tbl, key, cols) VALUES (1, '"public"."presence_sites"', 'id', '"id", "name"');`)
  && !/^COPY "public"/m.test(x.sql));
ok('…a dry run ends in ROLLBACK and never commits', /\nROLLBACK;\nSELECT 'end-of-run' \|\| E'\\t' \|\| 'dry';\n$/.test(x.sql) && !/^\s*(COMMIT|END)(\s+(TRANSACTION|WORK))?\s*;\s*$/im.test(x.sql.replace(/DO \$site_rows\$[\s\S]*?END \$site_rows\$;/g, '')), x.sql.slice(-120));
ok('…it says what it would add and gives the code, with counts only', x.log.includes('It would add 2 rows to 1 tables:') && x.log.includes('"public"."presence_pages": would add 2 of the 2 rows in the file')
  && x.log.includes('The code for exactly these: 3F9A-0C21') && x.summary.includes('3F9A-0C21') && !x.log.includes(ROW_TEXT) && !x.summary.includes(ROW_TEXT) && !x.left.length, x.log);
ok('…nothing in a row is ever run: rows appear only inside their COPY blocks', statements.filter((l) => l.includes(ROW_TEXT)).every((l) => l.startsWith('p') || l.startsWith(SITE)));
OUT(['count\t"public"."presence_sites"\t1\t0', 'problem\t"public"."presence_sites"\twould point at rows production doesn\'t have, in public.clients\t1', 'end-of-run\tdry']);
x = await sh('scripts/site-rows-load.sh', LD);
ok('a dry run that finds a problem names it, gives no code and fails', x.code === 1 && x.log.includes('"public"."presence_sites" would point at rows production doesn\'t have, in public.clients: 1 rows') && x.log.includes('There is no code') && !x.log.includes('The code for exactly these'));
OUT(['count\t"public"."presence_sites"\t1\t0', 'end-of-run\tdry']);
x = await sh('scripts/site-rows-load.sh', LD);
ok('a dry run with nothing to add says so', x.code === 0 && x.log.includes('Dry run: nothing to add.'));
OUT(['count\t"public"."presence_sites"\t1\t0']);
x = await sh('scripts/site-rows-load.sh', LD);
ok('a dry run that never says it finished is a failure', x.code === 1 && x.log.includes('didn\'t finish'));

// The add's stream
OUT(['count\t"public"."presence_pages"\t2\t2', 'code\t3F9A-0C21', 'end-of-run\tadded']);
x = await sh('scripts/site-rows-load.sh', { ...LD, CODE: '3f9a0c21' });
ok('the add asks for the code it was given, in the dry run\'s form', x.code === 0 && x.sql.includes("SET LOCAL site_rows.want = '3F9A-0C21';"), x.log.slice(-300));
const tail = x.sql.slice(x.sql.indexOf("SELECT 'code'"));
ok('…it commits only after refusing problems, nothing to add, and a code that doesn\'t match',
  /RAISE EXCEPTION USING ERRCODE = 'DDSR1'[\s\S]*RAISE EXCEPTION USING ERRCODE = 'DDSR2'[\s\S]*RAISE EXCEPTION USING ERRCODE = 'DDSR3'[\s\S]*INSERT INTO public\.presence_change_events[\s\S]*\nCOMMIT;\n/.test(tail) && !tail.includes('ROLLBACK'));
ok('…and writes one line in the site\'s history: counts and the copy\'s day', tail.includes("'Brought back ' || sum(added) || ' rows of this site from the copy of the database made '") && x.sql.includes("SET LOCAL site_rows.copy_made = '2026-12-01';"));
ok('…it says what it added, with counts only', x.log.includes('Added 2 rows to 1 tables, in one go:') && x.log.includes('"public"."presence_pages": added 2 of the 2 rows in the file') && !x.log.includes(ROW_TEXT));
for (const [code, says] of [['DDSR3', 'The code doesn\'t match what this run found'], ['DDSR2', 'there is nothing to add'], ['DDSR1', 'can\'t be added as it is']]) {
  x = await sh('scripts/site-rows-load.sh', { ...LD, CODE: '3F9A-0C21', STUB_FAIL: `9999 ${code}` });
  ok(`the add stopped by ${code} says so in plain words, and never quotes the row psql quoted`, x.code === 1 && x.log.includes(says) && !x.log.includes(ROW_TEXT) && !x.summary.includes(ROW_TEXT), x.log.slice(-300));
}
const lineOf = (needle) => x.sql.split('\n').findIndex((l) => l.includes(needle)) + 1;
x = await sh('scripts/site-rows-load.sh', LD);
const at = lineOf('COPY site_rows_s2');
x = await sh('scripts/site-rows-load.sh', { ...LD, STUB_FAIL: `${at} 42P01` });
ok('a table production doesn\'t have is named by the line it stopped at', x.code === 1 && x.log.includes('Production has no table "public"."presence_pages", so nothing was added.') && !x.log.includes(ROW_TEXT), x.log.slice(-300));
x = await sh('scripts/site-rows-load.sh', { ...LD, STUB_FAIL: `${at} 22P02` });
ok('a value that doesn\'t fit names its table and the code only', x.code === 1 && x.log.includes('"public"."presence_pages"\'s rows couldn\'t be read in, error code 22P02,') && !x.log.includes(ROW_TEXT));
x = await sh('scripts/site-rows-load.sh', { ...LD, STUB_FAIL: '2 42501' });
ok('a setting production refuses stops it at the start', x.code === 1 && x.log.includes('Production refused a step in the start, error code 42501,'));

function exists(f) { try { return Deno.statSync(f).isFile; } catch { return false; } }
await Deno.remove(dir, { recursive: true });
const passed = results.filter((r) => r.p).length;
console.log(`\n════ ONE SITE'S ROWS (614): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
