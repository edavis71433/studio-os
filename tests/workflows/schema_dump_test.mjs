// ── schema-dump.yml: what a public repo needs from it ────────────────────────
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/schema_dump_test.mjs
// Runs the workflow's real step scripts in order, the way GitHub does (bash -e,
// only that step's env), with `npx` swapped for a stub that writes a fixture
// dump. No network, no secrets, nothing touches production. It lives outside
// tests/presence because ci-pure-tests.sh gives those suites no --allow-run.

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };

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

const WORKFLOW = read('.github/workflows/schema-dump.yml');
const steps = parseSteps(WORKFLOW);
const PIN = WORKFLOW.match(/^ {2}SUPABASE_CLI_VERSION: "(.+)"$/m)?.[1];
const FLAGS = WORKFLOW.match(/openssl enc (-aes\S+ .*?) -salt/)?.[1] ?? '';
const DUMP_FILE = '00-schema-foundation.sql';
const FAKE = {
  SUPABASE_DB_URL: 'postgresql://postgres.fakeref:fake-db-password@pooler.example.invalid:6543/postgres',
  BACKUP_PASSPHRASE: 'fake-passphrase-'.repeat(4),
};

const STUB_NPX = `#!/bin/bash
printf '%s\\n' "$*" >> "$STUB_CALLS"
[ "$STUB_EXIT" = "0" ] || exit "$STUB_EXIT"
while [ $# -gt 0 ]; do [ "$1" = "-f" ] && out=$2; shift; done
cp "$STUB_DUMP" "$out"
`;

// As the schedule starts it, unless `event` and `ref` say otherwise.
async function runWorkflow({ dump, secrets = FAKE, cliExit = 0, event = 'schedule', ref = 'refs/heads/main' }) {
  const dir = await Deno.makeTempDir({ prefix: 'schema-dump-test-' });
  const [bin, work] = [`${dir}/bin`, `${dir}/work`];
  await Deno.mkdir(bin);
  await Deno.mkdir(work);
  await Deno.writeTextFile(`${bin}/npx`, STUB_NPX, { mode: 0o755 });
  await Deno.writeTextFile(`${dir}/dump.sql`, dump);

  const r = { work, log: '', failedAt: null, uploaded: null, calls: [], files: [] };
  for (const step of steps) {
    // builder item 508: the keys job asks Supabase and Netlify, so deploy_gate_test.mjs runs its lines
    // against a stand-in; the dump and its copy don't wait for it
    if (step.id === 'keys-work') continue;
    if (!step.run) {
      if (step.uses?.startsWith('actions/upload-artifact')) r.uploaded = step.with.path;
      continue;
    }
    const env = {
      PATH: `${bin}:${Deno.env.get('PATH')}`,
      TMPDIR: dir,
      SUPABASE_CLI_VERSION: PIN,
      GITHUB_EVENT_NAME: event, GITHUB_REF: ref,
      STUB_DUMP: `${dir}/dump.sql`,
      STUB_CALLS: `${dir}/calls`,
      STUB_EXIT: String(cliExit),
    };
    for (const [k, v] of Object.entries(step.env)) {
      const secret = v.match(/secrets\.(\w+)/)?.[1];
      env[k] = secret ? (secrets[secret] ?? '') : v === '${{ github.ref }}' ? ref : v;
    }
    await Deno.writeTextFile(`${dir}/step.sh`, step.run);
    const { code, stdout, stderr } = await new Deno.Command('bash', {
      args: ['-e', `${dir}/step.sh`], cwd: work, env, clearEnv: true, stdout: 'piped', stderr: 'piped',
    }).output();
    const text = new TextDecoder();
    r.log += text.decode(stdout) + text.decode(stderr);
    if (code !== 0) { r.failedAt = step.name; break; }
  }
  r.files = [...Deno.readDirSync(work)].map((e) => e.name);
  try { r.calls = Deno.readTextFileSync(`${dir}/calls`).trim().split('\n'); } catch { /* the CLI never ran */ }
  return r;
}

