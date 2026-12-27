// ── Builder item 887: a client's site on its own host, with its address typed on its Sites card ──
//   deno run --allow-read --allow-env --allow-net tests/presence/own_host_887_test.mjs
// A website on its own host keeps its address in two places: the site's own domain (its card on
// Sites, builder 361) and the watched-site record (Add a customer, "watch it", builder 258). A
// customer's record read the second alone, so a site whose address was typed on its card said "No
// website yet" with Create website beside it. Making it a hosted site from there kept the old
// host's address as if it were connected here: the launch steps said the domain had switched, and
// the daily check of where domains point wrote to the CLIENT that theirs was wrong. That check
// never looked at the kind of site, so a site still on its own host got the same email whenever
// an old hosting id was left on its row. The real routes on the in-memory PostgREST:
//   · their record finds the address in either place, and offers to move the website;
//   · every way a watched site becomes a hosted one puts the old address in the record and starts
//     with no domain; a domain that really is connected to its own hosting here stays;
//   · a host that refuses, or a step that doesn't save, leaves everything as it was;
//   · the daily check leaves a website on its own host alone, and takes its false notice down.
// Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

for (const [k, v] of Object.entries({ NETLIFY_AUTH_TOKEN: 'netlify-test', RESEND_KEY: 'test-resend-key', SITE_URL: 'https://app.test' })) Deno.env.set(k, v);
Deno.env.delete('OPS_ALERT_EMAIL'); Deno.env.delete('AGENCY_SITE_ID');
const NOW = '2026-12-22T18:00:00.000Z';
pinClock(NOW);

const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', UID = '33333333-3333-4333-8333-333333333333';
const db = installFakePostgrest({
  users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO },
  unique: {
    presence_agency_clients: [['site_id']], presence_service_links: [['project_id']], presence_customer_agency: [['customer_client_id']],
    presence_sites: [['client_id']], presence_entitlements: [['client_id', 'product']], presence_monitor_connections: [['site_id']],
    presence_plan_notices: [['client_id', 'kind', 'period']],
  },
});
const pg = globalThis.fetch;
const DB_HOST = new URL(Deno.env.get('SUPABASE_URL')).hostname;

// ── the outside world: the hosting, where domains point, the registry and the email service ──
const out = { mails: [], hosts: [], hostSites: new Map(), hostBusy: false };
let refuse = [], failOnce = [];   // database steps that don't land: { method, has, body? }
const reply = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  const sent = typeof init.body === 'string' ? init.body : '';
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(sent); out.mails.push({ to: [].concat(b.to).join(','), subject: b.subject }); return reply({ id: 'mail-' + out.mails.length }); }
  if (u.hostname === 'api.netlify.com') {
    out.hosts.push(method + ' ' + u.pathname);
    if (method === 'POST' && u.pathname === '/api/v1/sites') {
      if (out.hostBusy) return reply({ message: 'host busy' }, 500);
      const name = JSON.parse(sent).name, made = { id: 'nf-' + name, name, default_domain: name + '.netlify.app', custom_domain: null, domain_aliases: [], state: 'current' };
      out.hostSites.set(made.id, made); return reply(made);
    }
    const found = out.hostSites.get(u.pathname.split('/')[4]);
    return found ? reply(found) : reply({ message: 'Not Found' }, 404);
  }
  // every domain here still points at the old host; only the hosting's own names answer as the hosting
  if (u.hostname === 'cloudflare-dns.com' || u.hostname === 'dns.google') {
    const t = u.searchParams.get('type'), name = u.searchParams.get('name');
    return reply({ Status: 0, Answer: t === 'A' ? [{ name: name + '.', type: 1, data: /netlify\.(app|com)$/.test(name) ? '75.2.60.5' : '198.51.100.7' }] : [] });
  }
  if (u.hostname === 'rdap.org') return reply({}, 404);
  if (u.hostname !== DB_HOST) return new Response(u.hostname.endsWith('.netlify.app') ? '<h1>The site made here</h1>' : '<h1>The old website</h1>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  const full = decodeURIComponent(u.pathname + u.search);
  const hit = (f) => f.method === method && full.includes(f.has) && (!f.body || sent.includes(f.body));
  const i = failOnce.findIndex(hit);
  if (i >= 0) { failOnce.splice(i, 1); return reply({ message: 'busy' }, 503); }
  if (refuse.some(hit)) return reply({ message: 'refused' }, 500);
  return pg(url, init);
};

