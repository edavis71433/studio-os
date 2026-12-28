// ── database-copy.yml: every table's rows, encrypted as they are read (builder item 507) ──
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/database_copy_test.mjs
// Runs the copy job's real steps in order, the way GitHub does (bash -e, only that step's env),
// with `npx` swapped for a stand-in Supabase command line that prints a made-up dump, and real
// awk, gzip and openssl. Then loads the copy it made through the real scripts/restore-drill.sh,
// with a stand-in psql playing the drill project's database. No network, no secrets, nothing
// touches production. The rows here are made up; what is pinned is that a row never reaches
// the log, a readable file or the upload, that the copy opens to every row, and that the drill
// loads it in one go and checks every table against the copy's own list.

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };
const text = new TextDecoder();

// Just enough YAML for this file's shape: steps at 6 spaces, keys at 8, values at 10.
function parseSteps(yml) {
  const lines = yml.split('\n');
  const steps = [];
  for (let i = lines.indexOf('    steps:') + 1; i < lines.length; i++) {
    const m = lines[i].match(/^ {6}(- | {2})([\w-]+):\s*(.*)$/);
    if (!m) continue;
    if (m[1] === '- ') steps.push({ env: {}, with: {} });
    const step = steps[steps.length - 1];
    const [key, value] = [m[2], m[3]];
    if (key === 'env' || key === 'with') {
      while (/^ {10}\S/.test(lines[i + 1] ?? '')) {
        const [, k, v] = lines[++i].match(/^ {10}([\w-]+):\s*(.*)$/);
        step[key][k] = v;
      }
    } else if (key === 'run' && value === '|') {
      const body = [];
      while (i + 1 < lines.length && /^( {10}|$)/.test(lines[i + 1])) body.push(lines[++i].slice(10));
      step.run = body.join('\n') + '\n';
    } else {
      step[key] = value;
    }
  }
  return steps;
}

const WF = read('.github/workflows/database-copy.yml');
const COPY_JOB = WF.slice(WF.indexOf('\n  copy:\n'), WF.indexOf('\n  elsewhere:\n'));
const ELSEWHERE = WF.slice(WF.indexOf('\n  elsewhere:\n'));
const steps = parseSteps(COPY_JOB);
const PIN = WF.match(/^ {2}SUPABASE_CLI_VERSION: "(.+)"$/m)?.[1];
const FLAGS = WF.match(/openssl enc (-aes\S+ .*?) -salt/)?.[1] ?? '';
const secretsIn = (s) => [...s.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]);
const minuteOf = (yml) => { const m = yml.match(/^ {4}- cron: "(\d+) (\d+) \* \* \*"/m); return m ? +m[2] * 60 + +m[1] : NaN; };

// ── The workflow's shape ─────────────────────────────────────────────────────
ok('runs every day, and by hand', /^ {2}schedule:\n {4}- cron: "\d+ \d+ \* \* \*"/m.test(WF) && /^ {2}workflow_dispatch:$/m.test(WF));
ok('runs before the copy of the files, so that copy holds every file these rows point at', minuteOf(WF) < minuteOf(read('.github/workflows/storage-copy.yml')), `${minuteOf(WF)} < ${minuteOf(read('.github/workflows/storage-copy.yml'))}`);
ok('no token, and no checkout in the job that sees production\'s database address', /^permissions: \{\}$/m.test(WF) && !COPY_JOB.includes('actions/checkout'));
ok('it starts from main and nowhere else, then checks the passphrase', steps[0].name === 'Refuse from anywhere but main' && steps[1].name?.includes('passphrase') && secretsIn(JSON.stringify(steps[1].env)).join() === 'BACKUP_PASSPHRASE');
// builder item 1024: the day's own run stands on main, and does after that first step what it always did
ok('…after which the job\'s steps are the ones it always had, in their order', steps.slice(1).map((s) => s.name).join(' | ') === "Refuse to read production without a passphrase | Fetch the pinned Supabase command line | Copy every table's rows, encrypted as they are read | Keep the encrypted copy for 35 days (download it from this run's page)", steps.slice(1).map((s) => s.name).join(' | '));
ok('only the copy step sees the database address, and the job sees nothing else but the passphrase', steps.filter((s) => JSON.stringify(s.env).includes('SUPABASE_DB_URL')).length === 1 && secretsIn(COPY_JOB).every((n) => ['SUPABASE_DB_URL', 'BACKUP_PASSPHRASE'].includes(n)));
const upload = steps.find((s) => s.uses?.startsWith('actions/upload-artifact'));
ok('uploads only the encrypted file the copy names, and a missing one fails', upload?.with.name === 'database-encrypted' && upload.with.path === '${{ steps.copy.outputs.file }}' && upload.with['if-no-files-found'] === 'error');
ok('keeps each copy 35 days on the run page, uncompressed (it is gzipped before it is encrypted)', upload?.with['retention-days'] === '35' && upload.with['compression-level'] === '0');
ok('552: the second place is a job of its own, after the copy, with only the bucket\'s settings', /^ {4}needs: copy$/m.test(ELSEWHERE) && secretsIn(ELSEWHERE).every((n) => n.startsWith('COPY_')) && !ELSEWHERE.includes('BACKUP_PASSPHRASE') && ELSEWHERE.includes('name: database-encrypted') && ELSEWHERE.includes('bash scripts/copy-elsewhere.sh "${file:-$FROM/missing.enc}" database'));
ok('the same pinned command line as the release, never an unpinned one', PIN && PIN === read('.github/workflows/deploy.yml').match(/SUPABASE_CLI_VERSION: "(.+)"/)?.[1] && !/npx[^\n]*\bsupabase(?!@)/.test(WF), PIN);
ok('nothing can pass on its own failure', !WF.includes('continue-on-error'));
const DRILL = read('scripts/restore-drill.sh');
ok('the drill opens it with the same settings it is made with', FLAGS && DRILL.includes(`openssl enc -d ${FLAGS} -pass env:BACKUP_PASSPHRASE "$@"; }`) && (DRILL.match(/openssl enc/g) || []).length === 1, FLAGS);

