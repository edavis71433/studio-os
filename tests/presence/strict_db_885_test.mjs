// ── A stand-in database that refuses what the real one refuses (builder item 885) ──────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/strict_db_885_test.mjs
// Two faults hid on one night because the tests' stand-in took what the real database turns down: a
// project event of a kind its table's list never had, written and refused every time with nobody told,
// and an export filtered on a column its table doesn't have, so the file could never arrive. This holds
//   · the reader (schema_from_migrations.mjs): each list a column is held to, followed through the
//     migrations by the rule's own name, so the last one wins, on made-up SQL and on real tables;
//   · the stand-in (fake_pgrst.mjs): a value off the list, a column or a table that isn't there, rows that
//     don't match, each answered as PostgREST answers it, and said aloud, so a suite can't pass over one;
//     and a row comes back with the columns asked for, no more;
//   · the nightly strict run (strict_run.mjs), which holds a suite's own small stand-in to the same;
//   · what is still excused (strict_excused.json): the one value named at the end, and no others.
// The reader was held against a real Postgres when it was written (Dec 21 2026: every migration but the
// fenced three, run on PGlite): 193 tables, their primary keys, 2,517 columns and 198 lists, name by
// name, no difference. The made-up SQL below was put to it too.
import { allowedLists, listOf, readMigrations, schemaFromSql } from './schema_from_migrations.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (...sql) => schemaFromSql(sql.map((s, i) => [`000${i}_x.sql`, s]));
const lists = (r) => allowedLists(r.tables);
const is = (n, got, want) => ok(n, same(got, want), JSON.stringify(got));

// ── A rule that is a list, and one that isn't ──
is('in (…)', listOf(`kind in ('a', 'it''s', '')`), { column: 'kind', allowed: ['a', "it's", ''] });
is('= any (array[…]), as a dump writes it', listOf(`(("kind" = ANY (ARRAY['a'::"text", 'b'::character varying(20)])))`), { column: 'kind', allowed: ['a', 'b'] });
is('one value, a number, a yes', [`kind = 'only'`, 'size in (5, 7.5)', 'manual = true'].map((r) => listOf(r)?.allowed), [['only'], [5, 7.5], [true]]);
is('empty or on the list', listOf(`kind is null or kind in ('a')`), { column: 'kind', allowed: ['a'] });
is('no list in a length, a range, a pattern beside a list, another column’s test, a sum or a not', [`char_length(kind) <= 40`, 'size between 1 and 5', `kind in ('a') or kind ~ '^b'`, `kind in ('a') or other = 'b'`, `other is null or kind in ('a')`, `kind in ('a') and size > 1`, `coalesce(kind, 'a') in ('a')`, `kind not in ('a')`, 'email = lower(email)', 'first = last'].map(listOf), Array(10).fill(null));