const P = '../../supabase/functions/presence';
const S = await import(`${P}/routes/sales.ts`);
const C = await import(`${P}/routes/customers.ts`);
const O = await import(`${P}/routes/old_addresses.ts`);
const L = await import(`${P}/commerce/lifecycle.ts`);
const { provisionForSignup } = await import(`${P}/commerce/provision.ts`);
const { handleAdmin } = await import(`${P}/routes/admin.ts`);
const { handleAgency } = await import(`${P}/agency/routes.ts`);

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const T = () => db.tables, J = JSON.stringify;

const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const member = { agency_id: AG, member_id: MEMBER, email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
// a read that failed is answered 502 at the front door (index.ts); here it is caught the same way
const front = async (fn) => { try { return await res(await quiet(fn)); } catch (e) { if (e?.name === 'ReadFailed') return { status: 502, body: { error: 'read_failed' } }; throw e; } };
const customer = (method, path, b) => front(() => C.handleCustomerRoute(req(method, path, b), path, method, site, owner, {}));
const agency = (method, path, b) => front(() => handleAgency(req(method, path, b), path, method, member, owner, {}));
const admin = (method, path, b) => front(() => handleAdmin(req(method, path, b), path, method, owner, {}));

const FACTS = { domain_checked_at: '2026-12-22T09:00:00+00:00', domain_lookup_status: 'ok', domain_registered_name: 'harborbakery.example', domain_registrar: 'Registrar B', domain_expires_at: '2027-01-10T00:00:00+00:00',
  domain_lock: true, domain_dns_host: 'Old Host', domain_statuses: ['client transfer prohibited'], domain_registered_at: '2015-01-10T00:00:00+00:00', domain_signed: false, domain_serving: null, domain_checks: null };
const factsOf = (s) => Object.fromEntries(Object.keys(FACTS).map((k) => [k, s?.[k] ?? null]));
const same = (a, b) => J(a) === J(b);

/** The studio, and a customer saved the ordinary way, with a website on its own host on Sites and no address yet. */
async function world({ hosted = null, onSites = true } = {}) {
  refuse = []; failOnce = []; out.mails = []; out.hosts = []; out.hostBusy = false; out.hostSites.clear();
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' }],
    clients: [{ id: STUDIO_CLIENT, name: 'Bright Studio', email: 'owner@studio.test', status: 'active' }],
    presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {} }],
    presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
    presence_contacts: [], presence_projects: [], presence_service_links: [], presence_customer_agency: [], presence_agency_clients: [], presence_entitlements: [], presence_identity: [],
    presence_brand_profile: [], presence_first_run: [], presence_monitor_connections: [], presence_settings: [], presence_plan_notices: [], presence_old_sites: [], presence_change_events: [], ops_errors: [],
  });
  const made = await res(await S.handleSalesAddCustomer(req('POST', '/sales/customers', { mode: 'save', name: 'Ines', business_name: 'Harbor Bakery', email: 'ines@harborbakery.example' }), site, owner, {}));
  const cid = made.body.data.client_id, ws = '99999999-9999-4999-8999-999999999999';
  T().clients.find((c) => c.id === cid).email = 'ines@harborbakery.example';   // invited since, so the client has an address a letter can go to
  T().presence_sites.push({ id: ws, client_id: cid, edition: 'monitor', status: 'ready', template_slug: 'business-classic', template_version: '1.0.0', last_published_at: null, custom_domain: null, netlify_site_id: hosted, offline_at: null, uptime_ok: null, uptime_fail_streak: 0 });
  T().presence_entitlements.push({ client_id: cid, product: 'presence', plan: 'business_os_only', status: 'active' });
  if (onSites) T().presence_agency_clients.push({ agency_id: AG, site_id: ws, status: 'active', portal_only: false, tags: [], owner_email: '', assigned: [], notes: '' });
  Object.assign(T().presence_service_links.find((l) => l.customer_client_id === cid), { customer_site_id: ws });
  if (hosted) out.hostSites.set(hosted, { id: hosted, name: hosted, default_domain: hosted + '.netlify.app', custom_domain: null, domain_aliases: [], state: 'current' });
  return { cid, ws };
}
const row = (ws) => T().presence_sites.find((s) => s.id === ws);
const kept = (ws) => (T().presence_monitor_connections || []).find((m) => m.site_id === ws);
const plan = (cid) => T().presence_entitlements.find((e) => e.client_id === cid);
const typed = async (ws, address = 'harborbakery.example') => { const r = await agency('POST', `/agency/sites/${ws}/address`, { address }); Object.assign(row(ws), FACTS); return r; };   // …and the daily watch has read it since
const profile = async (cid) => (await customer('GET', `/sales/customers/${cid}`));
const move = (cid, more = {}) => agency('POST', '/agency/sites', { business_name: 'Harbor Bakery', client_id: cid, move: true, ...more });
const steps = async (ws) => (await front(() => O.handleMove(row(ws), {}))).body?.data;
const pointing = async () => { const r = await quiet(() => L.runApexDriftWatch(10)); await new Promise((go) => setTimeout(go, 30)); return r; };   // the client's letter isn't waited for
const wrongLetters = () => out.mails.filter((m) => /isn’t pointing at your site/.test(m.subject));
const notice = (cid) => T().presence_plan_notices.filter((n) => n.client_id === cid && n.kind === 'apex_drift' && n.status === 'active');