// ── A stand-in Supabase command line, and made-up rows ───────────────────────
const dir = await Deno.makeTempDir({ prefix: 'database-copy-test-' });
const [bin, fix] = [`${dir}/bin`, `${dir}/fix`];
await Deno.mkdir(bin); await Deno.mkdir(fix);
// What `supabase db dump` prints: the roles, the structure, and (--data-only --use-copy) the rows
// as the pinned version's own script writes them. Two rows inside a table look like the copy's
// own list, to prove only lines outside the rows are read as the list.
const ROLES = 'SET default_transaction_read_only = off;\nSET client_encoding = \'UTF8\';\nRESET ALL;\n';
const SCHEMA = 'SET statement_timeout = 0;\nCREATE TABLE IF NOT EXISTS "public"."presence_sites" ("id" "text" NOT NULL, "name" "text");\nCREATE TABLE IF NOT EXISTS "public"."presence_empty" ("id" "text");\nCREATE TABLE IF NOT EXISTS "public"."odd""name" ("id" "text");\n';
const DATA = `SET session_replication_role = replica;

--
-- PostgreSQL database dump
--

-- \\restrict fakekey

SET statement_timeout = 0;

--
-- Data for Name: users; Type: TABLE DATA; Schema: auth; Owner: supabase_auth_admin
--

COPY "auth"."users" ("id", "email") FROM stdin;
u1\tsam.rivera@example.com
\\.


--
-- Data for Name: presence_sites; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY "public"."presence_sites" ("id", "name") FROM stdin;
s1\tROW-TEXT Larkspur Kitchen
-- rows\t"public"."presence_sites"
-- end of the copy: 9 tables, 9 rows\tROW-TEXT tricky
\\.


COPY "public"."presence_empty" ("id") FROM stdin;
\\.


COPY "public"."odd""name" ("id") FROM stdin;
o1
o2
\\.


--
-- PostgreSQL database dump complete
--

-- \\unrestrict fakekey

RESET ALL;
`;
const ROW_TEXT = ['ROW-TEXT', 'sam.rivera', 'Larkspur'];
const LIST = '-- rows\t"auth"."users"\t1\n-- rows\t"public"."presence_sites"\t3\n-- rows\t"public"."presence_empty"\t0\n-- rows\t"public"."odd""name"\t2\n-- end of the copy: 4 tables, 6 rows\n';
async function fixtures({ data = DATA, roles = ROLES } = {}) {
  await Deno.writeTextFile(`${fix}/roles.sql`, roles);
  await Deno.writeTextFile(`${fix}/schema.sql`, SCHEMA);
  await Deno.writeTextFile(`${fix}/data.sql`, data);
}
await Deno.writeTextFile(`${bin}/npx`, `#!/bin/bash
printf '%s\\n' "$*" >> "$STUB_CALLS"
case " $* " in *" --version "*) echo "2.122.0"; exit 0 ;; esac
part=schema
case " $* " in *" --role-only "*) part=roles ;; *" --data-only "*) part=data ;; esac
echo "Dumping $part from remote database..." >&2
if [ "$STUB_FAIL" = "$part" ]; then echo "pg_dump: error: connection to server was lost" >&2; exit 1; fi
cat "$STUB_FIX/$part.sql"
`, { mode: 0o755 });

