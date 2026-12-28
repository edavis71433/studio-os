// ── restore-rehearsal.yml: the daily copy, really loaded, every week (builder item 952) ──
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/restore_rehearsal_test.mjs
// Runs the rehearsal's real steps in order, the way GitHub does (bash -e, only that step's env, the
// last step always), with the real scripts/restore-rehearsal.sh and scripts/restore-drill.sh, on a copy
// made by database-copy.yml's real step. Stand-ins play what this can't have: the Supabase command
// line, Docker, psql with a database behind it, the network rule, the app's server and GitHub.
//
// The repository is public, so its logs are too. Every stand-in here is a loud one: whatever it is
// asked, it prints a made-up client's row, and a load that fails prints the failing line the way
// Postgres does. What is pinned:
// - the public log and summary are a few whole sentences, word for word, on success and on every
//   failure, with two numbers in them at most: how many tables, and how old the copy was. The one thing
//   more is a table's or a column's name, and only one that is public already;
// - what production's newer Supabase has and the scratch one hasn't is left out of the load and named, as
//   a warning beside the pass; a table or a column of ours that is missing always fails, by its name;
// - nothing it unpacked is left when it ends, however it ends, and nothing is uploaded or cached;
// - the check before a merge (restore-rehearsal-check.yml) makes a whole made-up copy, has it loaded by the
//   rehearsal's own steps, and passes only when what it names as left out is exactly what is new. Its script
//   runs here too, on the same stand-ins; the real thing runs on GitHub, on a pull request;
// - it can't reach production: no address, no project, no token, and refused if it is given one; the
//   loader takes this machine's scratch database and no other; and the scratch stack is closed off
//   from the internet before the copy is opened.

import { aRun, githubRuns } from './github_runs.mjs';   // GitHub's list of runs, answered as GitHub does
const ROOT = new URL('../../', import.meta.url);
const path = (p) => decodeURIComponent(new URL(p, ROOT).pathname);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? `  (${note})` : ''}`); };
const text = new TextDecoder();

// Just enough YAML for these files' shape: steps at 6 spaces, keys at 8, values at 10.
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
      while (/^ {10}\S/.test(lines[i + 1] ?? '')) { const [, k, v] = lines[++i].match(/^ {10}([\w-]+):\s*(.*)$/); step[key][k] = v; }
    } else if (key === 'run' && value === '|') {
      const body = [];
      while (i + 1 < lines.length && /^( {10}|$)/.test(lines[i + 1])) body.push(lines[++i].slice(10));
      step.run = body.join('\n') + '\n';
    } else step[key] = value;
  }
  return steps;
}
const WF = read('.github/workflows/restore-rehearsal.yml');
const SH = read('scripts/restore-rehearsal.sh');
const COPY_WF = read('.github/workflows/database-copy.yml');
const steps = parseSteps(WF);
const bare = (s) => s.replace(/^\s*#.*$/gm, '');
const at = (p) => steps.findIndex(p);

// ── The workflow's shape ─────────────────────────────────────────────────────
const ON = WF.slice(WF.indexOf('\non:\n'), WF.indexOf('\npermissions:'));
ok('runs once a week and by hand, and nothing else starts it', (ON.match(/- cron: /g) || []).length === 1 && /^ {4}- cron: "\d+ \d+ \* \* [0-6]"/m.test(ON) && /^ {2}workflow_dispatch:$/m.test(ON) && [...ON.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]).join() === 'schedule,workflow_dispatch');
ok('may read the code and this repository\'s runs, nothing else', /^permissions:\n {2}contents: read\n {2}actions: read\n(?! {2}\S)/m.test(WF) && (WF.match(/permissions:/g) || []).length === 1);
ok('is given one secret, the copies\' passphrase, in the two steps that need it', [...WF.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]).join() === 'BACKUP_PASSPHRASE,BACKUP_PASSPHRASE'
  && steps.filter((s) => JSON.stringify(s.env).includes('secrets.')).map((s) => s.name).join() === 'Refuse without the passphrase,Load the copy and check what came back');
const checkout = at((s) => s.uses?.startsWith('actions/checkout@'));
ok('GitHub\'s token goes to the two steps that find and fetch the copy, both before any code is checked out', steps.map((s, i) => (JSON.stringify([s.env, s.with]).includes('github.token') ? i : -1)).filter((i) => i >= 0).every((i) => i < checkout) && (WF.match(/github\.token/g) || []).length === 2);
ok('…and the checkout leaves no token behind', steps[checkout].with['persist-credentials'] === 'false');
ok('nothing in it names production: no address, no project, no Supabase token', !/SUPABASE_(DB_URL|ACCESS_TOKEN|PROJECT_REF)|DRILL_DB_URL|DRILL_REF|PROD_REF|qksstlqzbhesadrrofgn/.test(bare(WF)) && !/supabase\.(co|com)|qksstlqzbhesadrrofgn/.test(bare(WF) + bare(SH)));
ok('the script\'s only addresses are this machine\'s, and the one it proves it can\'t reach', [...new Set([...bare(SH).matchAll(/https?:\/\/[^\s"'/]+|postgresql:\/\/[^\s"']+/g)].map((m) => m[0]))].sort().join() === 'http://127.0.0.1:24321,http://127.0.0.1:9,http://github.com,http://localhost:8788,postgresql://postgres:postgres@127.0.0.1:24322/postgres', [...new Set([...bare(SH).matchAll(/https?:\/\/[^\s"'/]+|postgresql:\/\/[^\s"']+/g)].map((m) => m[0]))].sort().join());
ok('uploads nothing and keeps nothing between runs', !/upload-artifact|actions\/cache|^\s+cache:|upload-pages|GITHUB_ENV|gh release|gist/m.test(bare(WF) + bare(SH).replace('env -u GITHUB_STEP_SUMMARY -u GITHUB_OUTPUT -u GITHUB_ENV', '')));
ok('nothing can pass on its own failure', !WF.includes('continue-on-error') && steps.filter((s) => s.if).length === 1);
ok('the clean-up is the last step and always runs, with nothing it needs from a checkout', steps[steps.length - 1].if === 'always()' && !/scripts\//.test(steps[steps.length - 1].run));
ok('the scratch database comes from the version the release deploys with', WF.match(/SUPABASE_CLI_VERSION: "(.+)"/)?.[1] === read('.github/workflows/deploy.yml').match(/SUPABASE_CLI_VERSION: "(.+)"/)?.[1] && /npx --yes "supabase@\$CLI_VERSION"/.test(SH) && !/supabase@\d/.test(SH));
ok('it brings no migrations of its own: the structure is the copy\'s, and they are read only to see which names are public already', (bare(SH).match(/migrations/g) || []).length === 1 && SH.includes('grep -rqwF -- "$part" "$REPO/supabase/migrations"'));
ok('the copy is opened by the drill\'s own script, not a second loader', SH.includes('bash "$REPO/scripts/restore-drill.sh"') && !/openssl enc|gzip/.test(bare(SH)));

// ── A made-up production, and its copy by the copy job's real step ────────────
const dir = await Deno.makeTempDir({ prefix: 'restore-rehearsal-test-' });
const [bin, fix] = [`${dir}/bin`, `${dir}/fix`];
await Deno.mkdir(bin); await Deno.mkdir(fix);
const PRIVATE = ['Larkspur', 'sam.rivera', '555-0142'];   // the made-up client nobody may ever read about
const LOUD = 'u1 Sam Rivera sam.rivera@example.com 555-0142 Larkspur Kitchen';
const ID = { studio: '10000000-0000-4000-8000-000000000001', person: '20000000-0000-4000-8000-000000000002', site: '30000000-0000-4000-8000-000000000003', other: '30000000-0000-4000-8000-000000000004' };
const PASS = 'fake-passphrase-'.repeat(4);
const SCHEMA = `SET statement_timeout = 0;
CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog";
CREATE TABLE IF NOT EXISTS "public"."presence_sites" (
    "id" "uuid" NOT NULL,
    "name" "text"
);
CREATE TABLE IF NOT EXISTS "public"."presence_people" (
    "id" "text" NOT NULL,
    "email" "text" DEFAULT ''::"text",
    "email_domain" "text" GENERATED ALWAYS AS ("split_part"("email", '@'::"text", 2)) STORED,
    CONSTRAINT "presence_people_email_check" CHECK (("email" <> 'x'::"text"))
);
CREATE TABLE IF NOT EXISTS "public"."presence_chores" (
    "id" "text"
);
CREATE TABLE IF NOT EXISTS "public"."presence_google_reviews" (
    "id" "text"
);
CREATE POLICY "own site only" ON "public"."presence_sites" USING (("id" = "auth"."uid"()));
CREATE POLICY "a ""quoted"" rule ON it" ON "public"."presence_sites" FOR SELECT USING (true);
CREATE POLICY "team" ON "public"."presence_people" USING (false);
ALTER TABLE "public"."presence_sites" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."presence_people" ENABLE ROW LEVEL SECURITY;
`;
// The names this made-up repository's own database changes hold, so they are public already. presence_chores isn't among them.
const MIGRATION = 'create extension pg_cron; create table presence_sites (id uuid, name text); create table presence_people (id text, email text, nickname text); create table presence_google_reviews (id text); create table presence_left_over (id text);\n';
const block = (t, cols, rows) => `COPY ${t} (${cols}) FROM stdin;\n${rows.map((r) => `${r}\n`).join('')}\\.\n\n\n`;
const DATA = `SET session_replication_role = replica;\n\nSET statement_timeout = 0;\n\n${
  block('"auth"."users"', '"id", "email"', ['u1\tsam.rivera@example.com', 'u2\tpat@example.com'])}${
  block('"storage"."buckets"', '"id"', ['presence-media'])}${
  block('"storage"."buckets_vectors"', '"id"', [])}${
  block('"storage"."vector_indexes"', '"id"', [])}${
  block('"public"."presence_sites"', '"id", "name"', [`${ID.site}\tLarkspur Kitchen`, `${ID.other}\tCREATE POLICY "not one" ON "public"."presence_chores"`])}${
  block('"public"."presence_people"', '"id", "email"', ['p1\tsam.rivera@example.com 555-0142'])}${
  block('"public"."presence_chores"', '"id"', [])}SELECT pg_catalog.setval('"auth"."refresh_tokens_id_seq"', 9, true);\n\n\nRESET ALL;\n`;

// The copy job's real step, its command line swapped for one that prints the above.
const copyStep = parseSteps(COPY_WF.slice(COPY_WF.indexOf('\n  copy:\n'), COPY_WF.indexOf('\n  elsewhere:\n'))).find((s) => s.run?.includes('openssl enc -aes-256-cbc'));
const ROLES = 'SET client_encoding = \'UTF8\';\nALTER ROLE "anon" SET "statement_timeout" TO \'3s\';\nRESET ALL;\n';
async function makeCopy(name, { roles = ROLES, schema = SCHEMA, data = DATA } = {}) {
  const work = `${fix}/${name}`; await Deno.mkdir(work);
  for (const [k, v] of Object.entries({ roles, schema, data })) await Deno.writeTextFile(`${work}/${k}.sql`, v);
  await Deno.mkdir(`${work}/bin`);
  await Deno.writeTextFile(`${work}/bin/npx`, `#!/bin/bash\ncase " $* " in *" --role-only "*) f=roles ;; *" --data-only "*) f=data ;; *) f=schema ;; esac\ncat "${work}/$f.sql"\n`, { mode: 0o755 });
  await Deno.writeTextFile(`${work}/step.sh`, copyStep.run);
  const r = await new Deno.Command('bash', { args: ['-e', `${work}/step.sh`], cwd: work, clearEnv: true, stdout: 'piped', stderr: 'piped',
    env: { PATH: `${work}/bin:${Deno.env.get('PATH')}`, HOME: work, TMPDIR: work, SUPABASE_CLI_VERSION: '0', DB_URL: 'x', BACKUP_PASSPHRASE: PASS, GITHUB_OUTPUT: `${work}/out`, GITHUB_STEP_SUMMARY: `${work}/sum` } }).output();
  if (r.code !== 0) throw new Error(`the made-up copy wasn't made: ${text.decode(r.stdout)}${text.decode(r.stderr)}`);
  return `${work}/${Deno.readTextFileSync(`${work}/out`).match(/^file=(.*)$/m)[1]}`;
}
const COPY = await makeCopy('whole');
const TABLES = 7;
ok('the copy it loads is one database-copy.yml\'s own step made', text.decode(Deno.readFileSync(COPY).slice(0, 8)) === 'Salted__');

