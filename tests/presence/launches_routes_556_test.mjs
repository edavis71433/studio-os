// ── Builder item 556: Launches reads and writes only the columns its tables have ──
//   deno run --allow-read --allow-env --allow-net tests/presence/launches_routes_556_test.mjs
// presence_launches (migration 0070) keeps no time of its own: a scheduled launch points at
// its presence_scheduled_publishes row, which holds scheduled_for. The list asked
// presence_launches for scheduled_for, so the database refused the whole read and Launches
// always looked empty (seen in production's log on Nov 29); scheduling wrote the same column,
// so a launch never showed as scheduled. Here the two tables answer with their real shape,
// built from the migrations, and refuse any other column the way PostgREST does; the real
// routes run against them.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest();
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// ═══ the real shape: each table's create in the migrations, then every later add or drop ═══
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url);
const files = [...Deno.readDirSync(MIGRATIONS)].map((e) => e.name).filter((f) => /^\d{4}_.+\.sql$/.test(f) && !/^000[345]_/.test(f)).sort();
function columnsOf(table) {
  const cols = new Set();
  for (const f of files) {
    const sql = Deno.readTextFileSync(new URL(f, MIGRATIONS)).replace(/--[^\n]*/g, '');
    const made = sql.match(new RegExp(`create table if not exists (?:public\\.)?"?${table}"?\\s*\\(([\\s\\S]*?)\\n\\);`, 'i'));
    if (made) for (const line of made[1].split('\n')) { const m = line.trim().match(/^"?([a-z_][a-z0-9_]*)"?\s+[a-z]/i); if (m && !/^(constraint|primary|unique|check|foreign)$/i.test(m[1])) cols.add(m[1]); }
    for (const m of sql.matchAll(new RegExp(`alter table (?:public\\.)?"?${table}"?([^;]*);`, 'gi'))) {
      for (const a of m[1].matchAll(/add column (?:if not exists )?"?([a-z_][a-z0-9_]*)"?/gi)) cols.add(a[1]);
      for (const d of m[1].matchAll(/drop column (?:if exists )?"?([a-z_][a-z0-9_]*)"?/gi)) cols.delete(d[1]);
    }
  }
  return cols;
}
const SHAPE = { presence_launches: columnsOf('presence_launches'), presence_scheduled_publishes: columnsOf('presence_scheduled_publishes') };
ok('the shapes come from the migrations: a launch points at its scheduled publish, which holds the time',
  SHAPE.presence_launches.has('scheduled_publish_id') && !SHAPE.presence_launches.has('scheduled_for') && SHAPE.presence_scheduled_publishes.has('scheduled_for') && SHAPE.presence_launches.size === 13,
  JSON.stringify([...SHAPE.presence_launches]));

// PostgREST's answers when a request names a column the table doesn't have
const refused = [];
const META = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'or', 'and']);
const named = (u, body) => {
  const cols = [];
  for (const [k, v] of u.searchParams.entries()) {
    if (k === 'select') cols.push(...v.split(',').map((c) => c.trim()).filter((c) => c && c !== '*'));
    else if (k === 'order') cols.push(...v.split(',').map((c) => c.split('.')[0]));
    else if (!META.has(k)) cols.push(k);
  }
  return { query: cols, body: body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : [] };
};
let failLaunchPatch = false, failLaunchRead = false;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const table = u.pathname.replace('/rest/v1/', '');
  const method = (init.method || 'GET').toUpperCase();
  const shape = SHAPE[table];
  if (shape) {
    let body = null; try { body = init.body ? JSON.parse(String(init.body)) : null; } catch { body = null; }
    const n = named(u, body);
    const badQ = n.query.find((c) => !shape.has(c)), badB = n.body.find((c) => !shape.has(c));
    if (badQ) { refused.push(`${method} ${table}.${badQ}`); return new Response(JSON.stringify({ code: '42703', message: `column ${table}.${badQ} does not exist` }), { status: 400 }); }
    if (badB) { refused.push(`${method} ${table}.${badB}`); return new Response(JSON.stringify({ code: 'PGRST204', message: `Could not find the '${badB}' column of '${table}' in the schema cache` }), { status: 400 }); }
    if (table === 'presence_launches' && method === 'PATCH' && failLaunchPatch) return new Response(JSON.stringify({ message: 'boom' }), { status: 500 });
    if (table === 'presence_launches' && method === 'GET' && failLaunchRead) return new Response(JSON.stringify({ message: 'boom' }), { status: 503 });
  }
  return pg(url, init);
};