// ═══ 1. Their record finds the address typed on their Sites card ═══
{
  const { cid, ws } = await world();
  const before = await profile(cid);
  ok('1: a site on Sites with no address anywhere: no website yet, as before', before.body?.data?.website?.state === 'workspace' && before.body?.data?.offers?.create_website === true, J(before.body?.data?.website));
  const r = await typed(ws);
  ok('1: the address is typed on their card on Sites, and lives on the site alone', r.status === 200 && row(ws).custom_domain === 'harborbakery.example' && !kept(ws), J(r.body));
  const p = await profile(cid), w = p.body?.data?.website, o = p.body?.data?.offers;
  ok('1: their record says it lives on its own host, at that address (was: No website yet)', w?.state === 'elsewhere' && w?.address === 'harborbakery.example', J(w));
  ok('1: it offers to move the website here, never to create one', o?.create_website === false && o?.move_here === true, J(o));
  ok('1: their next job is looking after them, not making a website', !!p.body?.data?.next_job && !/website/i.test(p.body.data.next_job.title || p.body.data.next_job.words || J(p.body.data.next_job).slice(0, 200)), J(p.body?.data?.next_job));
  const facts = await C.websiteFactsFor(cid, owner);
  ok('1: the one next step on a deal reads it the same way', facts.state === 'elsewhere', J(facts));
  const create = await agency('POST', '/agency/sites', { business_name: 'Harbor Bakery', client_id: cid });
  ok('1: Create website says where their website lives, and how to move it; nothing changes (was: made a second website)', create.status === 409 && create.body?.error === 'hosted_elsewhere' && row(ws).edition === 'monitor' && !out.hosts.length, J(create.body));
  const other = await customer('POST', `/sales/customers/${cid}/website`, { address: 'other.example' });
  ok('1: the record’s own address box says one is on file, and keeps no second one', other.status === 409 && other.body?.error === 'has_address' && !kept(ws), J(other.body));
}

// ═══ 2. Move this website here: the old address is where it moves from, not a domain of ours ═══
{
  const { cid, ws } = await world();
  await typed(ws);
  const r = await move(cid);
  ok('2: the move makes a hosted site on the same workspace', r.status === 201 && r.body?.data?.site_id === ws && row(ws).edition === 'presence' && !!row(ws).netlify_site_id, J(r.body));
  ok('2: it starts with no domain of its own (was: the old host’s, as if connected here)', row(ws).custom_domain === null, J(row(ws).custom_domain));
  ok('2: the old address is on file where the moving steps look for it', kept(ws)?.domain === 'harborbakery.example' && kept(ws)?.url === 'https://harborbakery.example/' && kept(ws)?.status === 'pending' && /^dds-[0-9a-f]{24}$/.test(kept(ws)?.token || ''), J(kept(ws)));
  ok('2: what the daily watch read about it went with it', same(factsOf(row(ws)), factsOf({ domain_registrar: '' })), J(factsOf(row(ws))));
  const p = (await profile(cid)).body?.data;
  ok('2: their record shows the new website, moving from the old address', p?.website?.state === 'ours' && p?.website?.moving_from === 'harborbakery.example' && p?.offers?.move_here === false && p?.offers?.create_website === false, J(p?.website));
  const s = await steps(ws);
  ok('2: the launch steps are there, and the domain has not switched (was: done at once)', s?.moving === true && s?.host === 'harborbakery.example' && s?.switched === false, J(s && { moving: s.moving, host: s.host, switched: s.switched }));
  const d = await pointing();
  ok('2: the daily pointing check has nothing to tell the client (was: Action needed, sent to them)', d.drifted === 0 && !wrongLetters().length && !notice(cid).length, J({ d, mails: out.mails }));
  ok('2: nobody was emailed at any step', !out.mails.length, J(out.mails));
  row(ws).custom_domain = 'harborbakery.example';   // later: connected in the editor
  ok('2: connected here later, the switch is done', (await steps(ws))?.switched === true);
}
{
  // the address in both places: the record, with its proof, stays as it is
  const { cid, ws } = await world();
  await customer('POST', `/sales/customers/${cid}/website`, { address: 'https://www.harborbakery.example/menu' });
  Object.assign(kept(ws), { status: 'verified', verified_at: '2026-12-01T00:00:00+00:00' });
  const token = kept(ws).token;
  Object.assign(row(ws), { custom_domain: 'www.harborbakery.example' });
  const r = await move(cid);
  ok('2: with the address in both places, the record keeps its proof and the site still starts with no domain', r.status === 201 && kept(ws)?.token === token && kept(ws)?.status === 'verified' && kept(ws)?.domain === 'www.harborbakery.example' && row(ws).custom_domain === null && (await steps(ws))?.switched === false, J({ rec: kept(ws), domain: row(ws).custom_domain }));
}