// ── The stand-ins. Each prints the made-up client, whatever it is asked ───────
const STUBS = {
  npx: `#!/bin/bash
echo "npx $*" >> "$STUB/calls"; echo "$LOUD" >&2
shift 2
case "$1 $2" in
  "init "*) echo "$LOUD"; mkdir -p supabase; printf 'project_id = "x"\\n[api]\\nport = 54321\\n[db]\\nport = 54322\\nshadow_port = 54320\\n' > supabase/config.toml ;;
  "start --help") echo "names: [gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor]" ;;
  "start "*) echo "$LOUD"; touch "$STUB/boxes" "$STUB/shelves"
    if [ "$FAIL" = port ]; then echo "failed to bind host port 0.0.0.0:24322/tcp: address already in use"; exit 1; fi
    if [ "$FAIL" = pull ]; then echo "toomanyrequests: Rate exceeded"; exit 1; fi
    if [ "$FAIL" = start ]; then echo "$LOUD"; exit 1; fi ;;
  "stop "*) rm -f "$STUB/boxes" "$STUB/shelves" ;;
  "db dump") [ "$FAIL" != nodump ] || exit 1; case " $* " in *" --role-only "*) f=roles ;; *" --data-only "*) f=data ;; *) f=schema ;; esac; cat "$STUB/dump/$f.sql" ;;
  "status "*) url=postgresql://postgres:postgres@127.0.0.1:24322/postgres; [ "$FAIL" != elsewhere ] || url=postgresql://postgres:postgres@db.example.invalid:5432/postgres
    printf 'API_URL="http://127.0.0.1:24321"\\nDB_URL="%s"\\nANON_KEY="scratch-anon"\\nSERVICE_ROLE_KEY="scratch-service"\\nJWT_SECRET="scratch-jwt-secret-with-32-characters"\\n' "$url" ;;
  "functions serve") echo "$LOUD"; cp supabase/functions/presence/index.ts "$STUB/served.ts"; touch "$STUB/serving"
    for _ in $(seq 1 600); do [ -e "$STUB/serving" ] || exit 0; sleep 0.1; done ;;
esac`,
  docker: `#!/bin/bash
echo "docker $*" >> "$STUB/calls"; echo "$LOUD" >&2
[ "$FAIL" != docker ] || exit 1
case "$*" in   # the check's made-up production: its rows, Supabase's own tables moved on, and what is there before and after
  "exec -i supabase_db_made-up-production psql "*-At*) cat "$STUB/before"; [ ! -e "$STUB/moved" ] || cat "$STUB/after"; exit ;;
  "exec -i supabase_db_made-up-production psql "*) cat > "$STUB/told"; [ "$FAIL" != rowsql ] || exit 3; case "$*" in *supabase_admin*) mv "$STUB/told" "$STUB/moved" ;; *) mv "$STUB/told" "$STUB/rows" ;; esac; exit ;;
esac
case "$1 $2" in
  "network inspect") echo "172.18.0.0/16 " ;;
  "exec supabase_db_restore-rehearsal") echo "$LOUD"; [ -e "$STUB/boxes" ] && [ ! -e "$STUB/closed" ] && [ "$FAIL" != untried ] ;;
  "ps "*) [ ! -e "$STUB/boxes" ] || printf 'c1\\nc2\\n' ;;
  "rm "*) [ "$FAIL" = stuck ] || rm -f "$STUB/boxes" "$STUB/serving" "$STUB/loaded.sql"; echo "$LOUD" ;;
  "volume ls") [ ! -e "$STUB/shelves" ] || echo supabase_db_restore-rehearsal ;;
  "volume rm") rm -f "$STUB/shelves"; echo "$LOUD" ;;
esac`,
  sudo: `#!/bin/bash
echo "sudo $*" >> "$STUB/calls"; [ "$1" != -n ] || shift
case "$1" in
  iptables) echo "$LOUD"; [ "$FAIL" != rule ] || exit 1; [ "$FAIL" != chain ] || [ "$3" = FORWARD ] || exit 1; [ "$FAIL" = open ] || touch "$STUB/closed" ;;
  rm) case "$3" in "$RUNNER_TEMP"/restore-rehearsal) "$@" ;; *) exit 1 ;; esac ;;
  *) exit 1 ;;
esac`,
  pkill: '#!/bin/bash\necho "pkill $*" >> "$STUB/calls"\nrm -f "$STUB/serving"',
  sleep: '#!/bin/bash\n[ "$1" != 0.1 ] || exec /bin/sleep 0.1',
  gh: `#!/bin/bash
echo "gh $*" >> "$STUB/calls"; echo "$LOUD" >&2
[ "$FAIL" != nocopy ] || { echo "$LOUD"; exit 1; }
case "$*" in *"/compare/"*) echo "\${STUB_MAIN-ahead}" ;; *) echo "\${STUB_RUN-4242 0000000000000000000000000000000000000000}" ;; esac`,
  // The app's server, and the scratch stack's own doors. A question is written down with all its headers.
  curl: `#!/usr/bin/env python3
import json, os, sys, time
stub, fail, args = os.environ['STUB'], os.environ.get('FAIL', ''), sys.argv[1:]
open(stub + '/calls', 'a').write('curl ' + args[-1] + '\\n')
sys.stderr.write(os.environ['LOUD'] + '\\n')
there = lambda name: os.path.exists(stub + '/' + name)
if args[-1] == 'http://127.0.0.1:24321/functions/v1/presence/commerce/plans':
    if fail == 'hangs': time.sleep(1)
    print('200' if there('serving') and fail not in ('server', 'hangs') else '000', end='')
elif args[-1] == 'http://127.0.0.1:24321/functions/v1/presence/site':
    heads = dict(args[i + 1].split(': ', 1) for i, a in enumerate(args) if a == '-H')
    open(stub + '/asked', 'a').write(json.dumps(heads) + '\\n')
    code, body = '200', {'data': {'site': {'id': heads['x-dds-scope-site'], 'name': os.environ['LOUD']}, 'identity': {'phone': '555-0142'}}}
    if fail == 'refused' or not there('loaded.sql'): code, body = '403', {'error': os.environ['LOUD']}
    if fail == 'broken': code, body = '500', {'error': os.environ['LOUD']}
    if fail == 'another': body['data']['site']['id'] = '30000000-0000-4000-8000-000000000009'
    if fail == 'slow' and open(stub + '/asked').read().count('\\n') < 3: code, body = '503', {}
    open(args[args.index('-o') + 1], 'w').write(json.dumps(body))
    print(code, end='')
    if fail == 'silent': time.sleep(1); sys.exit(28)
elif '/auth/v1/' in ' '.join(args) or '/storage/v1/' in ' '.join(args):   # the made-up production's sign-in and files, for the check
    if fail == 'nobody-made': sys.exit(22)
    print(json.dumps({'id': os.environ['PERSON']}))
else: sys.exit(6)`,
  // The scratch database: it takes a load the way Postgres does, line by line, and holds Supabase's own tables as the
  // pinned version makes them. It refuses a table or a column it doesn't have, a row that doesn't fit, and the things its
  // owner may not do there (write to cron.job, copy into the two vector tables), and answers from what was loaded.
  psql: `#!/usr/bin/env python3
import os, re, sys
stub, fail, args, loud = os.environ['STUB'], os.environ.get('FAIL', ''), sys.argv[1:], os.environ['LOUD']
sql = open(args[args.index('-f') + 1]).read() if '-f' in args and args[args.index('-f') + 1] != '-' else ' '.join(a for i, a in enumerate(args) if args[i - 1] in ('-c', '-At'))
open(stub + '/calls', 'a').write('psql ' + args[0] + ' ' + ('load' if '-' in args else 'count' if 'v(i, t)' in sql else 'there' if 'temp table there' in sql else 'theirs' if 'worked out' in sql else 'jobs' if 'cron.job where active' in sql else 'clients' if 'presence_agency_clients' in sql else 'mine') + '\\n')
sys.stderr.write(loud + '\\n')
def stop(at, code, message):   # as wordy as psql can be: the message, the row, the line it was on
    sys.stderr.write('psql:<stdin>:%s: ERROR:  %s: %s\\nDETAIL:  Key (email)=(sam.rivera@example.com) already exists.\\nCONTEXT:  COPY presence_people, line 1: "%s"\\n' % (at, code, message, loud)); sys.exit(3)
name = '("(?:[^"]|"")+"\\\\."(?:[^"]|"")+")'
column = '"(?:[^"]|"")+"'
# Supabase's own: each table's columns (taken, wanted: must have a value, worked out: by the database itself), and who may write to it
theirs = {'"auth"."users"': ({'"id"': 'wanted', '"email"': 'taken'}, 1), '"auth"."schema_migrations"': ({'"version"': 'wanted'}, 1),
  '"storage"."buckets"': ({'"id"': 'wanted'}, 1), '"storage"."migrations"': ({'"id"': 'wanted'}, 1),
  '"storage"."buckets_vectors"': ({'"id"': 'wanted'}, 0), '"storage"."vector_indexes"': ({'"id"': 'wanted'}, 0)}
counters = {'"auth"."refresh_tokens_id_seq"': 1}
if fail == 'older': del theirs['"storage"."vector_indexes"']
if fail == 'nobody-signs-in': del theirs['"auth"."users"']
if fail == 'shut-buckets': theirs['"storage"."buckets"'] = (theirs['"storage"."buckets"'][0], 0)
if fail == 'wants': theirs['"auth"."users"'][0]['"asked_for"'] = 'wanted'
if fail == 'works': theirs['"auth"."users"'][0]['"email"'] = 'worked out'
if fail == 'counter': counters['"auth"."refresh_tokens_id_seq"'] = 0
def read(lines):   # (table: rows, table: its columns, and where it stops: line, code)
    held, ours, making, table, kinds, n = {}, {}, None, None, {}, 0
    for i, line in enumerate(lines):
        if table is not None:
            if line == '\\\\.': table = None; continue
            if len(line.split('\\t')) != n: return held, ours, (lines.index('\\\\.', i) + 1, '22P04')
            held[table] += 1; continue
        if making and re.match('^    ' + column, line): ours[making][re.match('^    (' + column + ')', line).group(1)] = 'worked out' if ' GENERATED ALWAYS AS (' in line else 'taken'; continue
        if line == ');': making = None
        m = re.match('^CREATE TABLE IF NOT EXISTS ' + name + r' \\($', line)
        if m: making = m.group(1); ours[making] = {}
        m = re.match('^COPY ' + name + r' \\((.*)\\) FROM stdin;$', line)
        if m:
            table, given = m.group(1), re.findall(column, m.group(2)); n = len(given)
            kinds, may = theirs.get(table, (ours.get(table), 1))
            if kinds is None: return held, ours, (i + 1, '42P01')
            if not may: return held, ours, (i + 1, '42501')
            if fail != 'lax' and any(c not in kinds for c in given): return held, ours, (i + 1, '42703')
            if any(kinds.get(c) == 'worked out' for c in given): return held, ours, (i + 1, '42P10')
            held.setdefault(table, 0)
        m = re.match(r"^SELECT pg_catalog\\.setval\\('" + name + "'", line)
        if m and not counters.get(m.group(1)): return held, ours, (i + 1, '42501' if m.group(1) in counters else '42P01')
        if re.match('^GRANT .* ON PARAMETER ', line): return held, ours, (i + 1, '42501')   # not a project owner's to give
        if line.startswith('DO') and re.search(r'UPDATE\\s+cron\\.job', line): return held, ours, (i + 1, '42501')
    return held, ours, None
if '-b' in args:   # one part of a copy, each statement by itself, for the check's own explanation
    was = open(args[args.index('-f') + 1]).read().split('\\n'); at = read(was)[2]
    if at: sys.stderr.write('psql:%s:%s: ERROR:  %s: permission denied for parameter\\nLOCATION:  aclerr, here.c:1\\n' % (args[args.index('-f') + 1], at[0], at[1]))
    sys.exit(0)
if '-' in args:
    body = sys.stdin.buffer.read().decode()
    lines = body.split('\\n')
    if fail.startswith('row:'): _, code, word = fail.split(':'); stop([i + 1 for i, l in enumerate(lines) if word in l][0], code, 'duplicate key value violates unique constraint "people_email_key"')
    if fail == 'lost': sys.stderr.write('psql: error: server closed the connection unexpectedly: ' + loud + '\\n'); sys.exit(2)
    if read(lines)[2]: stop(*read(lines)[2], 'column "nickname" of relation "presence_people" does not exist')
    if lines[0] != 'BEGIN;' or lines[-2] != 'COMMIT;': sys.exit(3)
    open(stub + '/loaded.sql', 'w').write(body); sys.exit(0)
try: loaded = open(stub + '/loaded.sql').read().split('\\n')
except FileNotFoundError: loaded = []
held, made, _ = read(loaded)
now = {**{t: 0 for t in theirs}, '"auth"."schema_migrations"': 71, '"storage"."migrations"': 40, **{t: 0 for t in made}, **held}
if fail == 'short' and loaded: now['"public"."presence_people"'] -= 1
if fail == 'vanished' and loaded: del now['"public"."presence_people"']
if fail == 'busy': print(74 if 'information_schema.tables' in sql else ''); sys.exit(0)
if fail == 'down': sys.exit(2)
if 'information_schema.tables' in sql: print(0)
elif 'worked out' in sql:
    if fail == 'unlisted': sys.exit(3)
    if fail == 'blank': sys.exit(0)
    asked = next(a for a in args if a.startswith('schemas=')).split('=', 1)[1].split(',')
    for t, (kinds, may) in theirs.items():
        for c, kind in kinds.items():
            if t.split('"')[1] in asked: print('\\t'.join([t, c, kind, str(may)]))
    for t, may in counters.items(): print('\\t'.join([t, '', 'sequence', str(may)]))
elif 'v(i, t)' in sql:
    if fail == 'uncounted': sys.exit(3)
    for t in re.findall(r"\\(\\d+, '((?:[^']|'')*)'\\)", sql): print(now.get(t, -1))
elif 'cron.job where active' in sql: print(1 if fail == 'timers' else 0)
elif 'temp table there' in sql:
    if fail == 'extra-rows': now['"auth"."sessions"'] = 3
    if fail == 'extra-table': now['"public"."presence_left_over"'] = 0
    if fail == 'missing-table': del now['"public"."presence_google_reviews"']
    walls = {m.group(1) for m in (re.match('^ALTER TABLE ' + name + ' ENABLE ROW LEVEL SECURITY;$', l) for l in loaded) if m}
    rules, inside = {}, False
    for l in loaded:
        if inside: inside = l != '\\\\.'; continue
        inside = l.startswith('COPY ')
        m = re.match('^CREATE POLICY "(?:[^"]|"")+" ON ' + name, l)
        if m: rules[m.group(1)] = rules.get(m.group(1), 0) + 1
    if fail == 'walls-off': walls.discard('"public"."presence_people"')
    if fail == 'rule-lost': rules['"public"."presence_sites"'] -= 1
    for t in sorted(now): print('\\t'.join([t, str(now[t]), '1' if t in walls or t.startswith('"auth"') else '0', str(rules.get(t, 0))]))
elif 'presence_agency_clients' in sql:
    if fail == 'unread': stop(1, '42P01', 'relation does not exist')
    if fail != 'nobody': print('|'.join([os.environ['STUDIO'], os.environ['PERSON'], os.environ['SITE']])); print(loud)`,
};
// Builder item 1024: every program the load starts, a stand-in or a real one, writes its name down if it was given the passphrase.
const REAL = Object.fromEntries(await Promise.all(['openssl', 'gzip', 'awk', 'sed', 'jq', 'cut', 'sort', 'date'].map(async (t) => [t, text.decode((await new Deno.Command('bash', { args: ['-c', `command -v ${t}`] }).output()).stdout).trim()])));
const HELD_BY = (name) => `[ -z "$BACKUP_PASSPHRASE" ] || [ -z "$STUB" ] || echo ${name} >> "$STUB/held"`;
for (const [name, real] of Object.entries(REAL)) await Deno.writeTextFile(`${bin}/${name}`, `#!/bin/bash\n${HELD_BY(name)}\nexec ${real} "$@"\n`, { mode: 0o755 });
for (const [name, body] of Object.entries(STUBS)) {
  const noted = body.startsWith('#!/bin/bash\n') ? body.replace('\n', `\n${HELD_BY(name)}\n`) : body.replace(/\nimport ([\w, ]+)\n/, `\nimport $1\nif os.environ.get('BACKUP_PASSPHRASE'): open(os.environ['STUB'] + '/held', 'a').write('${name}\\n')\n`);
  await Deno.writeTextFile(`${bin}/${name}`, `${noted}\n`, { mode: 0o755 });
}