const FAKE = {
  SUPABASE_DB_URL: 'postgresql://postgres.fakeref:fake-db-password@pooler.example.invalid:5432/postgres',
  BACKUP_PASSPHRASE: 'fake-passphrase-'.repeat(4),
};
// As the schedule starts it, unless `event` and `ref` say otherwise.
async function runCopy({ secrets = FAKE, fail = '', event = 'schedule', ref = 'refs/heads/main' } = {}) {
  const work = await Deno.makeTempDir({ dir, prefix: 'work-' });
  const tmp = await Deno.makeTempDir({ dir, prefix: 'tmp-' });
  const [calls, output, summary] = [`${dir}/calls`, `${dir}/output`, `${dir}/summary`];
  for (const f of [calls, output, summary]) await Deno.writeTextFile(f, '');
  const r = { work, tmp, log: '', failedAt: null, uploaded: null, calls: [], files: [], output: '', summary: '' };
  for (const step of steps) {
    if (!step.run) {
      if (step.uses?.startsWith('actions/upload-artifact')) r.uploaded = step.with.path.replace('${{ steps.copy.outputs.file }}', (Deno.readTextFileSync(output).match(/^file=(.*)$/m) ?? [])[1] ?? '');
      continue;
    }
    const env = { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: dir, TMPDIR: tmp, SUPABASE_CLI_VERSION: PIN,
      GITHUB_EVENT_NAME: event, GITHUB_REF: ref, STUB_CALLS: calls, STUB_FIX: fix, STUB_FAIL: fail, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary };
    for (const [k, v] of Object.entries(step.env)) {
      const secret = v.match(/secrets\.(\w+)/)?.[1];
      env[k] = secret ? (secrets[secret] ?? '') : v === '${{ github.ref }}' ? ref : v;
    }
    await Deno.writeTextFile(`${dir}/step.sh`, step.run);
    const { code, stdout, stderr } = await new Deno.Command('bash', { args: ['-e', `${dir}/step.sh`], cwd: work, env, clearEnv: true, stdout: 'piped', stderr: 'piped' }).output();
    r.log += text.decode(stdout) + text.decode(stderr);
    if (code !== 0) { r.failedAt = step.name ?? step.run; break; }
  }
  r.files = [...Deno.readDirSync(work)].map((e) => e.name);
  r.calls = Deno.readTextFileSync(calls).trim().split('\n').filter(Boolean);
  r.output = Deno.readTextFileSync(output); r.summary = Deno.readTextFileSync(summary);
  return r;
}
const open = async (file, pass) => {
  const r = await new Deno.Command('bash', { args: ['-c', `openssl enc -d ${FLAGS} -pass env:P -in "$1" | gzip -dc`, '_', file], env: { P: pass, PATH: Deno.env.get('PATH') }, stdout: 'piped', stderr: 'null' }).output();
  return { code: r.code, body: text.decode(r.stdout) };
};
// Every file under a folder, as text, for the "nothing readable is written" checks.
const allFiles = (d) => [...Deno.readDirSync(d)].flatMap((e) => e.isDirectory ? allFiles(`${d}/${e.name}`) : e.isFile ? [`${d}/${e.name}`] : []);
const holdsRows = (files) => files.filter((f) => { const t = text.decode(Deno.readFileSync(f)); return ROW_TEXT.some((w) => t.includes(w)); });

// ── A copy ───────────────────────────────────────────────────────────────────
await fixtures();
const r = await runCopy();
const day = new Date().toISOString().slice(0, 10);
const file = `database-${day}.sql.gz.enc`;
ok('a copy: one encrypted file, named for the day, handed to the upload, and nothing else left behind', r.failedAt === null && r.files.join() === file && r.uploaded === file && r.output.trim() === `file=${file}` && !allFiles(r.tmp).length, `${r.failedAt ?? ''} ${r.files.join()} ${allFiles(r.tmp).join()}`);
ok('…the command line fetched once, then three dumps in order: the roles, the structure, the rows', r.calls.length === 4 && r.calls[0] === `--yes supabase@${PIN} --version`
  && r.calls[1] === `--yes supabase@${PIN} db dump --db-url ${FAKE.SUPABASE_DB_URL} --role-only` && r.calls[2] === `--yes supabase@${PIN} db dump --db-url ${FAKE.SUPABASE_DB_URL}`
  && r.calls[3] === `--yes supabase@${PIN} db dump --db-url ${FAKE.SUPABASE_DB_URL} --data-only --use-copy --exclude public.presence_google_reviews`, r.calls.join(' | '));