// ═══ 3. A step that doesn't land leaves everything as it was ═══
{
  const { cid, ws } = await world();
  await typed(ws);
  const was = J(row(ws)), wasPlan = J(plan(cid));
  out.hostBusy = true;
  const r = await move(cid);
  ok('3: the host refuses: it says to try again', r.status === 502 && /try again/i.test(r.body?.message || ''), J(r.body));
  ok('3: …the site is on its own host again, with its address and all the watch had read', J(row(ws)) === was, `${J(row(ws))}\n   was ${was}`);
  ok('3: …the record made for the move is gone, and their plan is as it was', !kept(ws) && plan(cid)?.plan === JSON.parse(wasPlan).plan && plan(cid)?.status === JSON.parse(wasPlan).status, J({ rec: kept(ws), plan: plan(cid) }));
  ok('3: …so their record still says where it lives, and Move can be pressed again', (await profile(cid)).body?.data?.offers?.move_here === true);
  out.hostBusy = false;
  const again = await move(cid);
  ok('3: pressed again with the host back, it moves', again.status === 201 && row(ws).custom_domain === null && kept(ws)?.domain === 'harborbakery.example', J(again.body));
}
{
  const { cid, ws } = await world();
  await customer('POST', `/sales/customers/${cid}/website`, { address: 'harborbakery.example' });
  const token = kept(ws).token;
  out.hostBusy = true;
  const r = await move(cid);
  ok('3: the host refuses a site whose address was already in the record: that record stays', r.status === 502 && kept(ws)?.token === token && row(ws).edition === 'monitor', J({ rec: kept(ws), edition: row(ws).edition }));
}
for (const [label, set] of [
  ['the old address can’t be put on file', () => { refuse = [{ method: 'POST', has: 'presence_monitor_connections' }]; }],
  ['the site’s own row can’t be changed', () => { refuse = [{ method: 'PATCH', has: 'presence_sites?id=eq.', body: '"edition":"presence"' }]; }],
]) {
  const { cid, ws } = await world();
  await typed(ws);
  const was = J(row(ws));
  set();
  const r = await move(cid);
  refuse = [];
  ok(`3: ${label}: it says to try again, and no hosting is made`, r.status === 502 && /try again/i.test(r.body?.message || '') && !out.hosts.some((h) => h.startsWith('POST')), J({ body: r.body, hosts: out.hosts }));
  ok('3: …and nothing is left changed', J(row(ws)) === was && !kept(ws) && plan(cid)?.plan === 'business_os_only', J({ row: row(ws), rec: kept(ws), plan: plan(cid) }));
}

// ═══ 4. A read that failed is never "no website" ═══
{
  const { cid, ws } = await world();
  await customer('POST', `/sales/customers/${cid}/website`, { address: 'harborbakery.example' });
  Object.assign(row(ws), { custom_domain: null });   // as one typed there before builder item 945: it is on their record alone
  const busy = () => { failOnce = [{ method: 'GET', has: `presence_monitor_connections?site_id=eq.${ws}` }]; };
  busy(); const p = await profile(cid);
  ok('4: their address can’t be read: the record says so, never No website yet', p.status === 502 && !p.body?.data, J(p.body));
  busy(); const f = await C.websiteFactsFor(cid, owner).then((x) => x.state, () => 'not known');
  ok('4: …and the deal’s next step leaves it unknown', f === 'not known', f);
  busy(); const m = await move(cid);
  ok('4: …and nothing is made', m.status === 502 && row(ws).edition === 'monitor' && !out.hosts.length, J(m.body));
  Object.assign(row(ws), { custom_domain: 'harborbakery.example' });
  busy(); const q = await profile(cid);
  ok('4: with the address on the site as well, that one answers', q.body?.data?.website?.state === 'elsewhere' && q.body?.data?.website?.address === 'harborbakery.example', J(q.body));
}