// ── One run, as GitHub makes it ──────────────────────────────────────────────
const filesUnder = (d) => { try { return [...Deno.readDirSync(d)].flatMap((e) => (e.isDirectory ? filesUnder(`${d}/${e.name}`) : [`${d}/${e.name}`])); } catch { return []; } };
const tells = (s) => PRIVATE.some((w) => s.includes(w));
let n = 0;
async function rehearse({ fail = '', copy = COPY, secret = PASS, extra = {}, fetch = true, ref = 'refs/heads/main' } = {}) {
  const home = `${dir}/run${++n}`;
  const [stub, temp, code, homeDir] = [`${home}/stub`, `${home}/temp`, `${home}/code`, `${home}/home`];
  for (const d of [home, stub, temp, homeDir]) await Deno.mkdir(d);
  const [output, summary, envFile] = [`${home}/output`, `${home}/summary`, `${home}/env`];
  for (const f of [output, summary, envFile, `${stub}/calls`, `${stub}/asked`]) await Deno.writeTextFile(f, '');
  const r = { log: '', lines: [], ran: [], failedAt: null, atLoad: null, home, temp };
  for (const step of steps) {
    if (r.failedAt && step.if !== 'always()') continue;
    r.ran.push(step.name ?? step.uses);
    if (step.uses?.startsWith('actions/download-artifact@')) {
      if (!fetch) { r.failedAt = step.name; continue; }
      await Deno.mkdir(`${temp}/restore-rehearsal/copy`, { recursive: true });
      if (copy) await Deno.copyFile(copy, `${temp}/restore-rehearsal/copy/${copy.split('/').pop()}`);
      continue;
    }
    if (step.uses?.startsWith('actions/checkout@')) {   // a small checkout: the real scripts, and a server for the stand-in to serve
      await Deno.mkdir(`${code}/scripts`, { recursive: true }); await Deno.mkdir(`${code}/supabase/functions/presence`, { recursive: true });
      for (const f of ['restore-rehearsal.sh', 'restore-drill.sh', 'scratch-stack.sh']) await Deno.copyFile(path(`scripts/${f}`), `${code}/scripts/${f}`);
      await Deno.writeTextFile(`${code}/supabase/functions/presence/index.ts`, '// this commit\'s server\n');
      await Deno.mkdir(`${code}/supabase/migrations`); await Deno.writeTextFile(`${code}/supabase/migrations/0001_made_up.sql`, MIGRATION);
      continue;
    }
    const env = { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: homeDir, RUNNER_TEMP: temp, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, GITHUB_ENV: envFile, LANG: 'C.UTF-8', PYTHONDONTWRITEBYTECODE: '1',
      SUPABASE_CLI_VERSION: '2.122.0', REHEARSAL_WAIT_SECONDS: '0', REHEARSAL_SERVER_SECONDS: '60', SCRATCH_RETRY_SECONDS: '0', STUB: stub, FAIL: fail, LOUD, STUDIO: ID.studio, PERSON: ID.person, SITE: ID.site, ...extra };
    for (const [k, v] of Object.entries(step.env)) env[k] = v.includes('secrets.') ? secret : v.includes('github.token') ? 'ghs_fake' : v.includes('github.repository') ? 'someone/something' : v === '${{ github.ref }}' ? ref : v;
    await Deno.writeTextFile(`${home}/step.sh`, step.run.endsWith('\n') ? step.run : `${step.run}\n`);
    const out = await new Deno.Command('bash', { args: ['-c', `exec bash -e "$1" 2>&1`, '_', `${home}/step.sh`], cwd: (await Deno.stat(code).catch(() => null)) ? code : home, env, clearEnv: true, stdin: 'null', stdout: 'piped' }).output();
    const said = text.decode(out.stdout);
    r.log += said; r.lines.push(...said.split('\n').filter(Boolean));
    if (out.code !== 0) r.failedAt ??= step.name;
    if (step.name?.startsWith('Load the copy')) { try { r.loaded = Deno.readTextFileSync(`${stub}/loaded.sql`); } catch { r.loaded = null; } }
    if (step.name?.startsWith('Load the copy')) r.atLoad = filesUnder(`${temp}/restore-rehearsal`).filter((f) => tells(text.decode(Deno.readFileSync(f)))).map((f) => f.split('/restore-rehearsal/')[1]);
  }
  r.summary = Deno.readTextFileSync(summary);
  r.calls = Deno.readTextFileSync(`${stub}/calls`).trim().split('\n').filter(Boolean);
  try { r.held = [...new Set(Deno.readTextFileSync(`${stub}/held`).trim().split('\n'))].sort(); } catch { r.held = []; }
  r.asked = Deno.readTextFileSync(`${stub}/asked`).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  r.left = [...filesUnder(temp), ...filesUnder(homeDir), ...filesUnder(code).filter((f) => !/\/(scripts\/(restore-rehearsal|restore-drill|scratch-stack)\.sh|presence\/index\.ts|0001_made_up\.sql)$/.test(f))];
  r.up = ['boxes', 'shelves', 'serving', 'loaded.sql'].filter((f) => { try { return Deno.statSync(`${stub}/${f}`).isFile; } catch { return false; } });
  r.published = r.log + r.summary + Deno.readTextFileSync(output) + Deno.readTextFileSync(envFile);
  await Deno.remove(home, { recursive: true });
  return r;
}

