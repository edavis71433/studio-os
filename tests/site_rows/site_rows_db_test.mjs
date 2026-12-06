// ── One site's rows, brought back, on a scratch database (builder item 614) ──────────────
//   SCRATCH_PG=postgresql://postgres:…@localhost:25432 deno run --allow-read --allow-write --allow-run --allow-env tests/site_rows/site_rows_db_test.mjs
// Runs only on a throwaway Postgres made for the run (.github/workflows/site-rows-check.yml),
// never against production or staging. It makes four databases on it:
//   copytime   production on the day of the daily copy: two sites, with made-up rows;
//   drillref   the throwaway drill project, empty until the drill loads the copy into it;
//   prodref    production now: some of site one's rows gone, one changed, one newer, and
//              site two missing rows of its own that must stay missing;
//   prodbad    production with things that stop an add part-way.
// Then it runs the real scripts: restore-drill.sh with a site (which runs site-rows-extract.sh)
// and site-rows-load.sh, the dry run and the add, and checks what each database holds after.

const PG = Deno.env.get('SCRATCH_PG');
if (!PG) { console.log('FAIL  needs SCRATCH_PG, a scratch Postgres made for this run (.github/workflows/site-rows-check.yml)'); Deno.exit(1); }
if (!/@(localhost|127\.0\.0\.1)(:\d+)?$/.test(PG)) { console.log('FAIL  SCRATCH_PG must be a database on this machine'); Deno.exit(1); }

const ROOT = new URL('../../', import.meta.url);
const path = (p) => decodeURIComponent(new URL(p, ROOT).pathname);
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };
const text = new TextDecoder();
const dir = await Deno.makeTempDir({ prefix: 'site-rows-db-test-' });
const PASS = 'scratch-passphrase-'.repeat(3);
const FLAGS = '-aes-256-cbc -pbkdf2 -iter 600000 -md sha256';

// ── Made-up ids and words. ROW-TEXT marks every row's words, to prove none reaches a log. ──
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const S1 = id(1), S2 = id(2), C1 = id(11), C2 = id(12);
const P1 = id(101), P2 = id(102), P3 = id(103), P4 = id(104), P5 = id(105), P6 = id(106), Q1 = id(201), Q2 = id(202);
const M1 = id(301), M2 = id(302), N1 = id(401), T1 = id(501), O1 = id(601), U1 = id(701);
const NOT_THERE = id(999);
const ROW_TEXT = 'ROW-TEXT';
const exists = (f) => { try { return Deno.statSync(f).isFile; } catch { return false; } };

