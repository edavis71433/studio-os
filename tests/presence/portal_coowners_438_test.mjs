// ── Builder item 438: "People on your account" works while the studio keeps the keys ──
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_coowners_438_test.mjs
// The portal's People card (item 339) lets a client add a partner as a Co-owner and remove
// one. Item 387 then made every change to who works on a site the studio's while "They can
// publish and run their website" is off, and it was off for every client, so the card asked
// "Add a partner" and answered "Your studio looks after who works on this website". This runs
// the two together: the card's own calls, read out of client.html, through the real router
// (index.ts) on the in-memory PostgREST, with the switch off.
//   1  the card's add, as the page makes it (its code sheet and Remove: tests/e2e/portal-coowners-438.spec.ts)
//   2  switch off: the owner adds a Co-owner (one emailed code), sees them, removes them, adds them back
//   3  switch off: every other seat, a role change and "send it again" stay the studio's; nothing is written
//   4  a Co-owner is still on the client's side: Publish and a Staff seat are held from them too
//   5  switch on, and a business no studio looks after: as before
//   6  the seat a removal names can't be read: nothing changes, try again
import { installFakePostgrest } from './fake_pgrst.mjs';

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), SOLO = uuid('b'), AGENCY = uuid('d');
const U = { owner: uuid('1'), solo: uuid('2'), partner: uuid('3') };
const STAFF = uuid('5');
const USERS = {
  'jwt-owner': { id: U.owner, email: 'owner@bakery.example' },
  'jwt-solo': { id: U.solo, email: 'owner@solo.example' },
  'jwt-partner': { id: U.partner, email: 'partner@bakery.example' },
};
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-owner': SITE, 'jwt-solo': SOLO } });
// builder 694: the emailed code's send limit refuses when the limiter can't be asked, so the limiter answers here
{ const inner = globalThis.fetch; globalThis.fetch = async (url, init = {}) => (String(url).includes('/rest/v1/rpc/rate_hit') ? new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } }) : inner(url, init)); }
Deno.env.delete('RESEND_API_KEY'); Deno.env.delete('OPS_ALERT_EMAIL');
const site = (id, client) => ({ id, client_id: client, status: 'draft', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' });
db.tables.presence_sites = [site(SITE, 'client-a'), site(SOLO, 'client-b')];
db.tables.presence_entitlements = ['client-a', 'client-b'].map((c) => ({ client_id: c, product: 'presence', plan: 'presence', status: 'active' }));
db.tables.clients = [
  { id: 'client-a', email: 'owner@bakery.example', tenant_id: 'tenant-1', name: 'Bakery' },
  { id: 'client-b', email: 'owner@solo.example', tenant_id: 'tenant-1', name: 'Solo' },
];
// a Staff seat the studio added for the client earlier
db.tables.presence_site_members = [{ id: STAFF, site_id: SITE, email: 'helper@bakery.example', user_id: null, role: 'business_staff', status: 'active', created_at: '2026-11-01T00:00:00Z' }];
db.tables.presence_agencies = [{ id: AGENCY, name: 'Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} }];
db.tables.presence_agency_members = [];
db.tables.presence_agency_clients = [{ site_id: SITE, agency_id: AGENCY, status: 'active', client_runs_site: false }];

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const P = '../../supabase/functions/presence';
const F = await import(`${P}/lib/fresh_code.ts`);
const A = await import(`${P}/lib/security_alerts.ts`);
const codes = [], alerts = [];
F.freshDeps.send = async (to, subject) => { codes.push({ to, code: (/(\d{6})/.exec(subject) || [])[1] }); return true; };
A.alertDeps.send = async (to, subject) => { alerts.push({ to, subject }); return true; };

// ═══ 1. the card's calls, as the page makes them ═══
const page = Deno.readTextFileSync(new URL('../../client.html', import.meta.url));
const ADD = /api\('\/portal\/members','POST',Object\.assign\((\{[^}]*\})/.exec(page);
const addBody = ADD ? Function(`'use strict';const em='partner@bakery.example';return (${ADD[1]});`)() : null;
ok('the card adds as a Co-owner, and brings back someone removed earlier', !!addBody && addBody.role === 'business_owner' && addBody.restore === true && addBody.email === 'partner@bakery.example', ADD ? ADD[1] : 'not found');
// the page's code sheet and its Remove press are driven in a browser: tests/e2e/portal-coowners-438.spec.ts

/* ── the real index.ts, with std's serve() handed a fake listener: no socket opens ── */
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
await import(`${P}/index.ts`);
const { forgetWhoAsks } = await import('../../supabase/functions/_shared/auth.ts');
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => resolve(await r) }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
async function call(jwt, method, route, body) {
  forgetWhoAsks();
  const res = await send(new Request(`http://stub.local/functions/v1/presence${route}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt }, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json };
}
// what ddsFresh.run does: send, read the code from the email, send again with it
async function withCode(jwt, method, route, body) {
  const first = await call(jwt, method, route, body);
  if (!(first.status === 403 && first.json?.error === 'fresh_code_needed')) return { first, last: first };
  const code = codes[codes.length - 1]?.code;
  return { first, last: await call(jwt, method, route, { ...body, fresh_code: code }) };
}
const held = (r) => r.status === 403 && r.json?.error === 'studio_holds' && r.json?.power === 'people';
const seat = (email) => db.tables.presence_site_members.find((m) => m.site_id === SITE && m.email === email);
const memberWrites = () => db.writes('presence_site_members').length;

// ═══ 2. switch off: the owner adds, sees, removes and adds back a Co-owner ═══
{
  const { first, last } = await withCode('jwt-owner', 'POST', '/portal/members', addBody);
  ok('switch off: adding a Co-owner isn’t refused; it asks for a fresh code first, emailed to the owner', first.status === 403 && first.json?.error === 'fresh_code_needed' && first.json?.way === 'email' && codes.length === 1 && codes[0].to === 'owner@bakery.example', `${first.status} ${first.json?.error} ${first.json?.message || ''}`);
  ok('…with the code: added, as an active Co-owner', last.status === 200 && last.json?.data?.ok === true && seat('partner@bakery.example')?.role === 'business_owner' && seat('partner@bakery.example')?.status === 'active', `${last.status} ${JSON.stringify(last.json)}`);
  ok('…and the owner is told a co-owner was added', alerts.length === 1 && alerts[0].to === 'owner@bakery.example');
  const list = await call('jwt-owner', 'GET', '/portal/members');
  const rows = Array.isArray(list.json?.data) ? list.json.data : [];
  ok('the card’s list shows them, and names the owner', list.status === 200 && rows.some((m) => m.email === 'partner@bakery.example' && m.role === 'business_owner') && list.json?.owner?.email === 'owner@bakery.example', `${list.status} ${JSON.stringify(list.json).slice(0, 200)}`);
  const id = seat('partner@bakery.example').id;
  const gone = await call('jwt-owner', 'POST', `/portal/members/${id}/revoke`, {});
  ok('the owner removes them: done, the seat is closed', gone.status === 200 && seat('partner@bakery.example').status === 'revoked', `${gone.status} ${gone.json?.error}`);
  const back = await withCode('jwt-owner', 'POST', '/portal/members', addBody);
  ok('“They can be added again any time”: the same Add brings them back, with one code', back.last.status === 200 && back.last.json?.data?.restored === true && seat('partner@bakery.example').status === 'active' && seat('partner@bakery.example').id === id && codes.length === 2, `${back.last.status} ${back.last.json?.error} ${back.last.json?.message || ''}`);
}

// ═══ 3. switch off: everything else about people stays the studio's ═══
{
  const before = memberWrites();
  const staff = await call('jwt-owner', 'POST', '/portal/members', { email: 'new@bakery.example', role: 'business_staff', restore: true });
  const designer = await call('jwt-owner', 'POST', '/portal/members', { email: 'new@bakery.example', role: 'designer' });
  const removeStaff = await call('jwt-owner', 'POST', `/portal/members/${STAFF}/revoke`, {});
  const promote = await call('jwt-owner', 'POST', `/portal/members/${STAFF}/role`, { role: 'business_owner' });
  const resend = await call('jwt-owner', 'POST', '/portal/members', { email: 'helper@bakery.example', role: 'business_owner', resend: true });
  const all = [staff, designer, removeStaff, promote, resend];
  ok('a Staff or Designer seat, removing the studio’s Staff seat, a role change and “send it again” are each refused', all.every(held), all.map((r) => `${r.status} ${r.json?.error}`).join(' | '));
  ok('…in the studio’s words', /^Your studio looks after who works on this website/.test(staff.json?.message || ''));
  ok('…and nothing was written: no code asked for, the Staff seat still there as Staff', memberWrites() === before && codes.length === 2 && seat('helper@bakery.example').status === 'active' && seat('helper@bakery.example').role === 'business_staff');
}

// ═══ 4. a Co-owner stands where the owner stands ═══
{
  const pub = await call('jwt-partner', 'POST', '/publish', {});
  ok('the Co-owner, signed in, is held from Publish like the owner', pub.status === 403 && pub.json?.error === 'studio_holds' && pub.json?.power === 'publish', `${pub.status} ${pub.json?.error}`);
  const staff = await call('jwt-partner', 'POST', '/portal/members', { email: 'new@bakery.example', role: 'business_staff' });
  ok('…and from adding a Staff seat', held(staff), `${staff.status} ${staff.json?.error}`);
}

// ═══ 5. switched on; a business no studio looks after ═══
{
  db.tables.presence_agency_clients[0].client_runs_site = true;
  const staff = await call('jwt-owner', 'POST', '/portal/members', { email: 'new@bakery.example', role: 'business_staff' });
  ok('switched on for this client: a Staff seat goes through to its route', staff.status === 200 && seat('new@bakery.example')?.role === 'business_staff', `${staff.status} ${staff.json?.error}`);
  db.tables.presence_agency_clients[0].client_runs_site = false;
  const solo = await withCode('jwt-solo', 'POST', '/portal/members', { ...addBody, email: 'partner@solo.example' });
  ok('a business no studio looks after adds a Co-owner as before', solo.last.status === 200 && db.tables.presence_site_members.some((m) => m.site_id === SOLO && m.email === 'partner@solo.example' && m.role === 'business_owner'), `${solo.last.status} ${solo.last.json?.error}`);
}

// ═══ 6. the seat can't be read ═══
{
  const id = seat('partner@bakery.example').id;
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes('/rest/v1/presence_site_members') && String(url).includes('select=role') && (init?.method || 'GET') === 'GET')
    ? new Response(JSON.stringify({ message: 'boom' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
    : real(url, init);
  const r = await call('jwt-owner', 'POST', `/portal/members/${id}/revoke`, {});
  globalThis.fetch = real;
  ok('switch off and the seat unreadable: refused with try again, and the Co-owner stays', r.status === 503 && r.json?.error === 'hold_unreadable' && seat('partner@bakery.example').status === 'active', `${r.status} ${r.json?.error}`);
}

const passed = results.filter(Boolean).length;
console.log(`\n════ PORTAL CO-OWNERS, ITEM 438: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