/** Several runs, four at a time, their answers in the order asked. */
async function rehearseAll(list) {
  const out = Array(list.length); let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < list.length) { const i = next++; out[i] = await rehearse(list[i]); } }));
  return out;
}

// Every sentence it can say. A run's whole log must be these, in order, and its summary the one that counts.
const ERROR = '::error title=Restore rehearsal::';
const UP = 'An empty scratch database and the app\'s server are up on this machine, closed off from the internet.';
const HELD = ` The copy has ${TABLES} tables and is less than an hour old.`;
const LOADED = `Loaded: every table came back with the rows the copy says and nothing more, and the rules that keep studios apart are on.${HELD}`;
const DONE = `Passed. The daily copy of the database, less than an hour old, was loaded into a scratch database: all ${TABLES} tables came back whole, the rules that keep studios apart are on, and the app's server answered for one client.`;
const GONE = 'Removed: the copy, the scratch database and everything written along the way.';
const PUBLIC = /\bpublic\.presence_(sites|people|google_reviews|left_over)(\.(nickname|email))?\b/g;   // the names MIGRATION holds
function check(what, r, { before = [], failed = null, after = [GONE], summary = true, up = '', left = null, more = 0, rights = '' }) {   // left: [how the warning starts, what was left out]
  const LOADED = `Loaded: every table came back with the rows the copy says and nothing more, and the rules that keep studios apart are on.${HELD.replace(TABLES, TABLES + more)}${rights}`;
  const line = failed ? `Failed. Step: ${failed}` : `${left ? DONE.replace(`all ${TABLES} tables`, 'everything of ours') : DONE}${rights}`;
  const whole = [...before, ...(failed ? [`${ERROR}${line}`] : left ? [`${LOADED.replace('every table', 'everything of ours')} Of Supabase's own, left out:${left[1]}`, line, `::warning title=Restore rehearsal::${left.join('')}`] : [LOADED, line]), ...after];
  ok(`${what}: the public log is these ${whole.length} sentences and nothing else`, r.lines.join('\n') === whole.join('\n'), `\n${r.lines.join('\n')}\n  not\n${whole.join('\n')}`);
  ok('…the summary says the one that counts', r.summary === (summary ? `Restore rehearsal: ${line}\n${left ? `${left.join('')}\n` : ''}` : ''), r.summary);
  ok('…nothing private in anything GitHub keeps, and nothing left on the machine', !tells(r.published) && !/\.enc|presence_|"auth"|fake-passphrase|\brows?\b(?! (?:the copy says|didn't|rules))/i.test(r.published.replaceAll(PUBLIC, '').replaceAll(/[Tt]he rows didn't come back as the copy says|refused a row|stopped in the rows of/g, '')) && !r.left.length && r.up.join() === up, `${r.left.join()} | ${r.up.join()}`);
}

// The same copy, but made three days ago; dated tomorrow; and with a date nobody can read.
const dated = async (name, was) => {
  const file = await makeCopy(name), body = (await new Deno.Command('bash', { args: ['-c', 'openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:P -in "$1" | gzip -dc', '_', file], env: { P: PASS }, stdout: 'piped' }).output()).stdout;
  await Deno.writeTextFile(`${dir}/${name}.sql`, text.decode(body).replace(/(-- Studio OS database copy, made ).*/, `$1${was}`));
  await new Deno.Command('bash', { args: ['-c', 'gzip -nc "$1" | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -salt -pass env:P -out "$2"', '_', `${dir}/${name}.sql`, file], env: { P: PASS } }).output();
  await Deno.remove(`${dir}/${name}.sql`);
  return file;
};
// Production ahead of the scratch database, and copies that aren't whole. Each is made by the copy job's own step.
const USERS = block('"auth"."users"', '"id", "email"', ['u1\tsam.rivera@example.com', 'u2\tpat@example.com']);
const MOVED_USERS = block('"auth"."users"', '"first_new", "id", "new_mark", "email", "last_new"', ['1\tu1\tmark one\tsam.rivera@example.com\t\\N', '\\N\tu2\t\\\\N\t\\N\t\\N', '\\N\tu3\t\\N\ta\\tb\\\\N\\\\.\t\\N']);
const MOVED_USERS_IN = block('"auth"."users"', '"id", "email"', ['u1\tsam.rivera@example.com', 'u2\t\\N', 'u3\ta\\tb\\\\N\\\\.']);
const VECTORS = 'COPY "storage"."buckets_vectors" ("id") FROM stdin;\n\\.\n', INDEXES = 'COPY "storage"."vector_indexes" ("id") FROM stdin;\nv1\n\\.\n';
const NEWER_TABLES = 'COPY "auth"."newer_marks" ("id", "at") FROM stdin;\n\\.\n\n\nCOPY "storage"."newer_things" ("id") FROM stdin;\nthing one\nthing two\n\\.\n', NEWER_COUNTER = 'SELECT pg_catalog.setval(\'"auth"."newer_id_seq"\', 7, true);\n';
const PEOPLE = block('"public"."presence_people"', '"id", "email"', ['p1\tsam.rivera@example.com 555-0142']);
const swap = (from, to, was = DATA) => { if (!was.includes(from)) throw new Error(`not in the made-up copy: ${from}`); return was.replace(from, () => to); };
const MOVED = await makeCopy('moved', { data: swap('"id") FROM stdin;\n\\.\n\n\nCOPY "public"."presence_sites"', '"id") FROM stdin;\nv1\n\\.\n\n\nCOPY "public"."presence_sites"', swap(USERS, `${MOVED_USERS}${NEWER_TABLES}\n\n`, swap('RESET ALL;\n', `${NEWER_COUNTER}\n\nRESET ALL;\n`))) });
const MOVED_EMPTY = await makeCopy('moved-empty', { data: swap(USERS, block('"auth"."users"', '"id", "email", "new_mark"', ['u1\tsam.rivera@example.com\t\\N', 'u2\tpat@example.com\t\\N'])) });
const LATER = await makeCopy('later', { data: swap(PEOPLE, block('"public"."presence_people"', '"id", "email", "nickname"', ['p1\tsam.rivera@example.com 555-0142\tSam'])) });
const UNMADE = await makeCopy('unmade', { data: swap(PEOPLE, block('"public"."presence_left_over"', '"id"', ['p1'])) });
const COLUMNLESS = await makeCopy('columnless', { data: swap(PEOPLE, block('"public"."presence_people"', '"id"', ['p1'])) });
const ROWLESS = await makeCopy('rowless', { data: swap(PEOPLE, '') });
const SHAPELESS = await makeCopy('shapeless', { schema: SCHEMA.replaceAll('CREATE TABLE IF NOT EXISTS', 'create table') });
// Rights to change a setting. Supabase gives its own roles theirs, and a project's owner may give nobody one.
const RIGHT = 'GRANT SET ON PARAMETER "log_min_messages" TO "supabase_realtime_admin";', RIGHTS = `${RIGHT}\nGRANT ALL ON PARAMETER "plan_filter.statement_cost_limit" TO "authenticator" WITH GRANT OPTION;\n`;
const among = (line) => ROLES.replace('RESET ALL;', `${line}\nRESET ALL;`);
const GIVEN = await makeCopy('given', { roles: ROLES.replace('RESET ALL;', `${RIGHTS}RESET ALL;`), data: swap(block('"public"."presence_chores"', '"id"', []), block('"public"."presence_chores"', '"id"', [RIGHT])) });
const GIVEN_ONE = await makeCopy('given-one', { roles: among(RIGHT) });
const GIVEN_OURS = await makeCopy('given-ours', { roles: among(`${RIGHT}\nGRANT SET ON PARAMETER "log_min_messages" TO "studio_helper";`) });
const GIVEN_MORE = await makeCopy('given-more', { roles: among(`${RIGHT} GRANT "postgres" TO "studio_helper";`) });
const GIVEN_LATER = await makeCopy('given-later', { schema: `${SCHEMA}${RIGHT}\n` });
const hence = (hours) => new Date(Date.now() + hours * 3600000).toISOString().replace(/\.\d+Z$/, 'Z');
const old = await dated('old', hence(-76)), ahead = await dated('ahead', hence(24)), undated = await dated('undated', 'one day');

