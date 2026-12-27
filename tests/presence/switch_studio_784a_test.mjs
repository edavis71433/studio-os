// ── Builder 784a: one studio per request, chosen and checked on the server (Dec 19 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/switch_studio_784a_test.mjs
// One sign-in can work in several studios: their own, and teams they joined. Each tab sends the studio it
// works in (x-dds-studio); the server checks it against the person's active memberships once per request
// and refuses anything else, never falling back to another studio. With nothing sent, the default is their
// own studio, then the one they used last, then the oldest. The client portal sends 'none'.
// Drives the real index.ts (std serve with a fake listener) on the in-memory PostgREST.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-19T18:00:00Z');
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const AG_A = 'a7a7a7a7-0000-4000-8000-000000000001', AG_B = 'a7a7a7a7-0000-4000-8000-000000000002', AG_C = 'a7a7a7a7-0000-4000-8000-000000000003';
const HOME_A = '5a5a5a5a-0000-4000-8000-000000000001', HOME_B = '5b5b5b5b-0000-4000-8000-000000000002', C_A = 'c1c1c1c1-0000-4000-8000-00000000000a', C_B = 'c1c1c1c1-0000-4000-8000-00000000000b';
const CL = { a: 'cc000000-0000-4000-8000-00000000000a', b: 'cc000000-0000-4000-8000-00000000000b', ca: 'cc000000-0000-4000-8000-00000000000c', cb: 'cc000000-0000-4000-8000-00000000000d' };
const uid = (n) => `0e000000-0000-4000-8000-00000000000${n}`;
const USERS = {
  'jwt-pine': { id: uid(1), email: 'owner@pine.example' },   // runs Pine (A)
  'jwt-sam': { id: uid(2), email: 'sam@oak.example' },       // runs Oak (B), and is Pine's Account manager
  'jwt-lee': { id: uid(3), email: 'lee@freelance.example' }, // no studio of their own: Pine's Admin, Oak's Designer
  'jwt-shop': { id: uid(4), email: 'shop@corner.example' },  // a customer, on nobody's team
};
const pg = installFakePostgrest({ users: USERS, ownSite: { 'jwt-pine': HOME_A, 'jwt-sam': HOME_B } });
const db = pg;
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => { const u = new URL(String(url)); if (u.hostname === 'api.resend.com') return new Response(JSON.stringify({ id: 'm' }), { status: 200 }); return inner(url, init); };
// the real index.ts, with std's serve() handed a fake listener: no socket opens
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((res) => { if (queue.length) res(queue.shift()); else wake = res; }), close() {} });
await import('../../supabase/functions/presence/index.ts');
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
const call = async (jwt, route, { studio, scope, method = 'GET', body } = {}) => {
  const headers = { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt };
  if (studio !== undefined) headers['x-dds-studio'] = studio;
  if (scope) headers['x-dds-scope-site'] = scope;
  const res = await send(new Request(`https://db.test/functions/v1/presence${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body: j };
};
const A = await import('../../supabase/functions/presence/agency/auth.ts');
const { forgetWhoAsks, authEpoch } = await import('../../supabase/functions/_shared/auth.ts');
const { forgetSeats } = await import('../../supabase/functions/presence/lib/who_asks.ts');

const site = (id, cid) => ({ id, client_id: cid, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, last_published_at: '2026-12-01T00:00:00Z' });
const mem = (n, agency, email, role, user, created, extra = {}) => ({ id: `1d000000-0000-4000-8000-00000000000${n}`, agency_id: agency, email, role, status: 'active', user_id: user, created_at: created, last_seen_at: null, ...extra });
const world = () => ({
  memberships: [], tenants: [],
  presence_agencies: [
    { id: AG_A, name: 'Pine Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: HOME_A },
    { id: AG_B, name: 'Oak Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: HOME_B },
    { id: AG_C, name: 'Elm Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: null },
  ],
  presence_agency_members: [
    mem(1, AG_A, 'owner@pine.example', 'owner', uid(1), '2026-01-01T00:00:00Z'),
    mem(2, AG_A, 'sam@oak.example', 'account_manager', uid(2), '2026-02-01T00:00:00Z'),
    mem(3, AG_B, 'sam@oak.example', 'owner', uid(2), '2026-06-01T00:00:00Z'),
    mem(4, AG_A, 'lee@freelance.example', 'admin', uid(3), '2026-03-01T00:00:00Z'),
    mem(5, AG_B, 'lee@freelance.example', 'designer', uid(3), '2026-07-01T00:00:00Z'),
  ],
  presence_agency_clients: [{ site_id: C_A, agency_id: AG_A, status: 'active' }, { site_id: C_B, agency_id: AG_B, status: 'active' }],
  presence_site_members: [],
  clients: [{ id: CL.a, name: 'Pine Studio', email: 'owner@pine.example', contact_id: null }, { id: CL.b, name: 'Oak Studio', email: 'sam@oak.example', contact_id: null },
    { id: CL.ca, name: 'Harbor Dental', email: 'dana@harbor.example', contact_id: null }, { id: CL.cb, name: 'Corner Shop', email: 'shop@corner.example', contact_id: null }],
  contacts: [], presence_entitlements: Object.values(CL).map((c) => ({ client_id: c, product: 'presence', status: 'active', plan: 'studio_os' })), presence_sites: [site(HOME_A, CL.a), site(HOME_B, CL.b), site(C_A, CL.ca), site(C_B, CL.cb)],
  presence_identity: [{ site_id: C_A, business_name: 'Harbor Dental' }, { site_id: C_B, business_name: 'Corner Shop' }],
  presence_scoped_access_events: [], presence_service_links: [], presence_reserved: [],
});
const reset = () => { db.reset(world()); A.forgetAgencyMembers(); forgetWhoAsks(); forgetSeats(); };
const studioOf = (r) => r.body?.data?.agency;

// ═══ the header is read once and checked ═══
{
  ok('1: the header reads as the default, no studio, a studio, or bad', typeof A.studioWant === 'function' && A.studioWant(null) === '' && A.studioWant('') === '' && A.studioWant('none') === 'none' && A.studioWant(AG_A.toUpperCase()) === AG_A && A.studioWant('drop table') === 'bad' && A.studioWant(AG_A + ',' + AG_B) === 'bad');
  reset();
  const def = await call('jwt-sam', '/agency/me');
  const a = await call('jwt-sam', '/agency/me', { studio: AG_A });
  const b = await call('jwt-sam', '/agency/me', { studio: AG_B });
  ok('2: with nothing chosen, a sign-in opens its own studio', def.status === 200 && studioOf(def) === 'Oak Studio', JSON.stringify(def));
  ok('3: a tab that chose a studio they work in works in that one, with their role there', a.status === 200 && studioOf(a) === 'Pine Studio' && a.body.data.role === 'account_manager' && b.status === 200 && studioOf(b) === 'Oak Studio' && b.body.data.role === 'owner', JSON.stringify([a, b]));
  const c = await call('jwt-sam', '/agency/me', { studio: AG_C });
  const junk = await call('jwt-sam', '/agency/me', { studio: 'not-a-studio' });
  ok('4: a studio they aren’t on, or a header that isn’t a studio, is refused, never another studio', c.status === 403 && c.body?.error === 'studio_denied' && junk.status === 403 && junk.body?.error === 'studio_denied', JSON.stringify([c, junk]));
  const none = await call('jwt-sam', '/agency/me', { studio: 'none' });
  ok('5: the client portal’s “none” works in no studio', none.status === 403 && none.body?.error === 'forbidden', JSON.stringify(none));
}

// ═══ the default: their own, then the last used, then the oldest ═══
{
  reset();
  const first = await call('jwt-lee', '/agency/me');
  reset();
  db.tables.presence_agency_members.find((m) => m.id.endsWith('4')).last_seen_at = '2026-12-18T10:00:00Z';   // Pine, yesterday
  db.tables.presence_agency_members.find((m) => m.id.endsWith('5')).last_seen_at = '2026-12-19T10:00:00Z';   // Oak, this morning
  const later = await call('jwt-lee', '/agency/me');
  ok('6: someone with no studio of their own opens the oldest when none was used yet, else the one they used last', studioOf(first) === 'Pine Studio' && studioOf(later) === 'Oak Studio', JSON.stringify([studioOf(first), studioOf(later)]));
  reset();
  db.tables.presence_agency_members.find((m) => m.id.endsWith('2')).last_seen_at = '2026-12-19T11:00:00Z';   // Sam worked in Pine last
  const own = await call('jwt-sam', '/agency/me');
  ok('7: …but their own studio still comes first for someone who runs one', studioOf(own) === 'Oak Studio', studioOf(own));
}
{
  reset();
  const before = authEpoch();
  db.log.length = 0;
  await call('jwt-lee', '/agency/me', { studio: AG_B });
  await new Promise((r) => setTimeout(r, 20));
  const stamps = db.writes('presence_agency_members').filter((w) => w.method === 'PATCH');
  const row = db.tables.presence_agency_members.find((m) => m.id.endsWith('5'));
  ok('8: the membership used is stamped, and the stamp forgets no remembered sign-in', stamps.length === 1 && !!row.last_seen_at && authEpoch() === before, JSON.stringify([stamps.length, row.last_seen_at, before, authEpoch()]));
  db.log.length = 0;
  A.forgetAgencyMembers();
  await call('jwt-lee', '/agency/me', { studio: AG_B });
  await new Promise((r) => setTimeout(r, 20));
  ok('9: …at most once an hour', db.writes('presence_agency_members').filter((w) => w.method === 'PATCH').length === 0);
}

// ═══ inside a client, the chosen studio decides ═══
{
  reset();
  const inA = await call('jwt-sam', '/portal/context', { studio: AG_A, scope: C_A });
  const fromB = await call('jwt-sam', '/portal/context', { studio: AG_B, scope: C_A });
  const def = await call('jwt-sam', '/portal/context', { scope: C_A });
  ok('10: a tab in Pine opens Pine’s client', inA.status === 200 && inA.body?.data?.scope?.site_id === C_A, JSON.stringify(inA).slice(0, 300));
  ok('11: …the same sign-in in a tab working in Oak can’t, and nor can its default (their own, Oak)', fromB.status === 403 && def.status === 403, JSON.stringify([fromB.status, def.status]));
  const again = await call('jwt-sam', '/portal/context', { studio: AG_A, scope: C_A });
  ok('12: the kept seat is per studio: Oak’s refusal never answers for the Pine tab, nor the other way', again.status === 200, String(again.status));
}

// ═══ every caller asks for the studio of this request ═══
{
  reset();
  const sm = typeof A.studioMember === 'function' ? A.studioMember : async () => undefined;
  const pa = await sm({ jwt: 'jwt-lee', studioWant: AG_A });
  const pb = await sm({ jwt: 'jwt-lee', studioWant: AG_B });
  const pn = await sm({ jwt: 'jwt-lee', studioWant: 'none' });
  ok('13: the one helper answers per studio asked for, within the same minute, and none for “none”', pa?.agency_id === AG_A && pa.role === 'admin' && pb?.agency_id === AG_B && pb.role === 'designer' && pn === null, JSON.stringify([pa?.agency_id, pb?.agency_id, pn]));
  const root = 'supabase/functions/presence';
  const direct = [];
  const walk = async (dir) => { for await (const e of Deno.readDir(dir)) { const p = `${dir}/${e.name}`; if (e.isDirectory) await walk(p); else if (p.endsWith('.ts')) { const t = await Deno.readTextFile(p); t.split('\n').forEach((l, i) => { if (/\bresolveAgencyMember\(/.test(l.replace(/\/\/.*$/, '')) && !/export async function resolveAgencyMember/.test(l)) direct.push(`${p}:${i + 1}`); }); } } };
  await walk(root);
  ok('14: nothing asks for a studio by the token alone, but index.ts’s one check and the helper itself (the ratchet)', direct.length === 2 && direct.every((d) => /presence\/index\.ts:|presence\/agency\/auth\.ts:/.test(d)), JSON.stringify(direct));
}

// ═══ Switch studio's list, and leaving a team ═══
{
  reset();
  const ctx = await call('jwt-sam', '/portal/context', { studio: AG_A });
  const list = ctx.body?.data?.studios || [];
  ok('15: the context lists both studios, their own first, with the role in words and which is in hand', ctx.status === 200 && list.length === 2 && list[0].name === 'Oak Studio' && list[0].role_words === 'You own it' && list[0].current === false && list[1].name === 'Pine Studio' && list[1].role_words === 'You’re Account manager' && list[1].current === true && ctx.body.data.studio_id === AG_A, JSON.stringify(list));
  const one = await call('jwt-pine', '/portal/context');
  ok('16: someone in one studio gets no list', one.status === 200 && Array.isArray(one.body?.data?.studios) && one.body.data.studios.length === 0, JSON.stringify(one.body?.data?.studios));
  // Pine's owner removes Sam from the team: Sam's Pine tab is refused, and Oak stays
  const rm = await call('jwt-pine', '/agency/members/1d000000-0000-4000-8000-000000000002', { method: 'PATCH', body: { status: 'revoked' } });
  const pineTab = await call('jwt-sam', '/agency/me', { studio: AG_A });
  const oakTab = await call('jwt-sam', '/agency/me', { studio: AG_B });
  ok('17: removed from a team, that studio is refused at once in this worker, and their own still opens', rm.status === 200 && pineTab.status === 403 && pineTab.body?.error === 'studio_denied' && oakTab.status === 200 && studioOf(oakTab) === 'Oak Studio', JSON.stringify([rm.status, pineTab, oakTab.status]));
}

// ═══ review of PR 711, M3: a failed read is not "not on that team"; an expired sign-in is a sign-in to renew ═══
{
  reset();
  db.failMethod.set('presence_agency_members', 'GET');
  const r = await call('jwt-sam', '/agency/me', { studio: AG_A });
  db.failMethod.delete('presence_agency_members');
  ok('18 (M3): a failed membership read answers 502 read_failed, so the tab keeps its studio', r.status === 502 && r.body?.error === 'read_failed', JSON.stringify(r));
  // one that never answers is no better than a refused one: Sam read "You're not on that studio's team any more", and
  // the page let go of the studio. An owner with nothing picked read "This isn't an agency account" on Home
  const was = globalThis.fetch;
  const lost = async (refused, make) => {
    reset();
    globalThis.fetch = (url, init = {}) => String(init.method || 'GET').toUpperCase() !== 'GET' || !new URL(String(url)).pathname.endsWith('/presence_agency_members') ? was(url, init)
      : refused ? Promise.resolve(new Response('{"message":"boom"}', { status: 503 })) : Promise.reject(new DOMException('Signal timed out.', 'TimeoutError'));
    const got = await make(); globalThis.fetch = was; return got;
  };
  for (const [who, jwt, o] of [['someone in two studios, in the one they picked', 'jwt-sam', { studio: AG_A }], ['a studio’s owner, with none picked', 'jwt-pine', {}], ['someone on two teams, with none picked', 'jwt-lee', {}]]) {
    for (const [way, refused] of [['refused', true], ['never answered', false]]) {
      const all = await lost(refused, async () => [await call(jwt, '/agency/me', o), await call(jwt, '/agency/portfolio', o)]);
      ok(`18: ${who}, their seat ${way}: the studio’s pages say try again, never that it isn’t theirs`, all.every((x) => x.status === 502 && x.body?.error === 'read_failed' && /try again/i.test(x.body?.message || '')), JSON.stringify(all));
      const after = await call(jwt, '/agency/me', o);
      ok(`18: ${who}, after a seat ${way}: the next read opens it, nothing is remembered of the lost one`, after.status === 200, JSON.stringify(after));
    }
  }
  reset();
  const customer = await call('jwt-shop', '/agency/me');
  ok('18: somebody on no team at all still reads that this isn’t a studio’s account', customer.status === 403 && customer.body?.error === 'forbidden', JSON.stringify(customer));
  const expired = await call('jwt-expired', '/agency/me', { studio: AG_A });
  const site = await call('jwt-expired', '/portal/context', { studio: AG_A });
  ok('19 (M3): an expired sign-in with a studio picked gets 401, never studio_denied', expired.status === 401 && site.status === 401, JSON.stringify([expired, site]));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ ONE STUDIO PER REQUEST (builder 784a): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
Deno.exit(passed === results.length ? 0 : 1);