const L = await import('../../supabase/functions/presence/routes/launches.ts');
const SITE = 'a5560000-0000-4000-8000-000000000556';
const site = { id: SITE, client_id: 'c5560000-0000-4000-8000-000000000556', status: 'live', edition: 'presence' };
const principal = { kind: 'client', userId: 'b5560000-0000-4000-8000-000000000556', email: 'owner@example.com' };
const id = (n) => `1556000${n}-0000-4000-8000-000000000556`, sp = (n) => `2556000${n}-0000-4000-8000-000000000556`, snap = 'f5560000-0000-4000-8000-000000000556';
const WHEN = '2026-12-05T17:00:00.000Z';
const seed = () => {
  db.tables.presence_launches = [
    { id: id(1), site_id: SITE, name: 'Holiday menu', status: 'draft', snapshot_id: snap, created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z' },
    { id: id(2), site_id: SITE, name: 'New prices', status: 'approved', snapshot_id: snap, approved_at: '2026-11-21T10:00:00Z', created_at: '2026-11-21T10:00:00Z', updated_at: '2026-11-21T10:00:00Z' },
    { id: id(3), site_id: SITE, name: 'Winter hours', status: 'scheduled', snapshot_id: snap, scheduled_publish_id: sp(3), created_at: '2026-11-22T10:00:00Z', updated_at: '2026-11-22T10:00:00Z' },
    { id: id(4), site_id: SITE, name: 'Gift cards', status: 'scheduled', snapshot_id: snap, scheduled_publish_id: sp(4), created_at: '2026-11-23T10:00:00Z', updated_at: '2026-11-23T10:00:00Z' },
  ];
  db.tables.presence_scheduled_publishes = [
    { id: sp(3), site_id: SITE, snapshot_id: snap, kind: 'publish', scheduled_for: '2026-12-01T09:00:00.000Z', status: 'pending', summary: 'Launched “Winter hours”' },
    { id: sp(4), site_id: SITE, snapshot_id: snap, kind: 'publish', scheduled_for: '2026-11-28T09:00:00.000Z', status: 'done', summary: 'Launched “Gift cards”' },
  ];
  db.tables.presence_change_events = [];
  refused.length = 0;
};
const run = async (p) => { const res = await p; return { status: res.status, body: await res.json() }; };
const req = (body) => new Request('https://fn.example/functions/v1/presence/launches/x', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const restore = pinClock('2026-11-29T23:30:00Z');

// ═══ 1. the list ═══
{
  seed();
  const r = await run(L.handleLaunchList(site, {}));
  const by = Object.fromEntries((r.body.data || []).map((l) => [l.name, l]));
  ok('1a: the list answers with every launch (it was always empty)', r.status === 200 && r.body.data?.length === 4, JSON.stringify(r.body).slice(0, 200));
  ok('1b: a scheduled launch shows the time its scheduled publish holds', by['Winter hours']?.status === 'scheduled' && by['Winter hours']?.scheduled_for === '2026-12-01T09:00:00.000Z');
  ok('1c: a scheduled launch whose publish went out reads as published, and keeps its time', by['Gift cards']?.status === 'published' && by['Gift cards']?.scheduled_for === '2026-11-28T09:00:00.000Z' && db.tables.presence_launches.find((l) => l.id === id(4)).status === 'published');
  ok('1d: launches never scheduled have no time', by['Holiday menu']?.scheduled_for === null && by['New prices']?.scheduled_for === null);
  ok('1e: no request named a column the tables don\'t have', refused.length === 0, refused.join(', '));
  failLaunchRead = true;
  const broken = await run(L.handleLaunchList(site, {}));
  failLaunchRead = false;
  ok('1f: a read the database refuses says so, instead of showing no launches', broken.status === 502 && broken.body.error === 'read_failed' && /couldn’t load your launches/.test(broken.body.message));
}

// ═══ 2. scheduling, reading one, cancelling ═══
{
  seed();
  const r = await run(L.handleLaunchSchedule(req({ scheduled_for: WHEN }), site, principal, id(2), {}));
  const row = db.tables.presence_launches.find((l) => l.id === id(2));
  const pub = db.tables.presence_scheduled_publishes.find((s) => s.id === row.scheduled_publish_id);
  ok('2a: scheduling answers scheduled, with its time', r.status === 200 && r.body.data?.status === 'scheduled' && r.body.data?.scheduled_for === WHEN, JSON.stringify(r.body).slice(0, 200));
  ok('2b: the launch points at a pending publish that holds the time', row.status === 'scheduled' && !!pub && pub.status === 'pending' && pub.scheduled_for === WHEN && pub.snapshot_id === snap);
  const g = await run(L.handleLaunchGet(site, id(2), {}));
  ok('2c: reading the launch again shows the same time', g.status === 200 && g.body.data?.scheduled_for === WHEN && g.body.data?.status === 'scheduled');
  const c = await run(L.handleLaunchCancel(site, principal, id(2), {}));
  ok('2d: cancelling it cancels its publish too', c.status === 200 && c.body.data?.status === 'canceled' && pub.status === 'canceled');
  ok('2e: none of it named a column the tables don\'t have', refused.length === 0, refused.join(', '));

  seed();
  failLaunchPatch = true;
  const f = await run(L.handleLaunchSchedule(req({ scheduled_for: WHEN }), site, principal, id(2), {}));
  failLaunchPatch = false;
  const orphan = db.tables.presence_scheduled_publishes.find((s) => s.scheduled_for === WHEN);
  ok('2f: if the launch can\'t be marked, scheduling says so and takes its publish back', f.status === 502 && f.body.error === 'schedule_failed' && orphan?.status === 'canceled' && db.tables.presence_launches.find((l) => l.id === id(2)).status === 'approved');
}

restore();
globalThis.fetch = pg;
const failed = results.filter((x) => !x).length;
console.log(`\n════ LAUNCHES ROUTES (item 556): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