// ── It passes ────────────────────────────────────────────────────────────────
const [good, aged, early, dateless, slow, chainless, leaky, unfetched, stuck, dockerless] = await rehearseAll([{}, { copy: old }, { copy: ahead }, { copy: undated }, { fail: 'slow' }, { fail: 'chain' }, { fail: 'row:23505:sam.rivera@example.com 555-0142' }, { fetch: false }, { fail: 'stuck' }, { fail: 'docker' }]);
let r = good;
check('a good week', r, { before: [UP] });
ok('…every step ran, the clean-up last', r.failedAt === null && r.ran.length === steps.length && r.ran[r.ran.length - 1] === 'Remove everything it unpacked', r.failedAt ?? '');
ok('…though every program it ran was printing a client\'s row: they went to files in the work folder, which the last step removes', r.atLoad.includes('said-load.txt') && r.atLoad.includes('said-start.txt'), r.atLoad.join());
const order = (...words) => { let i = -1; return words.every((w) => (i = r.calls.findIndex((c, k) => k > i && c.startsWith(w))) >= 0); };
ok('…it took the newest green copy, once GitHub said main holds the commit it was made from', r.calls.filter((c) => c.startsWith('gh ')).join('\n') === 'gh api repos/someone/something/actions/workflows/database-copy.yml/runs?branch=main&status=success&per_page=30 --jq .workflow_runs[] | select(.event == "schedule" or .event == "workflow_dispatch") | "\\(.id) \\(.head_sha)"\ngh api repos/someone/something/compare/0000000000000000000000000000000000000000...refs/heads/main --jq .status // empty', r.calls.filter((c) => c.startsWith('gh ')).join('\n'));
{ // …main's own, scheduled or started by hand, whatever else the list holds
  const work = `${dir}/find`; await Deno.mkdir(work); const github = await githubRuns(work);
  await Deno.writeTextFile(`${work}/step.sh`, steps.find((s) => s.name === 'Find the newest good copy').run);
  const MAIN = '0'.repeat(40), OFF = 'f'.repeat(40);   // a commit main holds, and one it doesn't
  const found = async (world) => { await github.holds({ main: [MAIN], ...world }); await Deno.writeTextFile(`${work}/out`, '');
    const o = await new Deno.Command('bash', { args: ['-e', `${work}/step.sh`], clearEnv: true, stdout: 'null', stderr: 'null', env: { PATH: `${work}:${Deno.env.get('PATH')}`, REPO: 'someone/something', GITHUB_OUTPUT: `${work}/out` } }).output();
    return `${o.code} ${Deno.readTextFileSync(`${work}/out`).trim()}`.trim(); };
  const beside = [aRun('2026-12-22T20:00:00Z', { id: 910, head_branch: 'try-it' }), aRun('2026-12-22T19:00:00Z', { id: 911, head_branch: 'try-it', event: 'schedule' }), aRun('2026-12-22T18:00:00Z', { id: 912, event: 'pull_request' }), aRun('2026-12-22T17:00:00Z', { id: 913, event: 'push' })];
  const daily = [aRun('2026-12-22T16:00:00Z', { id: 105, event: 'schedule', conclusion: 'failure' }), aRun('2026-12-21T16:00:00Z', { id: 104, event: 'schedule' }), aRun('2026-12-20T16:00:00Z', { id: 103, event: 'schedule' })];
  let f = await found({ runs: { 'database-copy.yml': [...beside, ...daily] } }); ok('…main\'s own, whatever else the list holds', f === '0 run=104', f);
  f = await found({ runs: { 'database-copy.yml': [...beside, ...daily, aRun('2026-12-21T18:00:00Z', { id: 106 })] } }); ok('…one started by hand counts like a scheduled one', f === '0 run=106', f);
  f = await found({ runs: { 'database-copy.yml': beside } }); ok('…and with none of main\'s own it names none and stops', f === '1', f);
  // builder item 1024: a copy counts when main holds the commit it was made from
  const off = aRun('2026-12-22T15:00:00Z', { id: 920, head_sha: OFF }), older = '1'.repeat(40);
  for (const [n, elsewhere] of [['on another line than main\'s', { [OFF]: 'diverged' }], ['that isn\'t on main yet', { [OFF]: 'behind' }]]) { f = await found({ runs: { 'database-copy.yml': [off, ...daily] }, elsewhere }); ok(`…a copy made from a commit ${n} is passed over for the next`, f === '0 run=104', f); }
  f = await found({ runs: { 'database-copy.yml': [off, ...daily] } }); ok('…so is one whose commit GitHub doesn\'t know any more', f === '0 run=104', f);
  f = await found({ runs: { 'database-copy.yml': [aRun('2026-12-22T15:00:00Z', { id: 107, head_sha: older }), ...daily] }, main: [MAIN, older] }); ok('…one made before main\'s newest commit counts', f === '0 run=107', f);
  f = await found({ runs: { 'database-copy.yml': [off] }, elsewhere: { [OFF]: 'diverged' } }); ok('…with no other it names none and stops', f === '1', f);
  f = await found({ runs: { 'database-copy.yml': daily }, silent: ['/compare/'] }); ok('…and it stops when GitHub doesn\'t say how main stands to the newest one, rather than take an older', f === '1', f);
}
ok('…the scratch stack and the server are up, tried from inside, closed off, and tried again, before the copy is touched', order('npx --yes supabase@2.122.0 init', 'npx --yes supabase@2.122.0 start -x', 'npx --yes supabase@2.122.0 status -o env', 'npx --yes supabase@2.122.0 functions serve --no-verify-jwt', 'curl http://127.0.0.1:24321/functions/v1/presence/commerce/plans',
  'docker exec supabase_db_restore-rehearsal curl', 'sudo -n iptables -I DOCKER-USER -s 172.18.0.0/16 ! -d 172.18.0.0/16 -j REJECT', 'docker exec supabase_db_restore-rehearsal curl', 'psql ', 'curl http://127.0.0.1:24321/functions/v1/presence/site'), r.calls.join('\n'));
ok('1024: of all the programs it runs, only the one that opens the copy is given the passphrase', r.held.join() === 'openssl', r.held.join());
ok('…every call to a database is to this machine\'s own', r.calls.filter((c) => c.startsWith('psql ')).length === 7 && r.calls.filter((c) => c.startsWith('psql ')).every((c) => c.startsWith('psql postgresql://postgres:postgres@127.0.0.1:24322/postgres ')), r.calls.filter((c) => c.startsWith('psql ')).join(' | '));
ok('…and the command line is never asked for production: only init, start, status and serve', r.calls.filter((c) => c.startsWith('npx ')).every((c) => /^npx --yes supabase@2\.122\.0 (init|start|status|functions serve)\b/.test(c) && !/link|db |--db-url|--project-ref/.test(c)));
ok('…the server is asked for the client the copy holds, as somebody on its studio\'s team', r.asked.length === 1 && r.asked[0]['x-dds-scope-site'] === ID.site && r.asked[0]['x-dds-studio'] === ID.studio && r.asked[0].Authorization === 'Bearer scratch-anon' && r.asked[0].apikey === 'scratch-anon');
const [head, claims, signature] = r.asked[0]['x-dds-user-jwt'].split('.');
const un64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('scratch-jwt-secret-with-32-characters'), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
const said = JSON.parse(text.decode(un64(claims)));
ok('…with a pass signed by the scratch database\'s own key, good for ten minutes', await crypto.subtle.verify('HMAC', key, un64(signature), new TextEncoder().encode(`${head}.${claims}`)) && JSON.parse(text.decode(un64(head))).alg === 'HS256' && said.sub === ID.person && said.aud === 'authenticated' && said.aal === 'aal2' && said.exp - said.iat === 600 && Math.abs(said.iat * 1000 - Date.now()) < 120000, JSON.stringify(said));

ok('an older copy: it says how old', aged.failedAt === null && aged.lines.includes(DONE.replace('less than an hour old', '3 days old')), aged.log);
const LATE = (age) => `::warning title=Restore rehearsal::The newest copy it could find was ${age}. One is due every day: look at the daily copy too.`;
ok('…and that it is late, as a warning on the run\'s own page; a copy of today carries none', aged.lines[3] === LATE('3 days old') && aged.lines.length === 5 && !tells(aged.published) && !good.log.includes('::warning'), aged.log);
for (const [what, it] of [['dated in the future', early], ['whose date can\'t be read', dateless]]) ok(`a copy ${what}: its age is unknown, and the warning is there too`, it.failedAt === null && it.lines.includes(DONE.replace('less than an hour old', 'of an unknown age')) && it.lines[3] === LATE('of an unknown age') && !tells(it.published), it.log);
r = slow;
ok('the database\'s server still reading the new tables: it asks again and passes', r.failedAt === null && r.asked.length === 3, r.log);

ok('a machine whose Docker keeps no place for such a rule: the machine\'s own list takes it, tried the same way', chainless.failedAt === null && chainless.calls.includes('sudo -n iptables -I FORWARD -s 172.18.0.0/16 ! -d 172.18.0.0/16 -j REJECT') && chainless.lines[0] === UP, chainless.log);

// ── Production's Supabase ahead of the one started here ──────────────────────
// Supabase adds a column or a table to its own when it likes. The run goes on without it, names it, and says whether
// the copy held something in it. Everything else of that table still comes back, value for value.
{
  const [a, b, c, d2] = [MOVED, MOVED_EMPTY, 'older', 'works'];
  const [moved, bare2, older, works, counter] = await rehearseAll([{ copy: a }, { copy: b }, { fail: c }, { fail: d2 }, { fail: 'counter' }]);
  const RAISE = 'Passed, but Supabase has moved on in production: raise SUPABASE_CLI_VERSION (docs/RUN-SHEET.md, "Backups").';
  check('a newer production: three columns in one table, a table with something in it, an empty one, a counter, and a table nobody may write', moved, { before: [UP], more: 2, left: [RAISE, ' Not in the version started here, and the copy holds something in it: auth.users.first_new, auth.users.new_mark, storage.newer_things.'
    + ' Not in the version started here, and the copy holds nothing in it: auth.users.last_new, auth.newer_marks.'
    + ' Supabase lets nobody write to it, and the copy holds something in it: storage.vector_indexes. A counter that isn\'t here, or that Supabase lets nobody set: auth.newer_id_seq.'] });
  const was = text.decode((await new Deno.Command('bash', { args: ['-c', 'openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:P -in "$1" | gzip -dc', '_', MOVED], env: { P: PASS }, stdout: 'piped' }).output()).stdout);
  const went2 = moved.loaded ?? '', blank = (s) => s.replace(/[^\n]/g, '');
  ok('…the table keeps every other value as the copy has it, tabs, backslashes and the words for nothing among them', went2.includes('COPY "auth"."users" ("id", "email") FROM stdin;\nu1\tsam.rivera@example.com\nu2\t\\N\nu3\ta\\tb\\\\N\\\\.\n\\.\n'), went2.slice(went2.indexOf('COPY "auth"'), went2.indexOf('COPY "auth"') + 300));
  ok('…nothing else of the copy is touched, and its lines keep their numbers', went2 === `BEGIN;\n${was.replace(MOVED_USERS, MOVED_USERS_IN).replace(NEWER_TABLES, blank(NEWER_TABLES)).replace(VECTORS, blank(VECTORS)).replace(INDEXES, blank(INDEXES)).replace(NEWER_COUNTER, blank(NEWER_COUNTER))}${went2.slice(went2.indexOf('RESET ALL;\nDO $drill$'))}`, went2.slice(0, 3000));
  check('a newer production, with nothing in what is new', bare2, { before: [UP], left: [RAISE, ' Not in the version started here, and the copy holds nothing in it: auth.users.new_mark.'] });
  check('an empty table of Supabase\'s own that the version started here hasn\'t', older, { before: [UP], left: [RAISE, ' Not in the version started here, and the copy holds nothing in it: storage.vector_indexes.'] });
  check('a column the version started here works out itself', works, { before: [UP], left: ['Passed, but something of Supabase\'s own was left out.', ' Worked out by the version started here, not taken from the copy: auth.users.email.'] });
  check('a counter nobody may set', counter, { before: [UP], left: ['Passed, but something of Supabase\'s own was left out.', ' A counter that isn\'t here, or that Supabase lets nobody set: auth.refresh_tokens_id_seq.'] });
  // A right one of Supabase's own roles was given, among the copy's roles: passed over and counted. Every other line goes in as it is.
  const [given, one] = await rehearseAll([{ copy: GIVEN }, { copy: GIVEN_ONE }]);
  check('two rights of Supabase\'s own roles among the copy\'s roles', given, { before: [UP], rights: ' Left out: 2 rights Supabase gives its own roles itself.' });
  check('one of them', one, { before: [UP], rights: ' Left out: 1 right Supabase gives its own roles itself.' });
  ok('…only those lines are passed over: a row that reads like one goes in, and the lines keep their numbers', given.loaded?.startsWith(`BEGIN;\n${ROLES.replace('RESET ALL;', '\n\nRESET ALL;')}${SCHEMA}`) && given.loaded.includes(block('"public"."presence_chores"', '"id"', [RIGHT])), (given.loaded ?? '').slice(0, 900));
}