ok('…and never into a file: each dump goes straight on to openssl', !r.calls.some((c) => / -f\b|--file\b/.test(c)));
const cipher = Deno.readFileSync(`${r.work}/${file}`);
ok('…the upload is ciphertext', text.decode(cipher.slice(0, 8)) === 'Salted__' && !ROW_TEXT.some((w) => text.decode(cipher).includes(w)));
const opened = await open(`${r.work}/${file}`, FAKE.BACKUP_PASSPHRASE);
const made = opened.body.match(/^-- Studio OS database copy, made (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ)$/m)?.[1];
ok('…which opens with the passphrase to the roles, the structure and every row, in the order a restore loads them', opened.code === 0 && opened.body.startsWith(`${ROLES}${SCHEMA}SET session_replication_role = replica;\n${DATA}`));
ok('…ending with its own list of every table\'s rows, the rows that only look like the list not counted', !!made && opened.body.endsWith(`-- Studio OS database copy, made ${made}\n${LIST}`), opened.body.slice(-400));
ok('…and a wrong passphrase doesn\'t open it', (await open(`${r.work}/${file}`, 'not-the-passphrase-at-all-0123456789')).code !== 0);
ok('the log and the summary give counts, never a row, the address or the passphrase', r.log.includes('Copied 4 tables, 6 rows, with the structure and the roles, into one encrypted file of') && r.summary.includes('Kept 35 days')
  && !ROW_TEXT.some((w) => r.log.includes(w) || r.summary.includes(w)) && !r.log.includes(FAKE.SUPABASE_DB_URL) && !r.log.includes('fake-db-password') && !r.log.includes(FAKE.BACKUP_PASSPHRASE));
ok('no readable row was written anywhere: the only file holding one is the stand-in\'s own made-up dump', !holdsRows(allFiles(dir).filter((f) => !f.startsWith(fix))).length, holdsRows(allFiles(dir).filter((f) => !f.startsWith(fix))).join());

// ── It refuses, and stops, when it should ────────────────────────────────────
for (const [label, secrets] of [['missing', { SUPABASE_DB_URL: FAKE.SUPABASE_DB_URL }], ['short', { ...FAKE, BACKUP_PASSPHRASE: 'too-short' }]]) {
  const x = await runCopy({ secrets });
  ok(`a ${label} passphrase stops the run before production is read`, x.failedAt === steps[1].name && x.calls.length === 0 && x.files.length === 0);
}
{ // builder item 1024
  const away = await runCopy({ event: 'workflow_dispatch', ref: 'refs/heads/try-it' }), byHand = await runCopy({ event: 'workflow_dispatch' });
  ok('started anywhere but on main it stops at its first step: production isn\'t read and nothing is made', away.failedAt === steps[0].name && away.calls.length === 0 && away.files.length === 0 && away.log.includes('Run this from main. Nothing was done.'));
  ok('…and by hand from main it makes the copy the schedule makes', byHand.failedAt === null && byHand.files.join() === file && byHand.calls.join() === r.calls.join());
}
for (const part of ['roles', 'schema', 'data']) {
  const x = await runCopy({ fail: part });
  ok(`a dump that fails (${part}) stops the run: no file is left to upload, and it says so`, x.failedAt?.includes('Copy every table') && x.files.length === 0 && x.log.includes('The copy stopped part-way') && !ROW_TEXT.some((w) => x.log.includes(w)), `${x.failedAt} ${x.files.join()}`);
}
await fixtures({ data: DATA.slice(0, DATA.indexOf('o2\n')) });
let x = await runCopy();
ok('a dump cut off inside a table is refused, and no file is left', x.failedAt?.includes('Copy every table') && x.files.length === 0 && x.log.includes('The copy stopped part-way'));
await fixtures({ data: 'SET session_replication_role = replica;\nRESET ALL;\n' });
x = await runCopy();
ok('a dump with no rows at all is refused, and no file is left', x.failedAt?.includes('Copy every table') && x.files.length === 0 && x.log.includes('holds no rows at all'));
await fixtures();