// ── Static: the pin, the secrets each step can see, what gets uploaded ───────
for (const f of ['deploy', 'rollback', 'schema-dump']) {
  const yml = read(`.github/workflows/${f}.yml`);
  ok(`${f}.yml pins the same CLI`, PIN && yml.includes(`SUPABASE_CLI_VERSION: "${PIN}"`), PIN);
  ok(`${f}.yml never runs an unpinned supabase`, !/npx[^\n]*\bsupabase(?!@)/.test(yml));
}
const named = (word) => steps.find((s) => s.name?.includes(word));
ok('it starts from main and nowhere else, then checks the passphrase', steps[0].name === 'Refuse from anywhere but main' && steps[1].name?.includes('passphrase'));
// builder item 1024: the week's own run stands on main, and does after that first step what it always did
ok('…after which the job\'s steps are the ones it always had, in their order', steps.slice(1, 6).map((s) => s.name).join(' | ') === 'Refuse to read production without a passphrase | Dump schema (structure only, no data) | Data-leak guard (reports the check and line numbers, never the text) | Encrypt the dump | Upload the encrypted dump (download from the run page)', steps.slice(1, 6).map((s) => s.name).join(' | '));
ok('only the dump step sees the production URL', steps.filter((s) => s.env.DB_URL).length === 1 && named('Dump schema').env.DB_URL.includes('SUPABASE_DB_URL'));
ok('the dump and guard steps do not see the passphrase', !named('Dump schema').env.BACKUP_PASSPHRASE && !named('guard').env.BACKUP_PASSPHRASE);
ok('the guard step sees no secrets', Object.keys(named('guard').env).length === 0);
ok('no checkout, so no repo code runs beside the production URL', !steps.some((s) => s.uses?.startsWith('actions/checkout')));
ok('the job has no GitHub token permissions', /^permissions: \{\}$/m.test(WORKFLOW));
// Builder item 508: the keys a release and the undo need are tried every week, in a job of their own
const keysStep = steps.find((s) => s.id === 'keys-work');
ok('the keys a release needs are tried every week', !!keysStep && !!keysStep.run?.includes('ask "$SUPABASE_ACCESS_TOKEN"') && !!keysStep.run?.includes('ask "$NETLIFY_AUTH_TOKEN"'));
ok('…seeing the two keys, the project and the site, never the production URL or the passphrase', !!keysStep && Object.keys(keysStep.env).sort().join() === 'NETLIFY_AUTH_TOKEN,NETLIFY_SITE_ID,PROJECT_REF,SUPABASE_ACCESS_TOKEN');
ok('…in a job of its own that nothing waits for, right after its own first step', /\n {2}keys:\n {4}runs-on: ubuntu-latest\n {4}timeout-minutes: 5\n {4}steps:\n {6}- name: Refuse from anywhere but main\n(?: {8,}.*\n)+\n {6}- name: Keys work\n/.test(WORKFLOW) && !/needs: \[?[\w, -]*\bkeys\b/.test(WORKFLOW));
const upload = steps.find((s) => s.uses?.startsWith('actions/upload-artifact'));
ok('only the encrypted file is uploaded, and a missing file fails', upload.with.path === `${DUMP_FILE}.enc` && upload.with['if-no-files-found'] === 'error');
ok('no step prints the dump', !steps.some((s) => s.run && new RegExp(`\\b(head|tail|cat)\\b[^\\n]*${DUMP_FILE}`).test(s.run)));
const runbook = read('docs/RUN-SHEET.md');   // builder item 422: the one run sheet says how to open a copy
ok('the runbook decrypts with the same flags', FLAGS && runbook.includes(`openssl enc -d ${FLAGS} -pass env:`) && WORKFLOW.includes(`openssl enc -d ${FLAGS} -pass env:`), FLAGS);
ok('the run sheet names the passphrase and how to set it', runbook.includes('`BACKUP_PASSPHRASE`'));
ok('it runs every week, and by hand', /^ {2}schedule:\n {4}- cron: "\d+ \d+ \* \* \d"/m.test(WORKFLOW) && /^ {2}workflow_dispatch:$/m.test(WORKFLOW));
ok('each copy is kept 35 days, so five weekly copies are always there', /retention-days: 35$/m.test(WORKFLOW));

// ── A clean dump: 0000_baseline.sql is what this workflow produced in July ───
const BASE = read('supabase/migrations/0000_baseline.sql');
const clean = await runWorkflow({ dump: BASE });
ok('a real dump passes every step', clean.failedAt === null, clean.failedAt ?? '');
ok('the CLI ran once, pinned, with the expected arguments', clean.calls.length === 1 && clean.calls[0] === `--yes supabase@${PIN} db dump --db-url ${FAKE.SUPABASE_DB_URL} --schema public -f ${DUMP_FILE}`);
ok('only the ciphertext is left to upload', clean.files.join() === `${DUMP_FILE}.enc` && clean.uploaded === `${DUMP_FILE}.enc`);
const cipherPath = `${clean.work}/${DUMP_FILE}.enc`;
const cipher = Deno.readFileSync(cipherPath);
ok('the upload is ciphertext, not SQL', new TextDecoder().decode(cipher.slice(0, 8)) === 'Salted__' && !new TextDecoder().decode(cipher).includes('CREATE TABLE'));
const decrypt = (passphrase) => new Deno.Command('openssl', {
  args: ['enc', '-d', ...FLAGS.split(' '), '-pass', 'env:P', '-in', cipherPath],
  env: { P: passphrase }, stdout: 'piped', stderr: 'null',
}).output();
const opened = await decrypt(FAKE.BACKUP_PASSPHRASE);
ok('the runbook flags decrypt it to the exact dump', opened.code === 0 && new TextDecoder().decode(opened.stdout) === BASE);
// AES-256-CBC carries no check of its own: about one wrong key in 256 decrypts to bytes whose padding
// happens to look right, and openssl exits 0 (main's check failed that way on Nov 9 2026; 4 of 1,500
// tries here, Dec 6). What matters is that a wrong passphrase never gives back the dump.
const wrong = await decrypt('wrong-'.repeat(8));
ok('a wrong passphrase does not open it', wrong.code !== 0 || new TextDecoder().decode(wrong.stdout) !== BASE);
ok('the log has no line of the dump', !BASE.split('\n').some((l) => l.length >= 12 && clean.log.includes(l)));
ok('the log has neither secret', !clean.log.includes(FAKE.BACKUP_PASSPHRASE) && !clean.log.includes(FAKE.SUPABASE_DB_URL));

// ── Unsafe dumps: blocked before encryption, and the log never shows the text ─
// Tokens are split so the fake keys don't set off secret scanning on this file.
const jwt = 'eyJ' + 'hbGciOiJIUzI1NiJ9.' + 'eyJyb2xlIjoic2VydmljZSJ9';
const UNSAFE = [
  ['row data as COPY', 'row data', 'COPY "public"."contacts" ("id", "name") FROM stdin;\n1\tJane Customer\n\\.', 'Jane Customer'],
  ['row data as INSERT', 'row data', `INSERT INTO "public"."contacts" VALUES (1, 'Jane Customer');`, 'Jane Customer'],
  ['an address at a client domain', 'email addresses', `DEFAULT 'jane@client-business.example'`, 'jane@client-business'],
  ['an address at a webmail the first list missed', 'email addresses', `DEFAULT 'jane@outlook.com'`, 'jane@outlook'],
  ['a client address beside the studio one', 'email addresses', `DEFAULT 'eric@davisdigitalstudio.com, jane@outlook.com'`, 'jane@outlook'],
  ['a name from the first list, any case', 'known names', `COMMENT ON TABLE "t" IS 'BACCHUS kitchen export';`, 'kitchen export'],
  ['a bare webmail domain from the first list', 'known names', `CHECK (email LIKE '%' || '@gmail.com')`, `'%' || '@gmail`],
  ['a JWT in a function body', 'keys and tokens', `  headers := '{"Authorization": "Bearer ${jwt}"}'`, jwt],
  ['a Stripe live key', 'keys and tokens', `  key := '${'sk_' + 'live_' + 'a1'.repeat(12)}';`, 'a1a1a1a1'],
  ['a webhook secret', 'keys and tokens', `  key := '${'whsec' + '_' + 'b2'.repeat(12)}';`, 'b2b2b2b2'],
  ['a Resend key', 'keys and tokens', `  key := '${'re' + '_' + 'c3'.repeat(12)}';`, 'c3c3c3c3'],
  ['a password in a URL', 'passwords in URLs', `  url := 'postgres://admin:hunter2secret@db.example.invalid/x';`, 'hunter2secret'],
];
for (const [label, check, line, secretText] of UNSAFE) {
  const r = await runWorkflow({ dump: `${BASE}\n${line}\n` });
  const at = (`${BASE}\n`).split('\n').length;
  ok(`blocks ${label}`, r.failedAt?.includes('guard') && r.uploaded === null && !r.files.some((f) => f.endsWith('.enc')), r.failedAt ?? 'not blocked');
  ok(`  names "${check}" and the line, not the text`, r.log.includes(`FAIL  ${check}`) && r.log.includes(`first at: ${at}`) && !r.log.includes(secretText));
}

// ── Nothing usable to scan, or nothing to encrypt with ───────────────────────
const stoppedByGuard = (r) => r.failedAt?.includes('guard') && r.uploaded === null;
ok('an empty dump is blocked', stoppedByGuard(await runWorkflow({ dump: '' })));
ok('a dump with only the header is blocked', stoppedByGuard(await runWorkflow({ dump: BASE.split('CREATE')[0] })));
const cliDown = await runWorkflow({ dump: BASE, cliExit: 1 });
ok('a CLI failure stops the run at the dump step', cliDown.failedAt?.includes('Dump schema') && cliDown.uploaded === null);
for (const [label, secrets] of [['missing', { SUPABASE_DB_URL: FAKE.SUPABASE_DB_URL }], ['short', { ...FAKE, BACKUP_PASSPHRASE: 'too-short' }]]) {
  const r = await runWorkflow({ dump: BASE, secrets });
  ok(`a ${label} passphrase stops the run before production is read`, r.failedAt === steps[1].name && r.calls.length === 0 && r.files.length === 0);
}
const elsewhere = await runWorkflow({ dump: BASE, event: 'workflow_dispatch', ref: 'refs/heads/try-it' }), byHand = await runWorkflow({ dump: BASE, event: 'workflow_dispatch' });
ok('started anywhere but on main it stops at its first step: production isn\'t read and nothing is made', elsewhere.failedAt === steps[0].name && elsewhere.calls.length === 0 && elsewhere.files.length === 0 && elsewhere.log.includes('Run this from main. Nothing was done.'));
ok('…and by hand from main it makes the copy the schedule makes', byHand.failedAt === null && byHand.calls.join() === clean.calls.join() && byHand.files.join() === clean.files.join());

const passed = results.filter((x) => x.p).length;
console.log(`\n════ SCHEMA DUMP WORKFLOW: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