// ── A load that fails on a client's row ──────────────────────────────────────
r = leaky;
check('a load that stops on a made-up client\'s row, and a database that prints that row', r, { before: [UP], failed: `loading the copy. The scratch database refused a row. It stopped in the rows of public.presence_people. Nothing was kept: it loads in one go.${HELD}` });
ok('…the row was really there to leak: it is in the step\'s own file until the last step removes it', r.atLoad.includes('said-start.txt') && r.ran[r.ran.length - 1] === 'Remove everything it unpacked' && r.failedAt === 'Load the copy and check what came back');
ok('…and nothing went on after it: nothing counted, no question asked', !r.calls.some((c) => c.endsWith(' count')) && !r.asked.length);

// ── Every other way it can fail ──────────────────────────────────────────────
const LOAD = (reason) => `loading the copy. ${reason} Nothing was kept: it loads in one go.${HELD}`;
const WAYS = [
  ['a right the scratch database refuses', { fail: 'row:42501:presence_sites' }, { before: [UP], failed: LOAD('The scratch database refused it a right it needs. It stopped in the structure, at or after public.presence_sites.') }],
  ['an extension that isn\'t there', { fail: 'row:0A000:pg_cron' }, { before: [UP], failed: LOAD('The copy needs an extension, a role or a schema this version of Supabase doesn\'t have. It stopped in the structure, at or after pg_cron.') }],
  ['something already there, by a name that isn\'t public', { fail: 'row:42P07:presence_chores' }, { before: [UP], failed: LOAD('Something the copy makes was already there.') }],
  ['a database out of room', { fail: `row:53100:${ID.site}` }, { before: [UP], failed: LOAD('The scratch database stopped, or ran out of room. It stopped in the rows of public.presence_sites.') }],
  ['a code nobody thought of', { fail: 'row:XX000:SET statement_timeout' }, { before: [UP], failed: LOAD('The reason isn\'t one this script knows: the drill by hand says the line and the error code.') }],
  ['a database that hangs up mid-load', { fail: 'lost' }, { before: [UP], failed: LOAD('The reason isn\'t one this script knows: the drill by hand says the line and the error code.') }],
  ['a table that came back short', { fail: 'short' }, { before: [UP], failed: `counting every table. The rows didn't come back as the copy says in 1 table: public.presence_people.${HELD}` }],
  ['a table of ours that is gone once the copy is in', { fail: 'vanished' }, { before: [UP], failed: `counting every table. The rows didn't come back as the copy says in 1 table: public.presence_people. Not there at all: 1 table.${HELD}` }],
  // Ours: the copy brings its own structure, so whatever of ours is missing is a fault in the copy, and never left out.
  ['a column of ours the copy\'s structure doesn\'t have', { copy: LATER }, { before: [UP], failed: LOAD('The copy needs a column or a table that isn\'t there. It stopped in the rows of public.presence_people. They come with a column the copy\'s structure doesn\'t have, so the structure changed while the copy was made: public.presence_people.nickname. Try the next copy.') }],
  ['a table of ours the copy\'s structure doesn\'t have', { copy: UNMADE }, { before: [UP], failed: LOAD('The copy needs a column or a table that isn\'t there. It stopped in the rows of public.presence_left_over.') }],
  ['a column of ours whose rows never came', { copy: COLUMNLESS }, { before: [UP], failed: `looking for anything more or less than the copy. Something is there that the copy doesn't name, or is missing from it, in 1 table: public.presence_people.email.${HELD}` }],
  ['a table of ours whose rows never came', { copy: ROWLESS }, { before: [UP], failed: `looking for anything more or less than the copy. Something is there that the copy doesn't name, or is missing from it, in 1 table: public.presence_people.${HELD.replace(TABLES, TABLES - 1)}` }],
  ['a copy whose structure names no table the way the daily copy does: nothing to hold the load against', { copy: SHAPELESS }, { before: [UP], failed: 'opening the copy. The passphrase is wrong, or the copy isn\'t whole.' }],
  // A right that isn't one of Supabase's own roles', or isn't in its place, or isn't all the line says: nothing is passed over, so it stops.
  ['a right to one of our own roles, beside one of Supabase\'s own', { copy: GIVEN_OURS }, { before: [UP], failed: LOAD('The scratch database refused it a right it needs. It stopped among the roles, before the first table.') }],
  ['a right with something more behind it on the line', { copy: GIVEN_MORE }, { before: [UP], failed: LOAD('The scratch database refused it a right it needs. It stopped among the roles, before the first table.') }],
  ['such a right after the roles', { copy: GIVEN_LATER }, { before: [UP], failed: LOAD('The scratch database refused it a right it needs. It stopped in the structure, at or after public.presence_people.') }],
  // Supabase's own, where leaving something out wouldn't do.
  ['a value the version started here wants and the copy hasn\'t', { fail: 'wants' }, { before: [UP], failed: `comparing Supabase's own tables with the copy's. The version started here wants a value the copy doesn't have, in auth.users.asked_for, so nothing was loaded.${HELD}` }],
  ['a scratch database without the table of everybody who signs in', { fail: 'nobody-signs-in' }, { before: [UP], failed: `comparing Supabase's own tables with the copy's. Not there, or not to be written, and nothing works without them: auth.users. Nothing was loaded.${HELD}` }],
  ['one whose list of the uploaded files\' places can\'t be written', { fail: 'shut-buckets' }, { before: [UP], failed: `comparing Supabase's own tables with the copy's. Not there, or not to be written, and nothing works without them: storage.buckets. Nothing was loaded.${HELD}` }],
  ['a comparison that comes back empty', { fail: 'blank' }, { before: [UP], failed: `comparing Supabase's own tables with the copy's. Not there, or not to be written, and nothing works without them: auth.users, storage.buckets. Nothing was loaded.${HELD}` }],
  ['Supabase\'s own tables that can\'t be read', { fail: 'unlisted' }, { before: [UP], failed: `comparing Supabase's own tables with the copy's. They couldn't be read, so nothing was loaded.${HELD}` }],
  ['tables that can\'t be counted', { fail: 'uncounted' }, { before: [UP], failed: `counting every table. The rows didn't come back as the copy says in some tables.${HELD}` }],
  ['rows in a table the copy never named', { fail: 'extra-rows' }, { before: [UP], failed: `looking for anything more or less than the copy. Something is there that the copy doesn't name, or is missing from it, in 1 table: auth.sessions.${HELD}` }],
  ['a table the copy never named', { fail: 'extra-table' }, { before: [UP], failed: `looking for anything more or less than the copy. Something is there that the copy doesn't name, or is missing from it, in 1 table: public.presence_left_over.${HELD}` }],
  ['a table of ours that isn\'t there', { fail: 'missing-table' }, { before: [UP], failed: `looking for anything more or less than the copy. Something is there that the copy doesn't name, or is missing from it, in 1 table: public.presence_google_reviews.${HELD}` }],
  ['a table whose row rules are off', { fail: 'walls-off' }, { before: [UP], failed: `the rules that keep studios apart. They are off, or not all there, on 1 table.${HELD}` }],
  ['a rule between studios that didn\'t come back', { fail: 'rule-lost' }, { before: [UP], failed: `the rules that keep studios apart. They are off, or not all there, on 1 table.${HELD}` }],
  ['a timer left on', { fail: 'timers' }, { before: [UP], failed: `the copy's timers. They couldn't be seen to be off.${HELD}` }],
  ['a scratch database that isn\'t empty', { fail: 'busy' }, { before: [UP], failed: 'the checks before loading. The scratch database didn\'t answer, or wasn\'t empty.' }],
  ['a scratch database that is gone', { fail: 'down' }, { before: [UP], failed: 'the checks before loading. The scratch database didn\'t answer, or wasn\'t empty.' }],
  ['the wrong passphrase', { secret: 'x'.repeat(40) }, { before: [UP], failed: 'opening the copy. The passphrase is wrong, or the copy isn\'t whole.' }],
  ['a run with no copy in it', { copy: '' }, { before: [UP], failed: 'opening the copy. The run it came from holds no encrypted copy.' }],
  ['no client to ask for', { fail: 'nobody' }, { before: [UP, LOADED], failed: `asking the app's server for one client. No client a studio looks after was found in the copy.${HELD}` }],
  ['clients that can\'t be read', { fail: 'unread' }, { before: [UP, LOADED], failed: `asking the app's server for one client. The database couldn't say which clients there are.${HELD}` }],
  ['a server that refuses the studio', { fail: 'refused' }, { before: [UP, LOADED], failed: `asking the app's server for one client. It refused somebody on the client's own studio.${HELD}` }],
  ['a server that breaks', { fail: 'broken' }, { before: [UP, LOADED], failed: `asking the app's server for one client. It couldn't read the database.${HELD}` }],
  ['a server that answers for somebody else', { fail: 'another' }, { before: [UP, LOADED], failed: `asking the app's server for one client. Its answer wasn't that client's website.${HELD}` }],
  ['a server that stops answering', { fail: 'silent', extra: { REHEARSAL_ASK_SECONDS: '2' } }, { before: [UP, LOADED], failed: `asking the app's server for one client. It stopped answering.${HELD}` }],
  ['a scratch database that won\'t start', { fail: 'start' }, { failed: 'starting an empty scratch database. The walls check starts the same one: run "Walls between studios" by hand to see why.' }],
  ['a port taken twice', { fail: 'port' }, { failed: 'starting an empty scratch database. The machine had one of its ports taken. It should pass when it runs again.' }],
  ['an image that won\'t download', { fail: 'pull' }, { failed: 'starting an empty scratch database. One of its images couldn\'t be downloaded. It should pass when it runs again.' }],
  ['a scratch database that isn\'t on this machine', { fail: 'elsewhere' }, { failed: 'starting an empty scratch database. It started, but not where it was asked to.' }],
  ['a server that never answers', { fail: 'server', extra: { REHEARSAL_SERVER_SECONDS: '1' } }, { failed: 'starting the app\'s server. It didn\'t answer within four minutes. The walls check starts the same one: run "Walls between studios" by hand to see why.' }],
  ['a server that takes every question and answers none', { fail: 'hangs', extra: { REHEARSAL_SERVER_SECONDS: '2' } }, { failed: 'starting the app\'s server. It didn\'t answer within four minutes. The walls check starts the same one: run "Walls between studios" by hand to see why.' }],
  ['a wall that can\'t be tried', { fail: 'untried' }, { failed: 'closing the scratch database off. It couldn\'t be tried, so nothing was loaded.' }],
  ['a machine that refuses the wall', { fail: 'rule' }, { failed: 'closing the scratch database off. The machine refused the rule that does it, so nothing was loaded.' }],
  ['a wall that doesn\'t hold', { fail: 'open' }, { failed: 'closing the scratch database off. It could still reach the internet, so nothing was loaded.' }],
  ['a run from another branch', { ref: 'refs/heads/try-it' }, { failed: 'the branch. Run this from main. Nothing was done.', summary: false }],
  ['a run from a tag called main', { ref: 'refs/tags/main' }, { failed: 'the branch. Run this from main. Nothing was done.', summary: false }],
  ['no good copy', { fail: 'nocopy' }, { failed: 'finding the newest good copy. GitHub named none of main\'s own.', summary: false }],
  ['GitHub naming something that isn\'t a run', { extra: { STUB_RUN: LOUD } }, { failed: 'finding the newest good copy. GitHub named none of main\'s own.', summary: false }],
  ['a newest copy that main doesn\'t hold, and no other', { extra: { STUB_MAIN: 'diverged' } }, { failed: 'finding the newest good copy. GitHub named none of main\'s own.', summary: false }],
  ['GitHub not saying whether main holds it', { extra: { STUB_MAIN: LOUD } }, { failed: 'finding the newest good copy. GitHub named none of main\'s own.', summary: false }],
  ['no passphrase', { secret: '' }, { failed: 'the passphrase. The repository secret BACKUP_PASSPHRASE isn\'t set, so no copy can be opened.', summary: false }],
];
const went = await rehearseAll(WAYS.map(([, opts]) => opts));
WAYS.forEach(([what, , expect], i) => check(what, went[i], expect));
{ // builder item 1024: every wait goes by the clock, so the run ends in its own words with time to spare, never by GitHub's limit
  const run = (fail) => went[WAYS.findIndex(([, o]) => o.fail === fail)], times = (fail, word) => run(fail).calls.filter((c) => c.startsWith('curl ') && c.endsWith(word)).length;
  ok('1024: a server that keeps every question waiting is given up on by the clock, not after so many tries', times('hangs', '/commerce/plans') >= 1 && times('hangs', '/commerce/plans') <= 4, String(times('hangs', '/commerce/plans')));
  ok('…and so is one that stops answering once the copy is in', times('silent', '/presence/site') >= 1 && times('silent', '/presence/site') <= 3, String(times('silent', '/presence/site')));
  const minutes = (key) => Number(steps.find((s) => s.name?.startsWith(key))?.['timeout-minutes']), [start, load, ask] = ['Start an empty', 'Load the copy', 'Ask the app'].map(minutes), whole = Number(WF.match(/^ {4}timeout-minutes: (\d+)$/m)?.[1]);
  ok('…the three long steps each have a limit of their own, together under the job\'s, so one that hangs fails by its name and the clean-up still has time', [start, load, ask].every((m) => m > 0) && start + load + ask <= whole - 3, `${start} + ${load} + ${ask} of ${whole}`);
  const secs = (name) => Number(SH.match(new RegExp(`\\$\\{${name}:-(\\d+)\\}`))?.[1]), one = (step) => Math.max(...[...SH.slice(SH.indexOf(`\n${step})\n`), SH.indexOf('\n  ;;', SH.indexOf(`\n${step})\n`))).matchAll(/--max-time (\d+)/g)].map((m) => Number(m[1])));
  ok('…and what the script says itself comes before each of those', secs('REHEARSAL_SERVER_SECONDS') === 240 && secs('REHEARSAL_SERVER_SECONDS') + one('start') < start * 60 - 300 && secs('REHEARSAL_ASK_SECONDS') + one('ask') < ask * 60, `${secs('REHEARSAL_SERVER_SECONDS')} ${secs('REHEARSAL_ASK_SECONDS')} ${one('start')} ${one('ask')}`);
}
const elsewhere = went.filter((_, i) => WAYS[i][1].ref);
ok('a run from anywhere but main stops at its first step, which holds no secret: nothing is looked for, fetched, checked out or started', elsewhere.length === 2 && elsewhere.every((x) => x.ran.join() === 'Refuse from anywhere but main,Remove everything it unpacked' && !x.calls.some((c) => /^(gh|npx|psql|curl) /.test(c))) && Object.keys(steps[0].env).join() === 'REF', elsewhere.map((x) => `${x.ran.join()} ${x.calls.join(' ')}`).join(' | '));
r = unfetched;
ok('a copy that won\'t download: nothing is checked out or started, and the clean-up still runs', r.lines.join() === GONE && !r.calls.some((c) => c.startsWith('npx')) && r.ran.length === 5, r.ran.join(' | '));