// ── The drill loads it (scripts/restore-drill.sh, a stand-in drill database) ─────
// The stand-in psql logs each call, keeps what a load sends (its own "database"), and answers
// the drill's reads from it. STUB_LOAD_ERROR answers a load with an error as wordy as psql can
// be, quoting a row, to prove the drill passes on only the line, the code and the table's name. Of Supabase's
// own tables it has the three below, as a new project does, whatever the copy holds.
const db = `${dir}/drill-db`;
await Deno.mkdir(db);
await Deno.writeTextFile(`${bin}/psql`, `#!/usr/bin/env python3
import os, re, sys
args = sys.argv[1:]
with open(os.environ['STUB_CALLS'], 'a') as f: f.write('psql ' + ' '.join(args) + '\\n')
db = os.environ['STUB_DB']
THEIRS = [('"auth"."users"', ['"id"', '"email"'], 1), ('"storage"."buckets"', ['"id"'], 1), ('"storage"."buckets_vectors"', ['"id"'], 0)]
def counts():
    c, name = {t: 0 for t, _, _ in THEIRS}, None
    try: lines = open(os.path.join(db, 'loaded.sql'), encoding='utf-8').read().split('\\n')
    except FileNotFoundError: return c
    for line in lines:
        if name is not None:
            if line == '\\\\.': name = None
            else: c[name] += 1
            continue
        m = re.match(r'^COPY ("(?:[^"]|"")+"\\."(?:[^"]|"")+") .* FROM stdin;$', line)
        if m: name = m.group(1); c.setdefault(name, 0)
    return c
if '-f' in args and args[args.index('-f') + 1] == '-':
    open(os.path.join(db, 'loaded.sql'), 'wb').write(sys.stdin.buffer.read())
    at = os.environ.get('STUB_LOAD_ERROR')
    if at:
        sys.stderr.write('psql:<stdin>:' + at + ': ERROR:  23505\\nDETAIL:  Key (email)=(sam.rivera@example.com) already exists.\\nCONTEXT:  COPY users, line 1: "u1 sam.rivera@example.com"\\n')
        sys.exit(3)
    sys.exit(0)
if '-f' in args and args[args.index('-f') + 1].endswith('its-own.sql'):
    for t, cols, may in THEIRS:
        for col in cols: print('\\t'.join([t, col, 'taken', str(may)]))
    sys.exit(0)
if '-f' in args:
    c, drop = counts(), os.environ.get('STUB_DROP', '')
    for v in re.findall(r"\\(\\d+, '((?:[^']|'')*)'\\)", open(args[args.index('-f') + 1]).read()):
        v = v.replace("''", "'")
        print(c[v] - (1 if v == drop else 0) if v in c else -1)
    sys.exit(0)
joined = ' '.join(args)
if 'information_schema.tables' in joined: print('0')
elif 'cron.job where active' in joined: print(os.environ.get('STUB_JOBS_ON', '0'))
`, { mode: 0o755 });
const DRILL_SH = decodeURIComponent(new URL('scripts/restore-drill.sh', ROOT).pathname);
const DRILL_URL = 'postgresql://postgres.drillref:pw@pooler.example.invalid:5432/postgres';
const copyFile = `${r.work}/${file}`;
async function drill({ archive = copyFile, pass = FAKE.BACKUP_PASSPHRASE, ...stub } = {}) {
  const tmp = await Deno.makeTempDir({ dir, prefix: 'drill-' });
  await Deno.remove(`${db}/loaded.sql`).catch(() => {});
  await Deno.writeTextFile(`${dir}/calls`, '');
  const { code, stdout, stderr } = await new Deno.Command('bash', {
    args: [DRILL_SH], cwd: tmp, stdout: 'piped', stderr: 'piped', clearEnv: true,
    env: { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: dir, TMPDIR: tmp, STUB_CALLS: `${dir}/calls`, STUB_DB: db,
      PROD_REF: 'prodref', DRILL_DB_URL: DRILL_URL, DRILL_REF: 'drillref', SUPABASE_ACCESS_TOKEN: 'sbp_fake',
      DB_ARCHIVE: archive, ARCHIVE: `${tmp}/no-files-copy.enc`, BACKUP_PASSPHRASE: pass, ...stub },
  }).output();
  let loaded = null; try { loaded = Deno.readTextFileSync(`${db}/loaded.sql`); } catch { /* nothing was loaded */ }
  return { code, tmp, log: text.decode(stdout) + text.decode(stderr), loaded, calls: Deno.readTextFileSync(`${dir}/calls`).trim().split('\n').filter(Boolean) };
}
let d = await drill();
ok('the drill opens the copy and says what it holds, by counts', d.log.includes(`The copy of the database, made ${made}, opened: 4 tables, 6 rows.`), d.log.slice(0, 600));
const OFF = 'DO $drill$ DECLARE j record; BEGIN IF to_regclass(\'cron.job\') IS NOT NULL THEN FOR j IN SELECT jobid FROM cron.job WHERE active LOOP PERFORM cron.alter_job(job_id := j.jobid, active := false); END LOOP; END IF; END $drill$;';
ok('…loads it in one go: BEGIN, the whole copy, its scheduled jobs switched off, COMMIT', d.loaded === `BEGIN;\n${opened.body}RESET ALL;\n${OFF}\nCOMMIT;\n`, (d.loaded ?? '').slice(-400));
ok('952: …through pg_cron\'s own function: a Supabase project\'s owner may read cron.job but not write to it, so an UPDATE stops the whole load', !/UPDATE\s+cron\.job/i.test((d.loaded ?? '') + DRILL.replace(/^\s*#.*$/gm, '')));
ok('…checks every table holds the rows the copy says, and that the jobs are off', d.log.includes('Loaded into the drill project in one go') && d.log.includes('Tables holding the rows the copy says: 4 of 4.') && d.log.includes('The copy\'s scheduled jobs are switched off in the drill project, so it calls nothing.'));
ok('…then goes on to the files (here there is no copy of them, so it stops there)', d.code === 1 && d.log.includes('── Opening the newest copy of the uploaded files ──'));
ok('…talking only to the drill database: never production, never the Supabase command line', d.calls.length > 0 && d.calls.every((c) => c.startsWith(`psql ${DRILL_URL} `)), d.calls.map((c) => c.slice(0, 60)).join(' | '));
ok('…and no readable row reaches its log or any file it writes', !ROW_TEXT.some((w) => d.log.includes(w)) && !holdsRows(allFiles(d.tmp)).length, holdsRows(allFiles(d.tmp)).join());
const lines = opened.body.split('\n').length - 1;
d = await drill({ STUB_LOAD_ERROR: '12' });
ok('a load that fails says the line, the error code and the last name the structure gave, never the row or the message', d.code === 1 && d.log.includes(`stopped at line 12 of ${lines + 1} (error code 23505), in the structure, at or after "public"."odd""name". Nothing was kept: it loads in one go.`) && !ROW_TEXT.some((w) => d.log.includes(w)) && !d.log.includes('already exists') && !holdsRows(allFiles(d.tmp)).length, d.log.slice(-300));
ok('…and stops there, before counting anything', !d.calls.some((c) => / -f \S*count\.sql/.test(c)));
d = await drill({ STUB_LOAD_ERROR: String(opened.body.split('\n').findIndex((l) => l.startsWith('s1\t')) + 2) });
ok('…and one that fails in a table\'s rows names the table', d.code === 1 && d.log.includes('(error code 23505), in the rows of public.presence_sites. Nothing was kept') && !ROW_TEXT.some((w) => d.log.includes(w)), d.log.slice(-300));
d = await drill({ STUB_LOAD_ERROR: String(lines + 4) });
ok('if the scheduled jobs can\'t be switched off, nothing is kept and it says so', d.code === 1 && d.log.includes('its scheduled jobs couldn\'t be switched off in the drill project (error code 23505), so nothing was kept'));
d = await drill({ STUB_DROP: '"public"."presence_sites"' });
ok('a table that came back short is named, and fails the drill', d.code === 1 && d.log.includes('Tables holding the rows the copy says: 3 of 4.') && d.log.includes('  differs: "public"."presence_sites"') && d.log.includes('1 tables in the drill project don\'t hold the rows the copy says') && !ROW_TEXT.some((w) => d.log.includes(w)));
d = await drill({ STUB_JOBS_ON: '2' });
ok('scheduled jobs left on fail the drill, and it says to delete the project', d.code === 1 && d.log.includes('2 of the copy\'s scheduled jobs are still on in the drill project. Delete the drill project now.'));
d = await drill({ pass: 'not-the-passphrase-at-all-0123456789' });
ok('a wrong passphrase: it says so, and loads nothing', d.code === 1 && d.log.includes('The copy of the database didn\'t open, or isn\'t whole') && d.loaded === null && !d.calls.some((c) => c.endsWith(' -q -f -')));
// A copy cut short: the first part of its compressed bytes, encrypted again.
const cut = `${dir}/cut.sql.gz.enc`;
const gz = (await new Deno.Command('bash', { args: ['-c', `openssl enc -d ${FLAGS} -pass env:P -in "$1"`, '_', copyFile], env: { P: FAKE.BACKUP_PASSPHRASE, PATH: Deno.env.get('PATH') }, stdout: 'piped' }).output()).stdout;
await Deno.writeFile(`${dir}/cut.gz`, gz.slice(0, Math.floor(gz.length * 0.6)));
await new Deno.Command('bash', { args: ['-c', `openssl enc ${FLAGS} -salt -pass env:P -in "$1" -out "$2"`, '_', `${dir}/cut.gz`, cut], env: { P: FAKE.BACKUP_PASSPHRASE, PATH: Deno.env.get('PATH') } }).output();
await Deno.remove(`${dir}/cut.gz`);
d = await drill({ archive: cut });
ok('a copy cut short: it says it isn\'t whole, and loads nothing', d.code === 1 && d.log.includes('isn\'t whole') && d.loaded === null);

// ── Builder item 952: Supabase's own empty tables stay out of the load ───────
// Two of its storage tables can be read but not written to by the project's owner, and a COPY into
// them is refused even with no rows. So a table that isn't ours and holds nothing is left out of the
// load, its two lines left blank so the line a failed load names is still the copy's own.
const THEIRS = 'COPY "storage"."buckets_vectors" ("id") FROM stdin;\n\\.\n\n\nCOPY "storage"."buckets" ("id") FROM stdin;\npresence-media\n\\.\n\n\n';
await fixtures({ data: DATA.replace('COPY "public"."presence_empty"', `${THEIRS}COPY "public"."presence_empty"`) });
const v = await runCopy();
const vOpened = v.failedAt === null ? await open(`${v.work}/${file}`, FAKE.BACKUP_PASSPHRASE) : { body: '' };
d = await drill({ archive: `${v.work}/${file}` });
ok('952: a table of Supabase\'s own that the copy holds no rows for is left out of the load, and nothing else is', vOpened.body.includes(THEIRS) && d.loaded === `BEGIN;\n${vOpened.body.replace('COPY "storage"."buckets_vectors" ("id") FROM stdin;\n\\.\n', '\n\n')}RESET ALL;\n${OFF}\nCOMMIT;\n`
  && d.loaded.includes('COPY "storage"."buckets" ("id") FROM stdin;\npresence-media\n\\.\n') && d.loaded.includes('COPY "public"."presence_empty" ("id") FROM stdin;\n\\.\n'), (d.loaded ?? '').slice(0, 1500));
ok('…so the lines of a load are still the copy\'s, and the table is still looked for after it', d.loaded?.split('\n').length === vOpened.body.split('\n').length + 4 && d.log.includes('opened: 6 tables, 7 rows.') && d.log.includes('Tables holding the rows the copy says: 6 of 6.\n'), d.log.slice(0, 900));

// ── What production's newer Supabase has and the new project hasn't ──────────
// Supabase moves each project on in its own time. A real restore goes on without what isn't there, says what it
// was and whether the copy held something in it, and every other value comes back. The copy keeps the rest.
const NEWER = 'COPY "auth"."newer_marks" ("id") FROM stdin;\nm1\nm2\n\\.\n\n\nCOPY "storage"."newer_list" ("id") FROM stdin;\n\\.\n\n\n';
await fixtures({ data: DATA.replace('COPY "auth"."users" ("id", "email") FROM stdin;\nu1\tsam.rivera@example.com\n', `${NEWER}COPY "auth"."users" ("id", "newer_note", "email", "newer_flag") FROM stdin;\nu1\tROW-TEXT note\tsam.rivera@example.com\t\\N\n`) });
const w = await runCopy();
d = await drill({ archive: `${w.work}/${file}` });
ok('a project whose Supabase is behind production\'s: everything it can hold is loaded, and the drill goes on', d.loaded?.includes('COPY "auth"."users" ("id", "email") FROM stdin;\nu1\tsam.rivera@example.com\n\\.\n') && !d.loaded.slice(0, d.loaded.indexOf('-- Studio OS database copy')).includes('newer_') && !d.loaded.includes('ROW-TEXT note')
  && d.log.includes('Tables holding the rows the copy says: 4 of 4. The copy has 6: the others are named above.') && d.log.includes('── Opening the newest copy of the uploaded files ──'), d.log.slice(0, 1500));
ok('…and it names each thing left out, with how many rows held something in it, and never what', ['Left out, because the drill project\'s Supabase doesn\'t have it: auth.users.newer_note (1 rows hold something in it). The copy still has it.', 'Not in the drill project\'s Supabase, and the copy holds nothing in it: auth.users.newer_flag.',
  'Left out, because the drill project\'s Supabase doesn\'t have it: auth.newer_marks (2 rows hold something in it). The copy still has it.', 'Not in the drill project\'s Supabase, and the copy holds nothing in it: storage.newer_list.'].every((l) => d.log.split('\n').includes(l)) && !ROW_TEXT.some((x) => d.log.includes(x)), d.log.slice(0, 1500));
ok('…its lines still the copy\'s', d.loaded?.split('\n').length === (await open(`${w.work}/${file}`, FAKE.BACKUP_PASSPHRASE)).body.split('\n').length + 4);
// A right one of Supabase's own roles was given: a project's owner may give nobody one, so it is passed over and named. One of ours goes in as it is.
const OURS = 'GRANT SET ON PARAMETER "log_min_messages" TO "studio_helper";\n', THEIR_RIGHT = 'GRANT SET ON PARAMETER "log_min_messages" TO "supabase_realtime_admin";\n';
await fixtures({ roles: ROLES.replace('RESET ALL;', `${THEIR_RIGHT}${OURS}RESET ALL;`) });
const withRights = await runCopy();
d = await drill({ archive: `${withRights.work}/${file}` });
ok('a right one of Supabase\'s own roles has is left out and named, and one of ours is not', d.loaded?.includes(`\n\n${OURS}RESET ALL;\n`) && !d.loaded.includes(THEIR_RIGHT)
  && d.log.split('\n').includes('Left out, because every project\'s Supabase gives its own roles these itself: the right to change a setting, log_min_messages for supabase_realtime_admin.'), d.log.slice(0, 900));
await fixtures();

// ── Builder item 545: the copies of Google reviews are left out ──────────────
// Google lets them be kept 30 days at most, and a copy is kept 35. The pinned command line turns
// --exclude into pg_dump's --exclude-table (its --dry-run prints that), so production never sends
// those rows, and the copies above, without them, drill as 4 of 4. Here the stand-in sends them
// anyway, as a command line that ignored the flag would: the copy still holds none of them.
const GOOGLE_WORDS = 'GOOGLE-WORDS';
const GOOGLE_BLOCK = `COPY "public"."presence_google_reviews" ("site_id", "review_id", "comment") FROM stdin;\ns1\tAbCd1234\t${GOOGLE_WORDS} Lovely porch\ns1\tEfGh5678\t${GOOGLE_WORDS} Quick and kind\n\\.\n\n\n`;
ok('545: the rows left out are named once, as the dump writes them, and only in the data dump', (WF.match(/--exclude public\.presence_google_reviews/g) || []).length === 1 && WF.includes(`-v leave='"public"."presence_google_reviews"'`) && /--data-only --use-copy --exclude public\.presence_google_reviews;/.test(WF));
await fixtures({ data: DATA.replace('COPY "public"."presence_empty"', `${GOOGLE_BLOCK}COPY "public"."presence_empty"`) });
const g = await runCopy();
const gFile = `${g.work}/${file}`;
const gOpened = g.failedAt === null ? await open(gFile, FAKE.BACKUP_PASSPHRASE) : { code: 1, body: '' };
ok('545: the structure dump keeps the table; the data dump asks for its rows to be left out', g.calls[2] === `--yes supabase@${PIN} db dump --db-url ${FAKE.SUPABASE_DB_URL}` && g.calls[3]?.endsWith(' --data-only --use-copy --exclude public.presence_google_reviews'), g.calls.join(' | '));
ok('…a dump that sends them anyway still makes a copy, and it holds none of them: the table is there, empty', g.failedAt === null && gOpened.code === 0 && !gOpened.body.includes(GOOGLE_WORDS)
  && gOpened.body.includes('COPY "public"."presence_google_reviews" ("site_id", "review_id", "comment") FROM stdin;\n\\.\n') && gOpened.body.includes('o1\no2\n\\.\n'), g.failedAt ?? gOpened.body.slice(-300));
ok('…its own list says 0 for that table, and the totals count only what was copied', gOpened.body.includes('-- rows\t"public"."presence_google_reviews"\t0\n') && gOpened.body.endsWith('-- end of the copy: 5 tables, 6 rows\n') && g.log.includes('Copied 5 tables, 6 rows'), gOpened.body.slice(-300));
ok('…the run warns with a count, never the words; the summary says they are left out on purpose', g.log.includes('The dump sent 2 rows of Google reviews even though they are left out. They were dropped, not copied.')
  && !g.log.includes(GOOGLE_WORDS) && !g.summary.includes(GOOGLE_WORDS) && g.summary.includes('Left out on purpose: the copies of Google reviews'));
ok('…and a dump that leaves them out, as the real one does, gives no warning', r.failedAt === null && !r.log.includes('rows of Google reviews'));
d = await drill({ archive: gFile });
ok('545: the drill loads that copy and finds every table holding what the copy says, the Google one empty', d.log.includes('opened: 5 tables, 6 rows.') && d.log.includes('Tables holding the rows the copy says: 5 of 5.') && !d.log.includes(GOOGLE_WORDS), d.log.slice(0, 800));
ok('…and no Google words were written anywhere: not the copy, not the drill database, not a log', !allFiles(dir).filter((f) => !f.startsWith(fix)).some((f) => text.decode(Deno.readFileSync(f)).includes(GOOGLE_WORDS)));
await fixtures();

await Deno.remove(dir, { recursive: true });
const passed = results.filter((x) => x.p).length;
console.log(`\n════ DATABASE COPY (507): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