// ── Followed through the migrations ──
const start = `create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'a;b' check (kind in ('a;b', 'c)--d', 'e''f')),   -- a comment with check (kind in ('no'))
  /* another; */ size int check (size in (1, 2)) , note text check (char_length(note) <= 9), "state" text,
  constraint jobs_state_ok check (("state" = any (array['on'::text, 'off'::text]))), check (size > 0 or note = 'x')
);`;
const made = read(start);
is('a list in create table, in the column’s own line and in a rule of its own, quotes and comments and all', lists(made), { 'jobs.kind': ['a;b', 'c)--d', "e'f"], 'jobs.size': [1, 2], 'jobs.state': ['on', 'off'] });
is('…the columns beside them as before', [made.tables.jobs.kind.notNull, made.tables.jobs.kind.hasDefault, made.tables.jobs.size.notNull, made.tables.jobs.note.hasDefault], [true, true, false, false]);
const keyOf = (r, t) => Object.keys(r.tables[t]).filter((c) => r.tables[t][c].key);
is('…the primary key, in a column’s own line, in a rule of its own, and made again', [keyOf(made, 'jobs'), keyOf(read('create table t (a int, b int, primary key (a, b));'), 't'), keyOf(read('create table t (a int primary key, b int);', 'alter table t drop constraint t_pkey; alter table t add constraint t_pkey primary key (b);'), 't')], [['id'], ['a', 'b'], ['b']]);
is('…each rule under the name Postgres gives it', Object.keys(made.rules.jobs), ['jobs_kind_check', 'jobs_size_check', 'jobs_note_check', 'jobs_state_ok', 'jobs_check']);
is('a list on add column, and none when the column is already there', lists(read(start, `alter table public.jobs add column if not exists via text not null default '' check (via in ('', 'web')), add column if not exists size int check (size in (9));`)), { ...lists(made), 'jobs.via': ['', 'web'] });
is('dropped and added again, the last one wins', lists(read(start, `alter table jobs drop constraint if exists jobs_kind_check; alter table jobs add constraint jobs_kind_check check (kind in ('a;b', 'new')) not valid;`, `alter table jobs drop constraint jobs_state_ok, add constraint jobs_state_ok check (state in ('on'));`)), { 'jobs.kind': ['a;b', 'new'], 'jobs.size': [1, 2], 'jobs.state': ['on'] });
is('dropped and not added again, the column takes anything', lists(read(start, 'alter table jobs drop constraint jobs_kind_check;'))['jobs.kind'], undefined);
is('two rules on one column: only what both allow', lists(read(start, `alter table jobs add check (kind in ('a;b', 'z'));`))['jobs.kind'], ['a;b']);
is('…and the second takes the next name', Object.keys(read(start, `alter table jobs add check (kind in ('z'));`).rules.jobs).includes('jobs_kind_check1'), true);
is('a list goes with its column when it is renamed, and goes when it is dropped', lists(read(start, 'alter table jobs rename column kind to sort; alter table jobs drop column size; alter table jobs rename to tasks;')), { 'tasks.sort': ['a;b', 'c)--d', "e'f"], 'tasks.state': ['on', 'off'] });
is('…and with its table', lists(read(start, 'drop table if exists public.jobs;')), {});
const long = `create table presence_very_long_table_name_for_a_booking_system (another_long_column_name text check (another_long_column_name in ('x')));`;
is('a name longer than 63 letters is cut as Postgres cuts it', Object.keys(read(long).rules.presence_very_long_table_name_for_a_booking_system), ['presence_very_long_table_name_fo_another_long_column_name_check']);
is('a function’s own words are not run', lists(read(start, `create function f() returns void language plpgsql as $$ begin alter table jobs drop constraint jobs_kind_check; end $$;`)), lists(made));

// ── The rules a do block works out as it runs, in the shapes the migrations use ──
const every = `do $$ declare c text; begin for c in select conname from pg_constraint where conrelid = 'public.jobs'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%' loop execute format('alter table public.jobs drop constraint %I', c); end loop; end $$;`;
is('every rule that says a word, dropped (as 0018, 0111 and 0223 do)', lists(read(start, `${every} alter table public.jobs add constraint jobs_kind_check check (kind in ('z'));`))['jobs.kind'], ['z']);
is('the one that says it, dropped by name and written again (0082, 0085, 0129)', lists(read(start, `do $$ declare c text; begin select conname into c from pg_constraint where conrelid = 'public.jobs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%KIND%'; if c is not null then execute 'alter table public.jobs drop constraint ' || quote_ident(c); end if; alter table public.jobs add constraint jobs_kind_check check (kind in ('y')); exception when others then null; end $$;`))['jobs.kind'], ['y']);
const guarded = `do $$ begin if not exists (select 1 from pg_constraint where conname = 'jobs_note_ok') then alter table public.jobs add constraint jobs_note_ok check (note in ('n')); end if; end $$;`;
is('one added only when it isn’t there (0073, 0287, 0382, 0383)', [lists(read(start, guarded))['jobs.note'], lists(read(start, guarded, guarded.replace("('n')", "('other')")))['jobs.note']], [['n'], ['n']]);
const rebuilt = (words) => `do $$ declare want text[] := array[${words}]; have text[]; begin
  select coalesce(array_agg(distinct m[1]), '{}') into have from pg_constraint c cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
   where c.conrelid = 'public.jobs'::regclass and c.conname = 'jobs_state_ok';
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.jobs drop constraint if exists jobs_state_ok;
  execute format('alter table public.jobs add constraint jobs_state_ok check (state in (%s))', (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k)); end $$;`;