// The last step can't claim what it didn't do.
const LEFT = 'removing what it unpacked. GitHub deletes the whole machine when the run ends.';
r = stuck;
ok('a scratch database that won\'t go away: the run fails and says so, not "Removed"', r.failedAt === 'Remove everything it unpacked' && r.lines[r.lines.length - 1] === `${ERROR}Failed. Step: ${LEFT}` && !r.log.includes(GONE) && !tells(r.published) && !r.left.length, r.log);
r = dockerless;
ok('Docker not answering is never read as nothing left', r.lines[r.lines.length - 1] === `${ERROR}Failed. Step: ${LEFT}` && !r.log.includes(GONE) && !tells(r.published), r.log);

// ── Production can't be reached, whatever it is given ────────────────────────
const KEYS = ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_URL', 'SUPABASE_DB_PASSWORD', 'PROD_DB_URL', 'PROD_REF', 'DRILL_DB_URL', 'DRILL_REF', 'GH_TOKEN', 'GITHUB_TOKEN'];
const given = await rehearseAll([...KEYS, 'BACKUP_PASSPHRASE'].map((name) => ({ extra: { [name]: name === 'BACKUP_PASSPHRASE' ? PASS : 'given-by-mistake' } })));
const NOTHING = (x) => !x.calls.some((c) => /^(npx|psql|curl|docker exec|sudo -n iptables)/.test(c)) && !/given-by-mistake|fake-passphrase/.test(x.published);
KEYS.forEach((name, i) => ok(`given ${name}: refuses before it starts anything, and never says what it was given`, given[i].lines[0] === `${ERROR}Failed. Step: before anything. This run was given an address or a key it must never have, so nothing was done.` && NOTHING(given[i]), given[i].log));
ok('the passphrase anywhere but the load: refused too', given[KEYS.length].lines[0] === `${ERROR}Failed. Step: before anything. The passphrase is for loading the copy only, so nothing was done.` && NOTHING(given[KEYS.length]), given[KEYS.length].log);
// The loader itself, in a rehearsal: one address, and nothing that opens a project.
async function loader(env) {
  const home = `${dir}/loader${++n}`; await Deno.mkdir(home); await Deno.writeTextFile(`${home}/calls`, '');
  const out = await new Deno.Command('bash', { args: [path('scripts/restore-drill.sh')], cwd: home, clearEnv: true, stdin: 'null', stdout: 'piped', stderr: 'piped',
    env: { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: home, TMPDIR: home, STUB: home, LOUD, DRILL_SCRATCH: '1', SCRATCH_OUT: `${home}/facts`, DB_ARCHIVE: COPY, BACKUP_PASSPHRASE: PASS, DRILL_DB_URL: 'postgresql://postgres:postgres@127.0.0.1:24322/postgres', ...env } }).output();
  return { code: out.code, log: text.decode(out.stdout), calls: Deno.readTextFileSync(`${home}/calls`) };
}
for (const url of ['postgresql://postgres.prodref:pw@aws-0-us-west-1.pooler.example.invalid:5432/postgres', 'postgresql://postgres:postgres@127.0.0.1:24322/postgres?host=db.example.invalid', 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', 'postgresql://postgres:postgres@localhost:24322/postgres', 'service=production']) {
  const l = await loader({ DRILL_DB_URL: url });
  ok(`the loader in a rehearsal takes no other address (${url.slice(0, 60)})`, l.code === 10 && !l.calls && l.log.includes('nowhere else. Nothing was done.'), l.log);
}
for (const name of ['PROD_REF', 'DRILL_REF', 'SUPABASE_ACCESS_TOKEN', 'SITE_ID']) {
  const l = await loader({ [name]: name === 'SITE_ID' ? ID.site : 'anything' });
  ok(`…and is refused with ${name}`, l.code === 10 && !l.calls && l.log.includes('Nothing was done.'), l.log);
}
{ // builder item 1024: the drill for one site hands the passphrase on to the script that seals its rows, and to nothing else but openssl
  const home = `${dir}/one-site`; await Deno.mkdir(home); await Deno.writeTextFile(`${home}/calls`, '');
  await Deno.copyFile(path('scripts/restore-drill.sh'), `${home}/restore-drill.sh`);
  await Deno.writeTextFile(`${home}/site-rows-extract.sh`, 'printf %s "${BACKUP_PASSPHRASE:-}" > "$SITE_OUT"\n');
  const out = await new Deno.Command('bash', { args: [`${home}/restore-drill.sh`], cwd: home, clearEnv: true, stdin: 'null', stdout: 'piped', stderr: 'piped',
    env: { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: home, TMPDIR: home, STUB: home, LOUD, DB_ARCHIVE: COPY, BACKUP_PASSPHRASE: PASS, PROD_REF: 'prodref', DRILL_REF: 'drillref', DRILL_DB_URL: 'postgresql://postgres.drillref:pw@pooler.example.invalid:5432/postgres', SITE_ID: ID.site, SITE_OUT: `${home}/sealed` } }).output();
  const log = text.decode(out.stdout), held = [...new Set(Deno.readTextFileSync(`${home}/held`).trim().split('\n'))].join();
  ok('1024: a drill for one site gives the passphrase to openssl and to the script that seals the site\'s rows, and to nothing else', out.code === 0 && Deno.readTextFileSync(`${home}/sealed`) === PASS && held === 'openssl' && !log.includes(PASS), `${out.code} ${held} ${log.slice(-600)}`);
}
{
  const l = await loader({ SCRATCH_OUT: '' });
  ok('…and stops at once with nowhere to note its counts', l.code !== 0 && !l.calls);
}
ok('the drill by hand keeps its own refusals: the rehearsal\'s are on the other side of one question', /if \[ -n "\$SCRATCH" \]; then\n[\s\S]{0,700}\nelse\n {2}\[ "\$DRILL_REF" != "\$PROD_REF" \] \|\| fail [^\n]+\n {2}case "\$DRILL_DB_URL" in \*"\$PROD_REF"\*\) fail [^\n]+\n {2}case "\$DRILL_DB_URL" in \*"\$DRILL_REF"\*\) ;; \*\) fail /.test(read('scripts/restore-drill.sh')));

// ── The check before a merge: a made-up copy, made and loaded by the same steps ──
const CHECK_WF = read('.github/workflows/restore-rehearsal-check.yml'), CHECK = read('scripts/restore-rehearsal-check.sh');
const CHECK_ON = CHECK_WF.slice(CHECK_WF.indexOf('\non:\n'), CHECK_WF.indexOf('\npermissions:'));
ok('the check runs on a pull request that touches the copy, the rehearsal, the loader or the database\'s structure, and by hand',
  [...CHECK_ON.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]).join() === 'pull_request,workflow_dispatch'
  && ['.github/workflows/restore-rehearsal-check.yml', '.github/workflows/restore-rehearsal.yml', '.github/workflows/database-copy.yml', 'scripts/restore-rehearsal-check.sh', 'scripts/restore-rehearsal.sh', 'scripts/restore-drill.sh', 'scripts/scratch-stack.sh', 'tests/restore/**', 'supabase/migrations/**'].every((p) => CHECK_ON.includes(`\n      - ${p}\n`)), CHECK_ON);
