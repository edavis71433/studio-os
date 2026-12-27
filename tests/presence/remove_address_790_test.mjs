// ── Builder item 790 (live Dec 14): Remove the address, and the portal agree ──────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/remove_address_790_test.mjs
// Seen live: after Remove the address, a client's portal still said "Your website is live" at the
// old address, with a Live pill, while the studio's Sites card said "No address yet". A website on
// its own host keeps its address in two places: the site's own domain (the Sites card, item 361)
// and the watched-site record (presence_monitor_connections, item 258: Add a customer, "watch it",
// the Monitor card). Remove cleared only the first; the portal, Search Console, the AI checks and
// the 15-minute round read the second first. Drives the real routes on the in-memory PostgREST:
//   · Remove takes the address off both, so nothing watches or shows the old one any more;
//   · a changed address moves the record too, so nothing keeps showing the old one;
//   · Sites shows an address that is only in the record, so the studio sees what the client sees;
//   · the portal says plainly when there is no address, and never calls a site live without one;
//   · a workspace made only for a client's portal (builder 696) still reads "on its way".
// Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('SITE_URL', 'https://app.test');
Deno.env.delete('AGENCY_SITE_ID');
pinClock('2026-12-19T18:00:00.000Z');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const db = installFakePostgrest({ unique: { presence_monitor_connections: [['site_id']] } });
const pg = globalThis.fetch;
const probed = [];
Deno.resolveDns = async (_name, type) => (type === 'A' ? ['93.184.216.34'] : []);   // a name is answered here too, never by a real name server
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname.endsWith('.example')) { probed.push(u.hostname); return new Response(null, { status: 200 }); }
  return pg(url, init);
};

const P = '../../supabase/functions/presence';
const S = await import(`${P}/agency/sites.ts`);
const CD = await import(`${P}/routes/client_delivery.ts`);
const W = await import(`${P}/monitor/watched_uptime.ts`);
const { gather } = await import(`${P}/agency/routes.ts`);

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