async function psql(db, args, input) {
  const p = new Deno.Command('psql', { args: [`${PG}/${db}`, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', ...args], stdin: input === undefined ? 'null' : 'piped', stdout: 'piped', stderr: 'piped' }).spawn();
  if (input !== undefined) { const w = p.stdin.getWriter(); await w.write(new TextEncoder().encode(input)); await w.close(); }
  const r = await p.output();
  if (r.code !== 0) throw new Error(`psql ${db}: ${text.decode(r.stderr)}`);
  return text.decode(r.stdout).trim();
}
const sql = (db, q) => psql(db, ['-c', q]);
const script = (db, body) => psql(db, ['-f', '-'], body);

const SCHEMA = `
create table public.clients (id uuid primary key, name text not null);
create table public.presence_sites (id uuid primary key, client_id uuid references public.clients(id), name text not null,
  unfinished_sections jsonb, last_change_at timestamptz, created_at timestamptz not null default now());
create table public.presence_pages (id uuid primary key, site_id uuid not null references public.presence_sites(id) on delete cascade,
  slug text not null, title text not null, parent_id uuid references public.presence_pages(id), unique (site_id, slug));
create table public.presence_media (id uuid primary key, site_id uuid not null references public.presence_sites(id) on delete cascade, path text not null);
create table public.presence_change_events (id bigint generated always as identity primary key,
  site_id uuid not null references public.presence_sites(id) on delete cascade,
  entity_type text not null check (entity_type in ('page', 'media', 'restore', 'settings')),
  action text not null check (action in ('create', 'update', 'delete', 'restore')),
  summary text not null default '', actor_kind text not null default 'client' check (actor_kind in ('client', 'staff', 'operator', 'system')),
  provenance text not null default 'human' check (provenance in ('human', 'ai_approved', 'import')),
  detail jsonb not null default '{}', created_at timestamptz not null default now());
create table public.presence_tasks (id uuid primary key, site_id uuid not null references public.presence_sites(id), title text not null,
  asked_at timestamptz, title_length int generated always as (length(title)) stored);
create table public.email_outbox (id uuid primary key, site_id uuid, to_email text not null, status text not null);
create table public.unrelated (id uuid primary key, note text not null);
-- production's trigger that updates the site row when its history grows (presence_note_site_change)
create function public.note_site_change() returns trigger language plpgsql as $f$
begin update public.presence_sites set last_change_at = now(), unfinished_sections = null where id = new.site_id; return new; end $f$;
create trigger presence_change_events_site after insert on public.presence_change_events for each row execute function public.note_site_change();
-- and the one that stamps a task's "asked" time on insert (presence_tasks_stamp_asked)
create function public.stamp_asked() returns trigger language plpgsql as $f$
begin new.asked_at := coalesce(new.asked_at, now()); return new; end $f$;
create trigger presence_tasks_asked before insert on public.presence_tasks for each row execute function public.stamp_asked();
`;
const TABLES = ['clients', 'presence_sites', 'presence_pages', 'presence_media', 'presence_change_events', 'presence_tasks', 'email_outbox', 'unrelated'];
// Every row the copy held, as plain inserts (replica mode: the seed fires no trigger).
const COPY_ROWS = `
set session_replication_role = replica;
insert into public.clients values ('${C1}', '${ROW_TEXT} client one'), ('${C2}', '${ROW_TEXT} client two');
insert into public.presence_sites (id, client_id, name, unfinished_sections, last_change_at, created_at) values
  ('${S1}', '${C1}', '${ROW_TEXT} site one', null, '2026-11-01T10:00:00Z', '2026-10-01T10:00:00Z'),
  ('${S2}', '${C2}', '${ROW_TEXT} site two', null, '2026-11-01T10:00:00Z', '2026-10-01T10:00:00Z');
insert into public.presence_pages values
  ('${P1}', '${S1}', 'home', '${ROW_TEXT} home', null), ('${P2}', '${S1}', 'about', '${ROW_TEXT} about', null),
  ('${P3}', '${S1}', 'team', '${ROW_TEXT} team, under about', '${P2}'), ('${P5}', '${S1}', 'contact', '${ROW_TEXT} contact, the old one', null),
  ('${Q1}', '${S2}', 'home', '${ROW_TEXT} two home', null), ('${Q2}', '${S2}', 'menu', '${ROW_TEXT} two menu', null);
insert into public.presence_media values ('${M1}', '${S1}', 'one/a.jpg'), ('${M2}', '${S1}', 'one/b.jpg'), ('${N1}', '${S2}', 'two/a.jpg');
insert into public.presence_change_events (id, site_id, entity_type, action, summary, created_at) overriding system value values
  (1, '${S1}', 'page', 'create', '${ROW_TEXT} made home', '2026-11-01T10:00:00Z'), (2, '${S1}', 'page', 'update', '${ROW_TEXT} changed about', '2026-11-02T10:00:00Z'),
  (3, '${S2}', 'page', 'create', '${ROW_TEXT} made two home', '2026-11-03T10:00:00Z');
insert into public.presence_tasks (id, site_id, title, asked_at) values ('${T1}', '${S1}', '${ROW_TEXT} send the photos', null);
insert into public.email_outbox values ('${O1}', '${S1}', 'someone@example.com', 'queued');
insert into public.unrelated values ('${U1}', '${ROW_TEXT} no site here');
select setval(pg_get_serial_sequence('public.presence_change_events', 'id'), 3);
`;

for (const db of ['copytime', 'drillref', 'prodref', 'prodbad']) {
  await sql('postgres', `drop database if exists ${db}`);
  await sql('postgres', `create database ${db}`);
}
await script('copytime', SCHEMA + COPY_ROWS);

// ── The daily copy, in database-copy.yml's own shape: the structure, then every table's rows,
//    then its list. Encrypted with the copy's settings. ──────────────────────────────────────
let copyText = SCHEMA + '\nSET session_replication_role = replica;\n';
const listLines = [];
let allRows = 0;
for (const t of TABLES) {
  const cols = await sql('copytime', `select string_agg('"' || column_name || '"', ', ' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = '${t}' and is_generated = 'NEVER'`);
  const rows = await psql('copytime', ['-c', `copy (select ${cols} from public.${t}) to stdout`]);
  const lines = rows ? rows.split('\n') : [];
  copyText += `\nCOPY "public"."${t}" (${cols}) FROM stdin;\n${lines.map((l) => l + '\n').join('')}\\.\n`;
  listLines.push(`-- rows\t"public"."${t}"\t${lines.length}`);
  allRows += lines.length;
}
const MADE = '2026-12-01T09:11:00Z';
copyText += `\n-- Studio OS database copy, made ${MADE}\n${listLines.join('\n')}\n-- end of the copy: ${TABLES.length} tables, ${allRows} rows\n`;
await Deno.writeTextFile(`${dir}/copy.sql`, copyText);
const seal = async (from, to) => {
  const r = await new Deno.Command('bash', { args: ['-c', `gzip -n < "$1" | openssl enc ${FLAGS} -salt -pass env:P -out "$2"`, '_', from, to], env: { P: PASS, PATH: Deno.env.get('PATH') } }).output();
  if (r.code) throw new Error('could not seal ' + from);
};
const unseal = async (file) => {
  const r = await new Deno.Command('bash', { args: ['-c', `openssl enc -d ${FLAGS} -pass env:P -in "$1" | gzip -dc`, '_', file], env: { P: PASS, PATH: Deno.env.get('PATH') }, stdout: 'piped', stderr: 'null' }).output();
  return { code: r.code, body: text.decode(r.stdout) };
};
await seal(`${dir}/copy.sql`, `${dir}/database-2026-12-01.sql.gz.enc`);
await Deno.remove(`${dir}/copy.sql`);

// ── Production now ─────────────────────────────────────────────────────────────────────
async function production(db) {
  await script(db, SCHEMA + COPY_ROWS + `
set session_replication_role = replica;
-- since the copy: site one's home, team and old contact pages went, about was changed, a new contact page took
-- the slug, a new page came; one photo and one history line went; the task went; site two lost a page and a photo
delete from public.presence_pages where id in ('${P1}', '${P3}', '${P5}', '${Q2}');
update public.presence_pages set title = 'newer about' where id = '${P2}';
insert into public.presence_pages values ('${P4}', '${S1}', 'news', 'newer news', null), ('${P6}', '${S1}', 'contact', 'newer contact', null);
delete from public.presence_media where id in ('${M2}', '${N1}');
delete from public.presence_change_events where id = 2;
insert into public.presence_change_events (id, site_id, entity_type, action, summary, created_at) overriding system value values (4, '${S1}', 'settings', 'update', 'newer change', '2026-12-02T10:00:00Z');
select setval(pg_get_serial_sequence('public.presence_change_events', 'id'), 4);
delete from public.presence_tasks where id = '${T1}';
delete from public.email_outbox;
update public.presence_sites set name = 'newer site one name', unfinished_sections = '{"kept": true}', last_change_at = '2026-12-02T10:00:00Z' where id = '${S1}';
`);
}
await production('prodref');
// Every table's rows, in one fingerprint: what "nothing changed" is measured by.
const print = (db) => sql(db, `select md5(string_agg(x, '|' order by x)) from (${TABLES.map((t) => `select '${t}:' || coalesce(md5(string_agg(t::text, ',' order by t::text)), '-') as x from public.${t} t`).join(' union all ')}) s`);

// ── The scripts ────────────────────────────────────────────────────────────────────────
async function run(file, env) {
  const summary = `${dir}/summary-${crypto.randomUUID()}`;
  await Deno.writeTextFile(summary, '');
  const tmp = await Deno.makeTempDir({ dir, prefix: 'run-' });
  const r = await new Deno.Command('bash', { args: [path(file)], cwd: tmp, clearEnv: true, stdout: 'piped', stderr: 'piped',
    env: { PATH: Deno.env.get('PATH'), HOME: dir, TMPDIR: tmp, GITHUB_STEP_SUMMARY: summary, BACKUP_PASSPHRASE: PASS, ...env } }).output();
  const log = text.decode(r.stdout) + text.decode(r.stderr);
  const left = [...Deno.readDirSync(tmp)].map((e) => e.name);
  return { code: r.code, log, summary: Deno.readTextFileSync(summary), left };
}
const SITE_FILE = `${dir}/site-rows-2026-12-06.sql.gz.enc`;
const DRILL = { PROD_REF: 'prodref', DRILL_REF: 'drillref', DRILL_DB_URL: `${PG}/drillref`, DB_ARCHIVE: `${dir}/database-2026-12-01.sql.gz.enc` };

// ── 1. The drill, given a site, brings the copy back and writes that site's rows ─────────
let d = await run('scripts/restore-drill.sh', { ...DRILL, SITE_ID: NOT_THERE, SITE_OUT: SITE_FILE });
ok('the drill refuses a site the copy doesn\'t have, and writes no file', d.code === 1 && d.log.includes('The copy has no site with the id') && !exists(SITE_FILE), d.log.slice(-300));
await sql('postgres', 'drop database drillref'); await sql('postgres', 'create database drillref');
d = await run('scripts/restore-drill.sh', { ...DRILL, SITE_ID: S1, SITE_OUT: SITE_FILE });
ok('the drill, given site one, loads the copy and writes its rows into their own file', d.code === 0 && exists(SITE_FILE) && d.log.includes('Tables holding the rows the copy says: 8 of 8.'), d.log.slice(-600));
ok('…and leaves the uploaded files out, saying so', d.log.includes('so the uploaded files were left out') && !d.log.includes('Opening the newest copy of the uploaded files'));
ok('…the drill log and summary carry counts and table names, never a row', !d.log.includes(ROW_TEXT) && !d.summary.includes(ROW_TEXT));
const raw = Deno.readFileSync(SITE_FILE);
ok('the file is ciphertext', text.decode(raw.slice(0, 8)) === 'Salted__' && !text.decode(raw).includes(ROW_TEXT));
const opened = await unseal(SITE_FILE);
const body = opened.body;
ok('…which opens with the passphrase, and starts with the site and where it came from', opened.code === 0 && body.startsWith(`-- Studio OS site rows\n-- site ${S1}\n-- from drillref\n-- copy made ${MADE}\n-- written `));
ok('…holds site one\'s rows and none of site two\'s', [S1, P1, P2, P3, P5, M1, M2, T1].every((x) => body.includes(x)) && ![S2, Q1, Q2, N1, C2].some((x) => body.includes(x)));
ok('…leaves out the emails waiting to go, and every table with no site column', !body.includes('"public"."email_outbox"') && !body.includes('"public"."unrelated"') && !body.includes('"public"."clients"') && !body.includes(O1) && !body.includes(U1));
ok('…ends with its own list: each table and its count', body.includes('-- rows\t"public"."presence_sites"\t1\n') && body.includes('-- rows\t"public"."presence_pages"\t4\n') && body.includes('-- rows\t"public"."presence_media"\t2\n')
  && body.includes('-- rows\t"public"."presence_change_events"\t2\n') && body.includes('-- rows\t"public"."presence_tasks"\t1\n') && body.endsWith('-- end of the site rows: 5 tables, 10 rows\n'), body.slice(-300));
ok('…and never the generated column, which goes in by itself', !body.includes('"title_length"'));
ok('a wrong passphrase doesn\'t open it', (await new Deno.Command('bash', { args: ['-c', `openssl enc -d ${FLAGS} -pass pass:wrong-wrong-wrong-wrong-wrong-wrong -in "$1" | gzip -dc`, '_', SITE_FILE], stdout: 'null', stderr: 'null' }).output()).code !== 0);

// ── 2. The dry run ─────────────────────────────────────────────────────────────────────
const LOAD = { PROD_REF: 'prodref', PROD_DB_URL: `${PG}/prodref`, SITE_FILE, PHRASE: `bring back ${S1}` };
const before = await print('prodref');
let l = await run('scripts/site-rows-load.sh', LOAD);
const code = (l.log.match(/The code for exactly these: ([0-9A-F]{4}-[0-9A-F]{4})/) || [])[1];
ok('the dry run finishes and gives a code', l.code === 0 && !!code, l.log.slice(-800));
ok('…its counts are right, table by table', l.log.includes('It would add 5 rows to 4 tables:') && l.log.includes('"public"."presence_pages": would add 2 of the 4 rows in the file')
  && l.log.includes('"public"."presence_media": would add 1 of the 2 rows in the file') && l.log.includes('"public"."presence_change_events": would add 1 of the 2 rows in the file')
  && l.log.includes('"public"."presence_tasks": would add 1 of the 1 rows in the file') && l.log.includes('1 more table with rows of this site in the file: every one is already here'), l.log);
ok('…and nothing was kept: production is exactly as it was', (await print('prodref')) === before);
ok('…its log and summary carry counts, table names and the code, never a row', !l.log.includes(ROW_TEXT) && !l.summary.includes(ROW_TEXT) && l.summary.includes(code || 'no code'));
ok('…and it leaves no readable file behind', l.left.length === 0, l.left.join());
const again = await run('scripts/site-rows-load.sh', LOAD);
ok('a second dry run on the same production gives the same code', again.log.includes(`The code for exactly these: ${code}`));

// ── 3. The add refuses what it should, and changes nothing when it does ───────────────────
const refusals = [
  ['a wrong code', { CODE: 'AAAA-0000' }, 'The code doesn\'t match what this run found'],
  ['a code that isn\'t a code', { CODE: 'yes please' }, 'The code is the eight letters and numbers'],
  ['a phrase without the words', { PHRASE: S1, CODE: code }, 'Type bring back, one space, and the site\'s id'],
  ['a phrase naming another site', { PHRASE: `bring back ${S2}`, CODE: code }, 'The file holds another site\'s rows'],
  ['a database that isn\'t production', { PROD_DB_URL: `${PG}/prodbad`, CODE: code }, 'The database address isn\'t production\'s'],
];
for (const [label, env, says] of refusals) {
  const x = await run('scripts/site-rows-load.sh', { ...LOAD, ...env });
  ok(`the add refuses ${label}, and production is as it was`, x.code === 1 && x.log.includes(says) && (await print('prodref')) === before && !x.log.includes(ROW_TEXT), x.log.slice(-300));
}

// ── 4. The add, with the dry run's code ─────────────────────────────────────────────────
l = await run('scripts/site-rows-load.sh', { ...LOAD, CODE: code.toLowerCase().replace('-', '') });
ok('the add, with the dry run\'s code, adds the 5 rows in one go', l.code === 0 && l.log.includes('Added 5 rows to 4 tables, in one go:'), l.log.slice(-800));
const pages = await sql('prodref', `select string_agg(id || ':' || title, ',' order by id) from public.presence_pages where site_id = '${S1}'`);
ok('…the missing pages are back, as the copy had them', pages.includes(`${P1}:${ROW_TEXT} home`) && pages.includes(`${P3}:${ROW_TEXT} team, under about`));
ok('…a page production changed since keeps its newer words', pages.includes(`${P2}:newer about`) && !pages.includes(`${P2}:${ROW_TEXT}`));
ok('…a page whose address a newer page took stays out, and the newer one stays', pages.includes(`${P6}:newer contact`) && !pages.includes(P5) && pages.includes(`${P4}:newer news`));
ok('…the missing photo and history line are back, the history line under its own number', (await sql('prodref', `select count(*) from public.presence_media where id = '${M2}'`)) === '1'
  && (await sql('prodref', `select summary from public.presence_change_events where id = 2`)) === `${ROW_TEXT} changed about`);
const task = await sql('prodref', `select coalesce(asked_at::text, 'none') || '|' || title_length from public.presence_tasks where id = '${T1}'`);
ok('…the task is back exactly as it was: no trigger stamped it, and its generated column is worked out', task === `none|${`${ROW_TEXT} send the photos`.length}`, task);
const site = await sql('prodref', `select name || '|' || unfinished_sections::text || '|' || last_change_at from public.presence_sites where id = '${S1}'`);
ok('…the site\'s own row is untouched: no trigger ran on it, and its newer name stays', site === 'newer site one name|{"kept": true}|2026-12-02 10:00:00+00', site);
ok('…site two is untouched: its missing page and photo stay missing', (await sql('prodref', `select count(*) from public.presence_pages where id = '${Q2}'`)) === '0'
  && (await sql('prodref', `select count(*) from public.presence_media where id = '${N1}'`)) === '0');
ok('…no email waiting to go came back', (await sql('prodref', 'select count(*) from public.email_outbox')) === '0');
const line = await sql('prodref', `select entity_type || '|' || action || '|' || actor_kind || '|' || provenance || '|' || summary || '|' || (detail->'one_site_restore')::text from public.presence_change_events where site_id = '${S1}' and entity_type = 'restore'`);
ok('…one line in the site\'s history says so, with counts and the copy\'s day only', line.startsWith('restore|restore|system|import|Brought back 5 rows of this site from the copy of the database made 2026-12-01|') && line.includes('"presence_pages": 2') && !line.includes(ROW_TEXT), line);
ok('…the history line takes a fresh number, after the newest', (await sql('prodref', `select id from public.presence_change_events where entity_type = 'restore'`)) === '5');
ok('…its log and summary carry counts, never a row', !l.log.includes(ROW_TEXT) && !l.summary.includes(ROW_TEXT));
const after = await print('prodref');
l = await run('scripts/site-rows-load.sh', { ...LOAD, CODE: code });
ok('the same add a second time adds nothing, and says why', l.code === 1 && l.log.includes('Every row of this site in the file is already here') && (await print('prodref')) === after, l.log.slice(-300));
l = await run('scripts/site-rows-load.sh', LOAD);
ok('…and a dry run now finds nothing to add', l.code === 0 && l.log.includes('Dry run: nothing to add.'));

// ── 5. A file that isn't what it says ───────────────────────────────────────────────────
async function reseal(edit, name) {
  const f = `${dir}/${name}`;
  await Deno.writeTextFile(`${dir}/plain`, edit(body));
  await seal(`${dir}/plain`, f);
  await Deno.remove(`${dir}/plain`);
  return f;
}
await production('prodbad');
const badBefore = await print('prodbad');
const BAD = { PROD_REF: 'prodbad', PROD_DB_URL: `${PG}/prodbad`, PHRASE: `bring back ${S1}` };
let f = await reseal((b) => b.replace('-- from drillref', '-- from prodbad'), 'from-prod.enc');
l = await run('scripts/site-rows-load.sh', { ...BAD, SITE_FILE: f });
ok('a file written from production itself is refused', l.code === 1 && l.log.includes('written from production, not from a copy') && (await print('prodbad')) === badBefore);
f = await reseal((b) => b.replace('-- rows\t"public"."presence_pages"\t4', '-- rows\t"public"."presence_pages"\t3'), 'short.enc');
l = await run('scripts/site-rows-load.sh', { ...BAD, SITE_FILE: f });
ok('a file whose rows don\'t match its own list is refused before anything runs', l.code === 1 && l.log.includes('isn\'t whole') && (await print('prodbad')) === badBefore);
f = await reseal((b) => b.replace(`${P1}\t${S1}\thome`, `${P1}\t${S2}\thome`), 'other-site.enc');
l = await run('scripts/site-rows-load.sh', { ...BAD, SITE_FILE: f });
ok('a file holding a row of another site: the dry run names it, gives no code, keeps nothing', l.code === 1 && l.log.includes('"public"."presence_pages" holds rows of another site: 1 rows') && !/The code for exactly these/.test(l.log) && (await print('prodbad')) === badBefore, l.log.slice(-500));
f = await reseal((b) => b.replaceAll('"public"."presence_tasks"', '"public"."presence_task"'), 'no-table.enc');
l = await run('scripts/site-rows-load.sh', { ...BAD, SITE_FILE: f });
ok('a table production doesn\'t have stops it, names the table, and keeps nothing', l.code === 1 && l.log.includes('Production has no table "public"."presence_task"') && (await print('prodbad')) === badBefore, l.log.slice(-400));

// ── 6. All or nothing ───────────────────────────────────────────────────────────────────
// Site one's own row and its customer record are gone from this production, so the restored
// site row would point at nothing: the dry run says so, and gives no code.
await sql('prodbad', `delete from public.presence_sites where id = '${S1}'; delete from public.clients where id = '${C1}'`);
const bad2 = await print('prodbad');
l = await run('scripts/site-rows-load.sh', { ...BAD, SITE_FILE });
ok('a row that would point at something production doesn\'t have: named, no code, nothing kept', l.code === 1
  && l.log.includes('"public"."presence_sites" would point at rows production doesn\'t have, in public.clients: 1 rows') && !/The code for exactly these/.test(l.log) && (await print('prodbad')) === bad2, l.log.slice(-500));
l = await run('scripts/site-rows-load.sh', { ...BAD, SITE_FILE, CODE: 'ABCD-1234' });
ok('…and the add refuses it too, though the other tables\' rows would have gone in: nothing is kept', l.code === 1 && l.log.includes('can\'t be added as it is') && (await print('prodbad')) === bad2, l.log.slice(-300));
// A value production no longer takes: a column made required since the copy, which the file lacks.
await script('prodbad', `set session_replication_role = replica; insert into public.clients values ('${C1}', 'back'); insert into public.presence_sites (id, client_id, name) values ('${S1}', '${C1}', 'back');
alter table public.presence_media add column must_have text not null default 'x'; alter table public.presence_media alter column must_have drop default;`);
const bad3 = await print('prodbad');
l = await run('scripts/site-rows-load.sh', { ...BAD, SITE_FILE });
ok('a table whose rows can\'t go in is named with its error code, and nothing of the others is kept', l.code === 1
  && l.log.includes('"public"."presence_media" could not be added (error code 23502): 2 rows') && (await print('prodbad')) === bad3, l.log.slice(-500));
l = await run('scripts/site-rows-load.sh', { ...BAD, SITE_FILE, CODE: 'ABCD-1234' });
ok('…the add refuses it, and the pages it could have added aren\'t kept either', l.code === 1 && (await print('prodbad')) === bad3
  && (await sql('prodbad', `select count(*) from public.presence_pages where id = '${P1}'`)) === '0');

await Deno.remove(dir, { recursive: true });
for (const db of ['copytime', 'drillref', 'prodref', 'prodbad']) await sql('postgres', `drop database if exists ${db}`);
const passed = results.filter((x) => x.p).length;
console.log(`\n════ ONE SITE'S ROWS (614), ON A SCRATCH DATABASE: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