ok('…with no secret and nothing but the code to read, and the checkout leaves no token behind', !/secrets\.|github\.token/.test(CHECK_WF) && /^permissions:\n {2}contents: read\n(?! {2}\S)/m.test(CHECK_WF) && (CHECK_WF.match(/permissions:/g) || []).length === 1 && CHECK_WF.includes('persist-credentials: false'));
ok('…on the version the daily copy is made with and the rehearsal starts', new Set([CHECK_WF, WF, COPY_WF].map((y) => y.match(/SUPABASE_CLI_VERSION: "(.+)"/)?.[1])).size === 1 && !/supabase@\d/.test(CHECK));
ok('…and it names no address but this machine\'s, nor production', !/qksstlqzbhesadrrofgn|supabase\.(co|com)/.test(bare(CHECK_WF) + bare(CHECK)) && [...new Set([...bare(CHECK).matchAll(/postgresql:\/\/[^\s"']+|https?:\/\/[^\s"']+/g)].map((m) => m[0]))].join() === 'postgresql://postgres:postgres@127.0.0.1:24322/postgres');
ok('its people and rows are made up', [...`${CHECK.replace('postgres:postgres@127.0.0.1', '')}${read('tests/restore/rows.sql')}${read('tests/restore/newer.sql')}`.matchAll(/[\w.$-]+@[\w.-]+\.\w+/g)].every((m) => m[0].endsWith('@restore.test')));

const MOVED_ON = `SET session_replication_role = replica;\n\n${
  block('"auth"."users"', '"id", "email", "made_up_note"', ['u1\towner@restore.test\tmade\\tup', 'u2\tmate@restore.test\t\\N'])}${
  block('"auth"."made_up_things"', '"id", "said"', ['1\tone', '2\ttwo'])}${
  block('"public"."presence_sites"', '"id", "name"', [`${ID.site}\tMaple & Main`])}${
  block('"public"."presence_people"', '"id", "email"', ['p1\tmaple@restore.test'])}${
  block('"public"."presence_chores"', '"id"', [])}${
  block('"storage"."buckets"', '"id"', ['made-up'])}${
  block('"storage"."made_up_empty"', '"id"', [])}SELECT pg_catalog.setval('"auth"."made_up_things_id_seq"', 2, true);\n\n\nRESET ALL;\n`;
const BEFORE = ['auth.users', 'auth.users.email', 'auth.users.id', 'storage.buckets', 'storage.buckets.id'], AFTER = ['auth.made_up_things', 'auth.made_up_things.id', 'auth.made_up_things.said', 'auth.users.made_up_note', 'storage.made_up_empty', 'storage.made_up_empty.id'];
async function checkRun({ fail = '', after = AFTER, roles = ROLES.replace('RESET ALL;', `${RIGHT}\nRESET ALL;`), extra = {} } = {}) {
  const home = `${dir}/check${++n}`, [stub, temp, code] = [`${home}/stub`, `${home}/temp`, `${home}/code`];
  for (const d of [stub, `${stub}/dump`, temp, `${home}/home`, `${code}/scripts`, `${code}/tests/restore`, `${code}/.github/workflows`, `${code}/supabase/functions/presence`, `${code}/supabase/migrations`]) await Deno.mkdir(d, { recursive: true });
  for (const f of ['scripts/restore-rehearsal-check.sh', 'scripts/restore-rehearsal.sh', 'scripts/restore-drill.sh', 'scripts/scratch-stack.sh', 'tests/restore/rows.sql', 'tests/restore/newer.sql', '.github/workflows/database-copy.yml']) await Deno.copyFile(path(f), `${code}/${f}`);
  await Deno.writeTextFile(`${code}/supabase/functions/presence/index.ts`, '// this commit\'s server\n');
  await Deno.writeTextFile(`${code}/supabase/migrations/0001_made_up.sql`, `${MIGRATION}alter table presence_people add column owner_email text;\n`);
  await Deno.writeTextFile(`${code}/supabase/migrations/0004_fenced.sql`, 'select 1;\n');
  for (const [k, v] of Object.entries({ 'dump/roles.sql': roles, 'dump/schema.sql': SCHEMA, 'dump/data.sql': MOVED_ON, before: BEFORE.map((l) => `${l}\n`).join(''), after: after.map((l) => `${l}\n`).join(''), calls: '', asked: '' })) await Deno.writeTextFile(`${stub}/${k}`, v);
  await Deno.writeTextFile(`${home}/summary`, '');
  const out = await new Deno.Command('bash', { args: ['-c', 'exec bash "$1" 2>&1', '_', `${code}/scripts/restore-rehearsal-check.sh`], cwd: code, clearEnv: true, stdin: 'null', stdout: 'piped',
    env: { PATH: `${bin}:${Deno.env.get('PATH')}`, HOME: `${home}/home`, RUNNER_TEMP: temp, GITHUB_STEP_SUMMARY: `${home}/summary`, LANG: 'C.UTF-8', PYTHONDONTWRITEBYTECODE: '1', SUPABASE_CLI_VERSION: '2.122.0', REHEARSAL_WAIT_SECONDS: '0', REHEARSAL_SERVER_SECONDS: '60',
      SCRATCH_RETRY_SECONDS: '0', STUB: stub, FAIL: fail, LOUD: 'made up', STUDIO: ID.studio, PERSON: ID.person, SITE: ID.site, ...extra } }).output();
  const files = filesUnder(temp), r = { code: out.code, log: text.decode(out.stdout), summary: Deno.readTextFileSync(`${home}/summary`), calls: Deno.readTextFileSync(`${stub}/calls`) };
  r.step = files.filter((f) => f.endsWith('/copy.sh')).map((f) => Deno.readTextFileSync(f))[0];
  r.migrations = files.filter((f) => /\/made-up\.\w+\/supabase\/migrations\//.test(f)).map((f) => f.split('/').pop());
  r.up = ['boxes', 'serving'].filter((f) => { try { return Deno.statSync(`${stub}/${f}`).isFile; } catch { return false; } });
  await Deno.remove(home, { recursive: true });
  return r;
}
const CHECKS = Object.entries({ good: {}, short: { fail: 'short' }, refused: { fail: 'refused' }, lax: { fail: 'lax' }, unsaid: { after: [...AFTER, 'auth.users.made_up_extra'] }, unknown: { after: AFTER.filter((l) => !l.startsWith('storage.')) }, nodump: { fail: 'nodump' }, rowsql: { fail: 'rowsql' }, 'nobody-made': { fail: 'nobody-made' }, ours: { roles: among('GRANT SET ON PARAMETER "log_min_messages" TO "studio_helper";') }, ungiven: { roles: ROLES }, given: { extra: { SUPABASE_DB_URL: 'given-by-mistake' } } }), checks = {};
await Promise.all(Array.from({ length: 4 }, async () => { for (let next; (next = CHECKS.shift());) checks[next[0]] = await checkRun(next[1]); }));
const ran = checks.good, WHOLE = 'Restore rehearsal check: a made-up copy, made as the daily one is from a newer Supabase than version 2.122.0 starts, came back whole in the weekly rehearsal, and the 4 things of Supabase\'s own it left out were named. A copy missing something of ours was refused by name.';
ok('the check passes on a copy from a newer Supabase, and says what that proves', ran.code === 0 && ran.log.trimEnd().endsWith(WHOLE) && ran.summary === `${WHOLE}\n`, ran.log.slice(-2500));
ok('…having copied it with the daily copy\'s own step, word for word', ran.step === copyStep.run, ran.step?.slice(0, 300));
ok('…with the database changes production has, and not the fenced ones', ran.migrations.join() === '0001_made_up.sql', ran.migrations.join());
ok('…after a copy with a column too many was refused by its name, which leaves no mark of failure on the run', ran.log.includes('(error) Failed. Step: loading the copy. The copy needs a column or a table that isn\'t there. It stopped in the rows of public.presence_sites. They come with a column the copy\'s structure doesn\'t have, so the structure changed while the copy was made: public.presence_sites.owner_email. Try the next copy.') && !/^::/m.test(ran.log), ran.log);
ok('…and ended the made-up production before the rehearsal started, and everything at the end', ran.calls.indexOf(' stop --no-backup') < ran.calls.lastIndexOf(' init') && ran.calls.indexOf(' stop --no-backup') > 0 && !ran.up.length, ran.up.join());
for (const [key, says] of Object.entries({
  short: 'The made-up copy didn\'t come back whole (above). Would the real one?', refused: 'The app\'s server didn\'t answer for the made-up client (above).', lax: 'A copy whose rows have a column its structure doesn\'t was loaded all the same.',
  unsaid: 'What it says was left out isn\'t what is new (above: < new and not said, > said and not new).', unknown: 'storage.made_up_empty isn\'t among what is new, so this would prove nothing.', nodump: 'The made-up production couldn\'t be copied (above).',
  ours: 'It was refused, but not by name (above).', rowsql: 'The made-up rows didn\'t go in (above). A new rule on one of these tables? tests/restore/rows.sql', 'nobody-made': 'The made-up people couldn\'t be made.', given: 'This was given an address or a key it must never have (SUPABASE_DB_URL), so nothing was done.',
})) ok(`the check fails, and says why (${key})`, checks[key].code === 1 && checks[key].log.includes(`::error title=Restore rehearsal check::${says}\n`) && checks[key].summary === `Restore rehearsal check: failed. ${says}\n` && !checks[key].log.includes('given-by-mistake') && !checks[key].up.length, `${checks[key].code} ${checks[key].log.slice(-1500)}`);
ok('…a copy that is refused some other way: where, and in the database\'s own words, part by part', checks.ours.log.includes('Loading the copy into the drill project stopped at line 4 of') && checks.ours.log.includes('among the roles, before the first table') && checks.ours.log.includes('What the scratch database says to each part of that copy (every row in it is made up):\n  made up\n  0000-the-roles-and-the-structure.sql:4: ERROR:  42501'), checks.ours.log.slice(-2500));
ok('…words the weekly run has no way to print', [...(bare(SH) + bare(read('scripts/restore-drill.sh'))).matchAll(/VERBOSITY=\w+/g)].join() === 'VERBOSITY=sqlstate' && !/What the scratch database says/.test(bare(SH) + bare(read('scripts/restore-drill.sh'))) && !bare(read('.github/workflows/restore-rehearsal.yml')).includes('restore-rehearsal-check'));
ok('…it holds the rights that were passed over against the copy\'s, and passes on a copy without any', ran.log.includes('answered for one client. Left out: 1 right Supabase gives its own roles itself.') && checks.ungiven.code === 0 && !checks.ungiven.log.includes('Left out: '), checks.ungiven.log.slice(-900));
ok('…and asks no program for the last lines of several files at once in a way only this Mac\'s knows', !/\b(tail|head) -\d+ +[^|;)\n]/.test(bare(CHECK)));
ok('…and given a key by mistake it starts nothing', !/^(npx|curl|psql|docker exec)/m.test(checks.given.calls), checks.given.calls);

await Deno.remove(dir, { recursive: true });
const passed = results.filter((x) => x.p).length;
console.log(`\n════ RESTORE REHEARSAL (952): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