is('a list rebuilt from what is there and what is wanted, twice over (0305, 0307, 0359, 0425, 0555)', lists(read(start, rebuilt(`'held'`), rebuilt(`'gone', 'on'`)))['jobs.state'], ['gone', 'held', 'off', 'on']);
is('…which loses a word with a capital or a number in it, as it would there', lists(read(start.replace("'on'::text", "'on2'::text, 'On'::text, 'on'::text"), rebuilt(`'held'`)))['jobs.state'], ['held', 'off', 'on']);
is('a do block that changes a rule in a way not known here says so', [read(start, every).unread.length, read(start, `do $$ begin execute 'alter table public.jobs drop constraint ' || (select max(conname) from pg_constraint); end $$;`).unread.length, read(start, `do $$ begin execute format('alter table %I add constraint x check (kind in (''q''))', 'jobs'); end $$;`).unread.length], [0, 1, 1]);

// ── The repository's own ──
const R = readMigrations(), L = lists(R);
ok('every do block that changes a table is one the reader knows', R.unread.length === 0, `teach doBlock in schema_from_migrations.mjs this shape, then add it above: ${R.unread.join(' | ')}`);
const notLists = Object.entries(R.rules).flatMap(([t, rs]) => Object.entries(rs).filter(([, r]) => !r.list && /\b(in|any) ?\(/i.test(r.rule.replace(/'[^']*'/g, '').replace(/position\([^)]*\)/gi, ''))).map(([n]) => `${t}: ${n}`));
is('every rule with a list in it is read as one, but the two that say more than a list', notLists, ['suppressed_emails: suppressed_emails_scope_ok', 'suppressed_emails: suppressed_emails_hard_is_all']);
ok('it finds the lists there are', Object.keys(L).length >= 195 && Object.values(L).every((v) => v.length > 0), `${Object.keys(L).length}`);
const has = (k, ...v) => ok(`${k} takes ${v.join(', ')}`, v.every((x) => L[k]?.includes(x)), JSON.stringify(L[k]));
has('presence_project_events.kind', 'project_created', 'client_reminded', 'client_upload', 'task_done', 'checklist_steps_added');   // 0075, then rebuilt by 0305 and 0307
has('presence_plan_notices.kind', 'capacity', 'care_month', 'upload_warning', 'domain_spend', 'update_held');                   // 0037, a dozen lists since, rebuilt by 0359, 0425, 0555 and 0705
has('presence_appointments.status', 'pending', 'no_show', 'held');                                                               // 0099, 0100, 0383
is('a site’s states, as 0018 widened them', L['presence_sites.status'], ['draft', 'provisioning', 'ready', 'live', 'paused', 'archived', 'deleting']);
is('a plan’s states, widened in a do block (0082)', L['presence_entitlements.status'], ['active', 'paused', 'lapsed', 'deleted']);
is('a website enquiry’s states, widened in two (0085, 0129)', L['presence_form_submissions.status'], ['new', 'read', 'replied', 'archived', 'not_a_fit', 'converted']);
is('a map scan’s sizes, as numbers', L['presence_rank_grid_scans.size'], [5, 7]);

is('a primary key made again (0331), and one that isn’t an id', [keyOf(R, 'suppressed_emails'), keyOf(R, 'stripe_webhook_events')], [['email', 'scope'], ['event_id']]);
const shared = Deno.env.get('FAKE_PGRST_SCHEMA');
if (shared) is('what the sweep read once for all its suites is what the migrations say', JSON.parse(Deno.readTextFileSync(shared)), JSON.parse(JSON.stringify({ tables: R.tables, views: [...R.views] })));

// ── The stand-in ──
// What it says aloud is caught here; then the console is muted, as a suite may mute it while the app runs.
const said = [], err = console.error; console.error = (...a) => said.push(a.join(' '));
const { installFakePostgrest, EXCUSED } = await import('./fake_pgrst.mjs');
const { holdEveryStandIn } = await import('./strict_run.mjs');
console.error = () => {};
const SITE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', EVENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ask = async (path, method = 'GET', body, prefer = 'return=representation') => { const r = await fetch(`https://db.test/rest/v1/${path}`, { method, headers: { Authorization: 'Bearer svc-key', Prefer: prefer }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const SWITCHES = ['FAKE_PGRST_CHECKS', 'FAKE_PGRST_NOT_NULL'], before = SWITCHES.map((k) => Deno.env.get(k));
const env = (v) => { for (const k of SWITCHES) { if (v) Deno.env.set(k, v); else Deno.env.delete(k); } };
env('');   // the sweep this runs in may have them on

let db = installFakePostgrest();
let r = await ask('presence_project_events', 'POST', { site_id: SITE, kind: 'made_up_kind' });
is('a kind the list never had is refused, as PostgREST says it, in a suite that asked for nothing', [r.status, r.body?.code, r.body?.message], [400, '23514', 'new row for relation "presence_project_events" violates check constraint "presence_project_events_kind_check"']);
is('…and nothing is written', db.tables.presence_project_events, []);
ok('…and it is said aloud, muted or not, as a failure, with the rule and the line that sent it', said.length === 1 && /^FAIL  the real database refuses this: .*presence_project_events_kind_check.* \(POST presence_project_events\) from .*strict_db_885_test\.mjs:\d+/.test(said[0]), said.join(' | '));
r = await ask('presence_project_events', 'POST', [{ site_id: SITE, kind: 'note' }, { site_id: SITE, kind: 'made_up_kind' }]);
is('one row off the list refuses them all', [r.status, db.tables.presence_project_events.length], [400, 0]);
r = await ask('presence_project_events', 'POST', { site_id: SITE, kind: 'note' });
is('a kind on the list goes in', [r.status, db.tables.presence_project_events.length], [201, 1]);
r = await ask(`presence_project_events?site_id=eq.${SITE}`, 'PATCH', { kind: 'made_up_kind' });
is('a change to one off the list is refused, and the row stays as it was', [r.status, r.body?.code, db.tables.presence_project_events[0].kind], [400, '23514', 'note']);
r = await ask('presence_invoices', 'POST', { site_id: SITE, dispute_status: null });
is('a null passes a list, as it does there', r.status, 201);
r = await ask('presence_rank_grid_scans', 'POST', { site_id: SITE, size: '7', spacing_mi: 0.5 });
is('a number passes as a number or as its words', [r.status, (await ask('presence_rank_grid_scans', 'POST', { site_id: SITE, size: 6 })).body?.code], [201, '23514']);
r = await ask('presence_invoices', 'POST', { site_id: SITE, purpose: 'gift', status: 'open', dispute_status: 'maybe' });
ok('two off their lists: the rule first by name answers', /"presence_invoices_dispute_status_check"/.test(r.body?.message || ''), JSON.stringify(r.body));
is('each refusal is kept, with what sent it', [db.refused.length, db.refused[0].method, db.refused[0].table, db.refused[0].code, /strict_db_885_test\.mjs:\d+/.test(db.refused[0].from)], [5, 'POST', 'presence_project_events', '23514', true]);

said.length = 0; db = installFakePostgrest(); db.refusedOnPurpose = true;
r = await ask('presence_sites?or=(status.eq.live,and(status.eq.draft,made_up.eq.1))');
is('a made-up column inside or=(…) is refused as one in a filter is', [r.status, r.body?.code, r.body?.message], [400, '42703', 'column presence_sites.made_up does not exist']);
r = await ask('presence_made_up?select=id');
is('a table there isn’t is refused', [r.status, r.body?.code], [404, 'PGRST205']);
is('…a view and a database function are not', [(await ask('v_partnership_overview?select=*')).status, (await ask('rpc/presence_made_up', 'POST', {})).status], [200, 201]);
const uneven = [{ site_id: SITE, kind: 'note' }, { site_id: SITE, kind: 'note', actor: 'Ana' }];
r = await ask('presence_project_events', 'POST', uneven);
is('rows that don’t all have the same keys are refused, unless the request names its columns', [r.status, r.body?.code, (await ask('presence_project_events?columns=site_id,kind,actor', 'POST', uneven)).status], [400, 'PGRST102', 201]);
is('a part that means to be refused says nothing aloud, and each is kept', [said.length, db.refused.map((x) => x.code)], [0, ['42703', 'PGRST205', 'PGRST102']]);

// A row comes back with the columns asked for. An update set for later never went out, from Jul 13 to Dec 2026: the job read
// the waiting ones without the time they were set for, then passed over each for having none. Here every row came back whole.
db = installFakePostgrest({ ownSite: { ana: SITE } });
db.tables.presence_broadcasts = [{ id: EVENT, site_id: SITE, subject: 'Hello', status: 'scheduled', scheduled_at: '2026-12-21T17:00:00Z' }];
db.tables.presence_sites = [{ id: SITE, client_id: 'cafe', status: 'live' }];
const mail = `presence_broadcasts?id=eq.${EVENT}`, back = async (...a) => Object.keys((await ask(...a)).body[0] || {});
is('a read gives back the columns it names, and no others', await back(`${mail}&select=id,status`), ['id', 'status']);
is('…and so does a write that asks for its rows back: a new row, a change, a delete', [await back('presence_broadcasts?select=status', 'POST', { site_id: SITE, status: 'draft' }), await back(`${mail}&select=id`, 'PATCH', { status: 'sending' }), await back(`${mail}&select=id,subject`, 'DELETE')], [['status'], ['id'], ['id', 'subject']]);
is('…and a person’s read of their own site', Object.keys((await (await fetch(`https://db.test/rest/v1/presence_sites?id=eq.${SITE}&select=status`, { headers: { Authorization: 'Bearer ana' } })).json())[0]), ['status']);
is('the whole row comes when all of it is asked for, or more than plain columns', [await back('presence_sites?select=*'), await back('presence_sites'), await back('presence_sites?select=id,emails:presence_broadcasts(id)')], Array(3).fill(['id', 'client_id', 'status']));

// Two rows of one update for one address: its rule is on lower(email), which on_conflict can't name (0098).
db = installFakePostgrest({ unique: { presence_broadcast_sends: [{ cols: ['broadcast_id', 'email'], name: 'presence_broadcast_sends_uq', key: (x) => `${x.broadcast_id}|${String(x.email).toLowerCase()}` }] } });
const sent = { broadcast_id: EVENT, site_id: SITE, email: 'ana@example.com' }, QUIET = 'resolution=ignore-duplicates,return=representation';
await ask('presence_broadcast_sends', 'POST', { id: SITE, ...sent });
is('“ignore duplicates” with no on_conflict covers the primary key alone: any other rule answers 409', [(await ask('presence_broadcast_sends', 'POST', { id: SITE, ...sent }, QUIET)).status, (await ask('presence_broadcast_sends', 'POST', sent, QUIET)).status, (await ask('presence_broadcast_sends?on_conflict=broadcast_id,email', 'POST', sent, QUIET)).status, db.tables.presence_broadcast_sends.length], [201, 409, 201, 1]);

const noSite = { site_id: null, project_id: SITE, kind: 'note' };
installFakePostgrest(); r = await ask('presence_project_events', 'POST', noSite);
installFakePostgrest({ notNull: true }); const held = await ask('presence_project_events', 'POST', noSite);
env('all'); installFakePostgrest(); const all = await ask('presence_project_events', 'POST', noSite); env('');
is('a NOT NULL column left empty is refused when the suite asks, or FAKE_PGRST_NOT_NULL=all does', [r.status, held.body?.code, all.body?.code], [201, '23502', '23502']);

// ── A suite with a stand-in of its own, in the nightly strict run ──
{
  const real = globalThis.fetch, asked = []; said.length = 0;
  Deno.env.set('SERVICE_ROLE_KEY', 'its-own'); Deno.env.delete('SUPABASE_ANON_KEY');
  await holdEveryStandIn();
  const own = async (url) => { asked.push(String(url)); return new Response('[{"id":"own"}]', { status: 200 }); };
  globalThis.fetch = own;
  const mine = { site_id: SITE, project_id: SITE }, person = { Authorization: 'Bearer a-person' };
  const post = async (body, headers = person) => (await fetch('https://other.test/rest/v1/presence_project_events', { method: 'POST', headers, body: JSON.stringify(body) })).status;
  is('one that takes anything isn’t asked what the real database would refuse, whoever is signed in', [await post({ ...mine, kind: 'made_up_kind' }), (await fetch('https://other.test/rest/v1/presence_sites?made_up=eq.1')).status, asked.length, said.length], [400, 400, 0, 2]);
  is('…and is asked the rest, as it was sent', [await post({ ...mine, kind: 'note' }), (await fetch('https://elsewhere.test/v1/messages?made_up=1')).status, asked], [200, 200, ['https://other.test/rest/v1/presence_project_events', 'https://elsewhere.test/v1/messages?made_up=1']]);
  is('…with the settings it had', [Deno.env.get('SERVICE_ROLE_KEY'), Deno.env.has('SUPABASE_ANON_KEY')], ['its-own', false]);
  const rows = [{ id: 'own', status: 'live' }], given = async (answer, path) => { globalThis.fetch = answer; const x = await fetch(`https://other.test/${path}`), y = await fetch(`https://other.test/${path}`); return [x.status, await x.json(), JSON.parse(await y.text())]; };
  const real1 = async () => new Response(JSON.stringify(rows), { status: 200 }), plain = () => ({ ok: true, status: 200, json: async () => rows, text: async () => JSON.stringify(rows) });
  is('…and its rows come back with the columns asked for, a real answer or a made-up one', [await given(real1, 'rest/v1/presence_sites?select=id'), await given(plain, 'rest/v1/presence_sites?select=id')], Array(2).fill([200, [{ id: 'own' }], [{ id: 'own' }]]));
  globalThis.fetch = real1; const bare = async (path) => { try { const x = await fetch(path); return [x.status, await x.json()]; } catch (e) { return String(e); } };
  is('…and the same in a suite that gives its database no address', [await bare('/rest/v1/presence_sites?select=id'), (await bare('/rest/v1/presence_sites?select=made_up'))[0]], [[200, [{ id: 'own' }]], 400]);
  is('…whole when all of it is asked for, and what isn’t rows is left alone', [(await given(real1, 'rest/v1/presence_sites?select=*'))[1], (await given(real1, 'v1/messages?select=id'))[1], (await given(async () => new Response('{"message":"boom"}', { status: 500 }), 'rest/v1/presence_sites?select=id'))], [rows, rows, [500, { message: 'boom' }, { message: 'boom' }]]);
  said.length = 0; db = installFakePostgrest(); await ask('presence_project_events', 'POST', { ...mine, kind: 'made_up_kind' });
  is('one that uses fake_pgrst.mjs is not held twice', [db.refused.length, said.length], [1, 1]);
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: real });
}

// ── What is still excused ──
const codes = async (opts) => { installFakePostgrest(opts); const out = []; for (const kind of ['made_up_kind', 'another']) out.push((await ask('presence_project_events', 'POST', { site_id: SITE, kind })).status); return out; };
EXCUSED['strict_db_885_test.mjs'] = { takes: 'presence_project_events.kind = made_up_kind' };
const excused = [await codes(), await codes({ checks: true })]; env('all'); excused.push(await codes()); env('');
delete EXCUSED['strict_db_885_test.mjs'];
is('an excused suite may write its one value and no other, and not with checks: true or FAKE_PGRST_CHECKS=all', excused, [[201, 400], [400, 400], [400, 400]]);
console.error = err; SWITCHES.forEach((k, i) => { if (before[i] !== undefined) Deno.env.set(k, before[i]); });

const MAY = ['projects_b810_test.mjs'];   // Dec 21 2026: a name goes when its line does, and none is added (0705 let two go)
const { about: _, ...left } = EXCUSED, wrong = [];
for (const [name, { takes, why }] of Object.entries(left)) {
  const [, column, value] = /^(\w+\.\w+) = (\S+)$/.exec(takes) || [];
  if (!MAY.includes(name)) wrong.push(`${name} isn't one that may be excused (${MAY.join(', ')}): fix the app, the database's list or the suite's row instead`);
  else if (!L[column] || !String(why || '').trim()) wrong.push(`${name} has to say the column and value it takes, and why`);
  else if (L[column].includes(value)) console.log(`NOTE  ${column} takes ${value} now: ${name}'s line in strict_excused.json does nothing and can go`);
}
ok(`suites that still write one value the real database refuses: ${Object.keys(left).length}, and only fewer from here`, wrong.length === 0, wrong.join(' | '));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