// ═══ 5. The other doors that make a watched site a hosted one ═══
{
  const { cid, ws } = await world();
  await typed(ws);
  const r = await quiet(() => provisionForSignup({ clientId: cid, businessName: 'Harbor Bakery', plan: 'presence', patch: { status: 'active' } }));   // a plan bought, or Add a customer with a website
  ok('5: a plan that brings hosting: the old address moves to the record, and the site has no domain', r.ok === true && row(ws).edition === 'presence' && row(ws).custom_domain === null && kept(ws)?.domain === 'harborbakery.example', J({ r, domain: row(ws).custom_domain, rec: kept(ws) }));
  row(ws).custom_domain = 'harborbakery.example';   // connected since
  await quiet(() => provisionForSignup({ clientId: cid, businessName: 'Harbor Bakery', plan: 'presence', patch: { status: 'active' } }));
  ok('5: the same payment told twice leaves a hosted site’s domain alone', row(ws).custom_domain === 'harborbakery.example');
}
{
  const { ws } = await world();
  await typed(ws);
  const r = await admin('POST', `/admin/sites/${ws}/edition`, { edition: 'presence' });
  ok('5: the operator’s switch does the same', r.status === 200 && row(ws).edition === 'presence' && row(ws).custom_domain === null && kept(ws)?.domain === 'harborbakery.example', J({ r: r.body, domain: row(ws).custom_domain, rec: kept(ws) }));
  row(ws).custom_domain = 'harborbakery.example';
  await admin('POST', `/admin/sites/${ws}/edition`, { edition: 'presence' });
  ok('5: …and pressing it on a hosted site leaves its domain alone', row(ws).custom_domain === 'harborbakery.example');
  refuse = [{ method: 'POST', has: 'presence_monitor_connections' }];
  Object.assign(row(ws), { edition: 'monitor', custom_domain: 'harborbakery.example' }); T().presence_monitor_connections = [];
  const no = await admin('POST', `/admin/sites/${ws}/edition`, { edition: 'presence' });
  ok('5: …and when the old address can’t be put on file, nothing changes', no.status === 502 && row(ws).edition === 'monitor' && row(ws).custom_domain === 'harborbakery.example', J(no.body));
}
{
  // it was hosted here once, and its domain is still connected to that hosting
  const { cid, ws } = await world({ hosted: 'nf-old' });
  await typed(ws);
  out.hostSites.get('nf-old').custom_domain = 'www.harborbakery.example';
  const r = await move(cid);
  ok('5: a domain its own hosting here still answers to stays connected', r.status === 201 && row(ws).custom_domain === 'harborbakery.example' && !kept(ws), J({ r: r.body, domain: row(ws).custom_domain, rec: kept(ws) }));
}
{
  const { cid, ws } = await world({ hosted: 'nf-old' });
  await typed(ws);
  const r = await move(cid);
  ok('5: hosting left from before that knows no such domain: the address is the old website’s', r.status === 201 && row(ws).netlify_site_id === 'nf-old' && row(ws).custom_domain === null && kept(ws)?.domain === 'harborbakery.example', J({ r: r.body, domain: row(ws).custom_domain, rec: kept(ws) }));
}

// ═══ 6. The daily pointing check, and a website that lives on its own host ═══
{
  // each customer once got a hosted site by itself, so an old hosting id sits on many of these rows
  const { cid, ws } = await world({ hosted: 'nf-old' });
  await typed(ws);
  T().presence_plan_notices.push({ id: 'n1', client_id: cid, site_id: ws, kind: 'apex_drift', period: 'apex:2026-11', headline: 'Your domain isn’t pointing at your site', body: 'x', status: 'active' });
  const d = await pointing();
  ok('6: the client isn’t told their own website points at the wrong place (was: Action needed, once a month)', !wrongLetters().length && d.drifted === 0, J({ d, mails: out.mails }));
  ok('6: …and one told so before no longer sees it', !notice(cid).length, J(T().presence_plan_notices));
  Object.assign(row(ws), { edition: 'presence' });
  const h = await pointing();
  ok('6: a site hosted here whose domain points elsewhere is still told', h.drifted === 1 && wrongLetters().length === 1 && notice(cid).length === 1, J({ h, mails: out.mails }));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('FAILED:\n  ' + failed.join('\n  ')); Deno.exit(1); }