const AG = 'ag-790', STUDIO = uuid('9');
const ELSE = uuid('1'), ONLYREC = uuid('2'), PORTALONLY = uuid('3'), MOVED = uuid('4');
const member = { agency_id: AG, member_id: uuid('6'), email: 'studio@studio.test', role: 'owner', agency_name: 'Sample Studio' };
const principal = { kind: 'staff', userId: uuid('7'), email: 'studio@studio.test', jwt: 'x', requestId: 't' };
const client = { kind: 'staff', userId: uuid('8'), email: 'owner@client.test', jwt: 'y', requestId: 't' };
const deps = { gather, ownSite: async () => null };
const watched = (id, over = {}) => ({ id, client_id: uuid('c'), edition: 'monitor', status: 'ready', last_published_at: null, custom_domain: null, netlify_site_id: null, offline_at: null, uptime_ok: null, uptime_fail_streak: 0, uptime_checked_at: null, created_at: '2026-11-01T00:00:00Z', ...over });
const rec = (site_id, host, status = 'verified') => ({ site_id, url: `https://${host}/`, domain: host, platform: 'custom', method: 'meta', token: 'dds-tok-' + site_id.slice(0, 4), status, verified_at: status === 'verified' ? '2026-11-02T00:00:00Z' : null, last_check_note: '' });
function world() {
  return {
    presence_sites: [
      watched(ELSE, { custom_domain: 'hosted-elsewhere.example' }),
      watched(ONLYREC),
      watched(PORTALONLY, { client_id: uuid('d') }),
      watched(MOVED, { client_id: uuid('e'), custom_domain: 'old-shop.example' }),
    ],
    presence_monitor_connections: [rec(ELSE, 'hosted-elsewhere.example'), rec(ONLYREC, 'pine-and-pour.example', 'pending'), rec(MOVED, 'old-shop.example')],
    presence_agency_clients: [ELSE, ONLYREC, MOVED].map((site_id) => ({ site_id, agency_id: AG, status: 'active', portal_only: false, tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: '2026-11-01T00:00:00Z' }))
      .concat([{ site_id: PORTALONLY, agency_id: AG, status: 'active', portal_only: true, tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: '2026-11-01T00:00:00Z' }]),
    clients: [{ id: uuid('c'), name: 'Hosted Elsewhere Sample' }, { id: uuid('d'), name: 'Portal Only Sample' }, { id: uuid('e'), name: 'Moved Shop Sample' }],
    presence_service_links: [], presence_plan_notices: [], presence_sales_templates: [], presence_invoices: [],
  };
}
const site = (id) => db.tables.presence_sites.find((s) => s.id === id);
const record = (id) => (db.tables.presence_monitor_connections || []).find((m) => m.site_id === id);
const call = async (id, method, body) => {
  const r = await quiet(() => S.handleAgencySites(new Request('https://fn.test/x', { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), `/agency/sites/${id}/address`, method, member, principal, {}, deps));
  return { status: r.status, body: await r.json() };
};
const sitesList = async () => {
  const r = await quiet(() => S.handleAgencySites(new Request('https://fn.test/x'), '/agency/sites', 'GET', member, principal, {}, deps));
  return { status: r.status, body: await r.json() };
};
const stats = async (id) => { const r = await quiet(() => CD.handleClientWebsiteStats(new Request('https://x/client/website-stats'), site(id), client, {})); return { status: r.status, body: await r.json() }; };

// ═══ A. Remove the address: the old one is gone everywhere ═══
{
  db.reset(world());
  const before = await stats(ELSE);
  ok('A0: with its address on file, the portal says live elsewhere, at that address', before.body.data?.published === true && before.body.data?.elsewhere === true && before.body.data?.site?.url === 'https://hosted-elsewhere.example', JSON.stringify(before.body));
  const off = await call(ELSE, 'DELETE');
  ok('A1: Remove answers what it took off', off.status === 200 && off.body.data?.removed === 'hosted-elsewhere.example' && off.body.data?.domain === null, JSON.stringify(off.body));
  ok('A2: the site’s own domain is off, as before', site(ELSE).custom_domain === null);
  ok('A3: and the watched-site record goes with it, so nothing reads the old address', !record(ELSE), JSON.stringify(record(ELSE)));
  const after = await stats(ELSE);
  ok('A4: the portal never says "live" at the old address after Remove', !(after.body.data?.published === true && after.body.data?.site?.url), JSON.stringify(after.body));
  ok('A5: it says plainly there is no address: hosted elsewhere, no address on file', after.status === 200 && after.body.data?.elsewhere === true && after.body.data?.no_address === true && after.body.data?.published === false && after.body.data?.site?.url === null, JSON.stringify(after.body));
  const list = await sitesList();
  const card = (list.body.data?.sites || list.body.data || []).find?.((r) => r.site_id === ELSE);
  ok('A6: Sites agrees: no address on its card', list.status === 200 && !!card && card.address === '' && !card.domain, JSON.stringify(card));
  probed.length = 0;
  await quiet(() => W.runWatchedUptime());
  ok('A7: the 15-minute round no longer checks the old address ("isn’t watched any more" is true)', !probed.includes('hosted-elsewhere.example'), JSON.stringify(probed));
}

// ═══ B. An address only in the record: Sites shows it, and Remove takes it off ═══
{
  db.reset(world());
  const list = await sitesList();
  const card = (list.body.data?.sites || list.body.data || []).find?.((r) => r.site_id === ONLYREC);
  ok('B1: Sites shows the address the client sees, though it was saved from their profile', !!card && card.address === 'https://pine-and-pour.example', JSON.stringify(card));
  const portal = await stats(ONLYREC);
  ok('B2: …the same address their portal shows', portal.body.data?.site?.url === 'https://pine-and-pour.example');
  const off = await call(ONLYREC, 'DELETE');
  ok('B3: Remove takes it off and names it', off.status === 200 && off.body.data?.removed === 'pine-and-pour.example' && !record(ONLYREC), JSON.stringify(off.body));
  const again = await call(ONLYREC, 'DELETE');
  ok('B4: removing it again changes nothing and says so', again.status === 200 && again.body.data?.removed === null);
}

// ═══ C. A changed address moves the record too ═══
{
  db.reset(world());
  const ch = await call(MOVED, 'POST', { address: 'new-shop.example' });
  ok('C1: the new address is saved as the site’s domain', ch.status === 200 && site(MOVED).custom_domain === 'new-shop.example', JSON.stringify(ch.body));
  ok('C2: the record holds the new address too, waiting to be checked again', record(MOVED)?.domain === 'new-shop.example' && record(MOVED)?.url === 'https://new-shop.example/' && record(MOVED)?.status === 'pending' && record(MOVED)?.verified_at === null, JSON.stringify(record(MOVED)));
  ok('C2b: the answer says its proof is needed again, so the card says so', ch.body.data?.proof_needed === true, JSON.stringify(ch.body));
  const portal = await stats(MOVED);
  ok('C3: the portal shows the new address, never the old', portal.body.data?.site?.url === 'https://new-shop.example', JSON.stringify(portal.body));
  const held = JSON.stringify(record(MOVED));
  const same = await call(MOVED, 'POST', { address: 'new-shop.example' });
  ok('C4: the same address again leaves the record as it is, its proof code kept from before', same.status === 200 && JSON.stringify(record(MOVED)) === held && record(MOVED)?.token === 'dds-tok-4444', JSON.stringify(record(MOVED)));
  // a site with no record gets none made: the address is its domain, as item 361 keeps it
  const plain = await call(ONLYREC, 'DELETE');
  const add = await call(ONLYREC, 'POST', { address: 'maple-lane.example' });
  ok('C5: saving an address where there is no record keeps it as the domain, and makes no record, and needs no proof', plain.status === 200 && add.status === 200 && site(ONLYREC).custom_domain === 'maple-lane.example' && !record(ONLYREC) && add.body.data?.proof_needed === undefined);
}

// ═══ D. A read or a write that fails stops, nothing half done ═══
{
  db.reset(world());
  // PR 718 review: the domain first (it can be put back), then the record (its ownership proof can't)
  db.failMethod.set('presence_sites', 'PATCH');
  const noDomain = await call(ELSE, 'DELETE');
  db.failMethod.delete('presence_sites');
  ok('D0: the domain can’t be saved: nothing changes, the record and its proof are kept', noDomain.status === 502 && site(ELSE).custom_domain === 'hosted-elsewhere.example' && !!record(ELSE) && record(ELSE).status === 'verified', JSON.stringify(noDomain.body));
  db.failMethod.set('presence_monitor_connections', 'DELETE');
  const off = await call(ELSE, 'DELETE');
  db.failMethod.delete('presence_monitor_connections');
  ok('D1: the record can’t be removed after the domain went: it says so, and the record is still read first', off.status === 502 && site(ELSE).custom_domain === null && !!record(ELSE) && (await stats(ELSE)).body.data?.site?.url === 'https://hosted-elsewhere.example', JSON.stringify(off.body));
  const again = await call(ELSE, 'DELETE');
  ok('D1b: …and pressing Remove again finishes it', again.status === 200 && again.body.data?.removed === 'hosted-elsewhere.example' && !record(ELSE) && site(ELSE).custom_domain === null, JSON.stringify(again.body));
  db.reset(world());
  db.failMethod.set('presence_monitor_connections', 'GET');
  const off2 = await call(ELSE, 'DELETE');
  const portal = await stats(ELSE);
  db.failMethod.delete('presence_monitor_connections');
  ok('D2: the record can’t be read: nothing changes', off2.status === 502 && site(ELSE).custom_domain === 'hosted-elsewhere.example' && !!record(ELSE));
  ok('D3: …and the portal says it couldn’t read the website, never a guess', portal.status === 502);
  db.failMethod.set('presence_monitor_connections', 'PATCH');
  const half = await call(MOVED, 'POST', { address: 'new-shop.example' });
  db.failMethod.delete('presence_monitor_connections');
  ok('D4: a change whose record can’t be moved says it didn’t save', half.status === 502 && record(MOVED)?.domain === 'old-shop.example', JSON.stringify(half.body));
  const retry = await call(MOVED, 'POST', { address: 'new-shop.example' });
  ok('D5: …and pressing Save again finishes it', retry.status === 200 && site(MOVED).custom_domain === 'new-shop.example' && record(MOVED)?.domain === 'new-shop.example');
}

// ═══ E. The portal's words when there is no address ═══
{
  db.reset(world());
  const po = await stats(PORTALONLY);
  ok('E1: a workspace made only for their portal (696): not live, on its way, not "hosted elsewhere"', po.status === 200 && po.body.data?.published === false && !po.body.data?.elsewhere, JSON.stringify(po.body));
  db.tables.presence_monitor_connections = [];
  site(ELSE).custom_domain = null;
  const none = await stats(ELSE);
  ok('E2: a website on its own host with no address on file: says so plainly', none.status === 200 && none.body.data?.elsewhere === true && none.body.data?.no_address === true && none.body.data?.published === false, JSON.stringify(none.body));
  db.failMethod.set('presence_agency_clients', 'GET');
  const unread = await stats(ELSE);
  db.failMethod.delete('presence_agency_clients');
  ok('E3: a failed read of the studio’s list is said, never "on its way"', unread.status === 502);
  site(ELSE).netlify_site_id = 'nf-old';
  const once = await stats(ELSE);
  ok('E4: one hosted here before, now on its own host with no address: the same plain words, never "live"', once.body.data?.no_address === true && once.body.data?.published === false && once.body.data?.site?.url === null, JSON.stringify(once.body));
}

// ═══ F. The fences the route relies on (PR 718 review item 6) ═══
{
  const OTHER = uuid('7'), TWIN = uuid('8');
  const w = world();
  // another studio's watched site, with its own address and proof
  w.presence_sites.push(watched(OTHER, { client_id: uuid('f'), custom_domain: 'other-studio.example' }));
  w.presence_monitor_connections.push(rec(OTHER, 'other-studio.example'));
  w.presence_agency_clients.push({ site_id: OTHER, agency_id: 'ag-other', status: 'active', portal_only: false, tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: '2026-11-01T00:00:00Z' });
  // one of ours whose record holds the same address as ELSE's
  w.presence_sites.push(watched(TWIN, { client_id: uuid('b') }));
  w.presence_monitor_connections.push(rec(TWIN, 'hosted-elsewhere.example'));
  w.presence_agency_clients.push({ site_id: TWIN, agency_id: AG, status: 'active', portal_only: false, tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: '2026-11-01T00:00:00Z' });
  db.reset(w);
  const del = await call(OTHER, 'DELETE');
  const post = await call(OTHER, 'POST', { address: 'taken-over.example' });
  ok('F1: another studio’s site: Remove and Change are refused as not yours', del.status === 404 && post.status === 404, JSON.stringify([del.body, post.body]));
  ok('F2: …and its address, domain and proof are untouched', site(OTHER).custom_domain === 'other-studio.example' && record(OTHER)?.domain === 'other-studio.example' && record(OTHER)?.status === 'verified');
  const off = await call(ELSE, 'DELETE');
  ok('F3: two of ours with one address: Remove on one takes only its own record', off.status === 200 && !record(ELSE) && record(TWIN)?.domain === 'hosted-elsewhere.example' && record(TWIN)?.status === 'verified', JSON.stringify(record(TWIN)));
  const twin = await stats(TWIN);
  ok('F4: …and the other’s portal still shows the address', twin.body.data?.site?.url === 'https://hosted-elsewhere.example');
}

console.log(`\n════ REMOVE THE ADDRESS AND THE PORTAL (builder 790): ${pass}/${pass + fail} PASSED ════`);
if (fail) { console.log('Failed:\n - ' + failed.join('\n - ')); Deno.exit(1); }
