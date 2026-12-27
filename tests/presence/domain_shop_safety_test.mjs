// ── Round eight: buying domains is safe before anyone switches it on ─────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/domain_shop_safety_test.mjs
// The sixth full review (Dec 13 2026) found, in the domain shop (builder item 519):
//   07 #1   while the studio holds a client's domain, nine newer domain routes weren't held: the
//           client's own sign-in could buy, renew or move a domain on the studio's Name.com account
//   L13 #2  Renew had no "only once" key, a paid move-in was saved unchecked, and the price route
//           showed the studio's mark-up to a client
//   L08 #4  renew and move-in sent no "only once" key and had no time limit
//   06 #9   no price ceiling for a client, a price that couldn't be read was $0, and a failed save
//           left a paid domain unrecorded
// Drives the real router (index.ts) and routes/domain_shop.ts on the in-memory PostgREST, against
// a stand-in for Name.com that counts every order. Nothing is bought anywhere.
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.set('SITE_URL', 'https://app.test');
for (const k of ['NAMECOM_API', 'HOSTING_DOMAIN', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'RESEND_API_KEY', 'OPS_ALERT_EMAIL', 'AGENCY_SITE_ID']) Deno.env.delete(k);
Deno.env.set('NAMECOM_USERNAME', 'studio-test');
Deno.env.set('NAMECOM_TOKEN', 'tok-123');
import { installFakePostgrest } from './fake_pgrst.mjs';

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), STUDIO = uuid('b'), AGENCY = uuid('d'), CLIENT = uuid('c');
const U = { owner: uuid('1'), insider: uuid('4') };
const USERS = { 'jwt-owner': { id: U.owner, email: 'owner@bakery.example' }, 'jwt-insider': { id: U.insider, email: 'designer@studio.example' } };
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-owner': SITE, 'jwt-insider': SITE }, columns: true,   // builder item 822: a made-up column is refused
  unique: { presence_sales_templates: [{ cols: ['site_id', 'kind', 'name'], where: (r) => !r.deleted_at && /^__.*__$/.test(r.name) }] } });   // 0138: one row for each kept setting

// ── the outside world: Name.com, counting orders ──
const W = { orders: [], renewals: [], transfers: [], keys: [], calls: [], domains: new Map(), mode: 'ok', getMode: 'ok', priceMode: 'ok', mails: [] };
const reply = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
async function namecom(method, path, body, headers) {
  W.calls.push(`${method} ${path}`);
  if (path === '/core/v1/domains:checkAvailability') return reply({ results: body.domainNames.map((n) => W.priceMode === 'missing' ? { domainName: n, purchasable: true, premium: false } : { domainName: n, purchasable: true, premium: false, purchasePrice: 12.99, renewalPrice: 15.99 }) });
  if (path === '/core/v1/domains' && method === 'POST') {
    W.keys.push(headers['X-Idempotency-Key'] || null);
    if (W.mode === 'hang') { W.domains.set(body.domain.domainName, { domainName: body.domain.domainName, expireDate: '2027-12-06T00:00:00Z', renewalPrice: 15.99, nameservers: ['ns1.name.com'] }); throw new DOMException('The signal has been aborted', 'TimeoutError'); }
    W.orders.push(body.domain.domainName);
    W.domains.set(body.domain.domainName, { domainName: body.domain.domainName, expireDate: '2027-12-06T00:00:00Z', autorenewEnabled: true, privacyEnabled: true, locked: true, renewalPrice: 15.99, nameservers: ['ns1.name.com'], contacts: body.domain.contacts });
    return reply({ domain: W.domains.get(body.domain.domainName), order: 1001, totalPaid: 12.99 * (body.years || 1) });
  }
  if (path === '/core/v1/transfers' && method === 'POST') {
    W.keys.push(headers['X-Idempotency-Key'] || null);
    if (W.mode === 'hang') throw new DOMException('The signal has been aborted', 'TimeoutError');
    await new Promise((r) => setTimeout(r, 20));   // a moment at Name.com, so two presses overlap
    W.transfers.push(body.domainName);
    return reply({ order: 1003, totalPaid: 12.99, transfer: { domainName: body.domainName, status: 'pending' } });
  }
  if (/^\/core\/v1\/transfers\/[^/:]+:cancel$/.test(path)) return reply({});
  let m = path.match(/^\/core\/v1\/transfers\/([^/:]+)$/);
  if (m) return W.domains.has('transfer:' + m[1]) ? reply({ domainName: m[1], status: 'pending' }) : reply({ message: 'Not Found' }, 404);
  m = path.match(/^\/core\/v1\/domains\/([^/:?]+)(?::([a-zA-Z]+))?(\?.*)?$/);
  if (m) {
    const name = decodeURIComponent(m[1]), verb = m[2];
    if (verb === 'getPricing') return W.priceMode === 'missing' ? reply({ premium: false }) : reply({ premium: false, purchasePrice: 12.99, renewalPrice: 15.99, transferPrice: 12.99 });
    const d = W.domains.get(name);
    if (!verb && method === 'GET') { if (W.getWait) await W.getWait(); if (W.getMode === 'fail') return reply({ message: 'busy' }, 503); return d ? reply(d) : reply({ message: 'Not Found' }, 404); }
    if (!d) return reply({ message: 'Not Found' }, 404);
    if (verb === 'renew') {
      W.keys.push(headers['X-Idempotency-Key'] || null);
      await new Promise((r) => setTimeout(r, 20));   // a moment at Name.com, so two presses overlap
      W.renewals.push(name);
      const e = new Date(d.expireDate); e.setUTCFullYear(e.getUTCFullYear() + (body.years || 1)); d.expireDate = e.toISOString();
      return reply({ domain: d, order: 1002, totalPaid: 15.99 * (body.years || 1) });
    }
    if (verb === 'getAuthCode') return reply({ authCode: 'AUTH-123' });
    if (!verb && method === 'PATCH') return reply(d);
  }
  if (/\/records/.test(path)) return method === 'GET' ? reply({ records: [] }) : reply({ id: 9, ...body });
  if (/urlforwarding/.test(path)) return reply({ urlForwarding: [] });
  return reply({ message: 'unhandled ' + path }, 400);
}
const inner = globalThis.fetch;
W.signals = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  let body = null; try { body = init.body ? JSON.parse(String(init.body)) : null; } catch { body = null; }
  if (u.hostname === 'api.dev.name.com' || u.hostname === 'api.name.com') { W.signals.push(init.signal || null); return namecom(method, u.pathname + u.search, body || {}, init.headers || {}); }
  if (u.hostname === 'api.resend.com') { W.mails.push({ to: body.to, subject: body.subject }); return reply({ id: 'm1' }); }
  if (u.hostname === 'api.netlify.com') return reply({ id: 'nf1', name: 'presence-site', default_domain: 'presence-site.netlify.app', custom_domain: body?.custom_domain ?? null, domain_aliases: body?.domain_aliases ?? [], state: 'current' });
  if (u.hostname === 'cloudflare-dns.com' || u.hostname === 'dns.google') return reply({ Status: 0, Answer: [] });
  if (u.hostname === 'rdap.org' || u.hostname.endsWith('rdap.verisign.com')) return reply({}, 404);
  if (u.hostname !== 'stub.local' && u.hostname !== 'db.test') return reply('<h1>page</h1>');
  return inner(url, init);
};

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const S = await import('../../supabase/functions/presence/routes/domain_shop.ts');
const H = await import('../../supabase/functions/presence/lib/studio_holds.ts');
const NC = await import('../../supabase/functions/presence/lib/registrar_namecom.ts');

const siteRow = () => ({ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', custom_domain: null, netlify_site_id: 'nf1', last_published_at: '2026-11-01T00:00:00Z', template_slug: 'restaurant-classic', template_version: '1.0.0' });
const seed = () => db.reset({
  presence_sites: [siteRow(), { id: STUDIO, client_id: uuid('e'), status: 'live', edition: 'presence' }],
  presence_service_links: [{ agency_site_id: STUDIO, customer_site_id: SITE, customer_client_id: CLIENT, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
  presence_entitlements: [{ client_id: CLIENT, product: 'presence', plan: 'presence', status: 'active' }],
  clients: [{ id: CLIENT, email: 'owner@bakery.example', tenant_id: 'tenant-1', name: 'Bakery' }],
  presence_agencies: [{ id: AGENCY, name: 'Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} }],
  presence_agency_members: [{ id: uuid('6'), agency_id: AGENCY, email: 'designer@studio.example', user_id: U.insider, role: 'designer', status: 'active' }],
  presence_agency_clients: [{ site_id: SITE, agency_id: AGENCY, status: 'active', client_runs_site: false }],
  presence_sales_templates: [], presence_change_events: [], presence_plan_notices: [], presence_customer_costs: [],
});
seed();
const reset = () => { W.orders = []; W.renewals = []; W.transfers = []; W.keys = []; W.calls = []; W.domains = new Map(); W.mode = 'ok'; W.getMode = 'ok'; W.priceMode = 'ok'; W.signals = []; W.getWait = null; seed(); };
const T = () => db.tables;
const siteNow = () => (T().presence_sites || []).find((x) => x.id === SITE) || {};
const notes = () => { const row = (T().presence_sales_templates || []).find((r) => r.site_id === SITE && r.name === '__domain_notes__'); return row ? JSON.parse(row.body) : null; };
const reg = () => { const row = (T().presence_sales_templates || []).filter((r) => r.site_id === SITE && r.name === '__domain_registration__').pop(); return row ? JSON.parse(row.body) : null; };
const OWNER = { firstName: 'Pat', lastName: 'Lee', companyName: 'Bakery', address1: '12 Example Street', city: 'Testville', state: 'CA', zip: '90001', email: 'pat@bakery.example', phone: '(555) 123-4567' };
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (p) => { const r = await p; return { status: r.status, body: await r.json().catch(() => null) }; };
const studioWho = { kind: 'client', userId: U.insider, email: 'designer@studio.example', requestId: 't', scope: { site_id: SITE, name: 'Bakery' } };
const clientWho = { kind: 'client', userId: U.owner, email: 'owner@bakery.example', requestId: 't' };
const buy = (b, who = studioWho) => res(S.handleShopBuy(req('POST', '/domains/shop/buy', b), siteRow(), who, {}));

// ═══ 1. 07 #1: every domain route that changes something is the studio's while it holds the domain ═══
{
  ok('reading the shop, the domain and its records is never held', [['GET', '/domains/shop'], ['GET', '/domains/shop/mine'], ['GET', '/domains/shop/price'], ['GET', '/foundations/records']].every(([m, r]) => H.heldPowerOf(r, m) === null));
}

/* ── the real index.ts, with std's serve() handed a fake listener: no socket opens ── */
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
await import('../../supabase/functions/presence/index.ts');
const { forgetWhoAsks } = await import('../../supabase/functions/_shared/auth.ts');
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => resolve(await r) }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
async function call(jwt, method, route, body) {
  forgetWhoAsks();
  const r = await send(new Request(`http://stub.local/functions/v1/presence${route}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt }, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: r.status, json };
}
{
  reset();
  const asks = [['POST', '/domains/shop/buy', { domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299 }], ['POST', '/domains/shop/renew', { years: 1 }], ['POST', '/domains/shop/transfer', { domain: 'old-bakery.com', auth_code: 'X' }], ['POST', '/domains/shop/auth-code', {}], ['POST', '/domains/shop/nameservers', { nameservers: ['a.example.com', 'b.example.com'] }], ['POST', '/domains/shop/settings', { locked: false }], ['POST', '/foundations/records', { action: 'add', record: { type: 'TXT', name: '@', value: 'x' } }]];
  const out = [];
  for (const [m, r, b] of asks) out.push([r, await call('jwt-owner', m, r, b)]);
  ok('the client\'s own sign-in, switched off: buy, renew, move in, the code, nameservers, the lock and records are each refused', out.every(([, x]) => x.status === 403 && x.json?.error === 'studio_holds' && x.json?.power === 'domain'), out.map(([r, x]) => `${r} ${x.status} ${x.json?.error}`).join(' | '));
  ok('…and Name.com was never asked anything', W.calls.length === 0, W.calls.join(', '));
  // the coordinator's review of PR 697: the real router, walked with every domain route it names
  // (tests/presence/router_samples.mjs, the designer suite's sampler) and every way of changing one.
  // Each answers "held" or has no such route; none reaches its handler. A route added later is walked too.
  const { routerSamples } = await import('./router_samples.mjs');
  // Builder item 680 (round nine): the people routes too, the other power a studio holds by address
  const domainRoutes = routerSamples('const stop = await clientHoldStop(').filter((p) => /^\/(domains|foundations\/(domain|records)|dns|hosting|portal\/members)/.test(p));
  const peopleRoutes = domainRoutes.filter((p) => p.startsWith('/portal/members'));
  // a real seat under the sampler's id, an editor: removing a Co-owner (or nobody) is the client's
  // own call by design (item 438), so the walk asks about a seat the studio holds
  T().presence_site_members = [...(T().presence_site_members || []), { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', site_id: SITE, email: 'helper@studio.example', role: 'editor', status: 'active' }];
  const reached = [];
  for (const p of domainRoutes) for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const x = await call('jwt-owner', m, p, {});
    const held = x.status === 403 && x.json?.error === 'studio_holds';
    const noRoute = (x.status === 404 && /^(No route|No such page)/.test(String(x.json?.message || ''))) || x.status === 405;   // the router's own "no such route" answers
    if (!held && !noRoute) reached.push(`${m} ${p} ${x.status} ${x.json?.error || ''}`);
  }
  ok(`walking the real router: every domain and people route (${domainRoutes.length} sampled, ${peopleRoutes.length} of them people, 4 ways each) is held from the client or isn't there`, domainRoutes.length >= 15 && peopleRoutes.length >= 3 && reached.length === 0 && W.calls.length === 0, reached.slice(0, 8).join(' | '));
}

// ═══ 2. 06 #9: buy — the price seen, a price that can be read, the client's limit ═══
{
  reset();
  const none = await buy({ domain: 'bakery-fresh.com', owner: OWNER });
  ok('buy with no price seen is refused, nothing bought', none.status === 422 && none.body?.error === 'price_needed' && W.orders.length === 0, JSON.stringify(none.body));
  W.priceMode = 'missing';
  const blind = await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 0 });
  ok('a price Name.com didn\'t give is not $0: refused, nothing bought', blind.status === 502 && W.orders.length === 0, JSON.stringify(blind.body));
  W.priceMode = 'ok';
  T().presence_agency_clients[0].client_runs_site = true;   // the studio lets this client run the site
  const dear = await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299, years: 5 }, clientWho);
  ok('a client\'s order over the studio\'s limit ($60 unless it sets its own) asks the studio, nothing bought', dear.status === 403 && dear.body?.error === 'ask_studio' && dear.body?.limit_cents === 6000 && W.orders.length === 0, JSON.stringify(dear.body));
  const fine = await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299, years: 1 }, clientWho);
  ok('under the limit the client buys', fine.status === 200 && W.orders.length === 1, JSON.stringify(fine.body));
  const notice = (T().presence_plan_notices || []).find((n) => n.kind === 'domain_spend');
  ok('…and the studio is told on its Needs you: who, what, and from its account', !!notice && /owner@bakery\.example bought bakery-fresh\.com on your Name\.com account/.test(notice.headline) && /\$12\.99 from your Name\.com account/.test(notice.body), JSON.stringify(notice));
  const { noticeHrefFor } = await import('../../supabase/functions/presence/routes/workspace.ts');
  ok('…on the studio\'s own site (never the client\'s portal), opening that client\'s Domain card', notice?.site_id === STUDIO && noticeHrefFor(notice) === `/presence.html?client=${SITE}#domain`, `${notice?.site_id} ${notice && noticeHrefFor(notice)}`);
  ok('…in the sandbox nothing is kept as a cost (nothing was charged)', !(T().presence_customer_costs || []).length);
  ok('the key sent for a purchase is the site and the domain', W.keys[0] === `${SITE}:bakery-fresh.com`);
}

// ═══ 3. 06 #9 / L13 #2: a paid domain is never unknown here ═══
{
  reset();
  // the save after Name.com took the money fails every time: the order written first is still there
  const real = globalThis.fetch;
  let afterOrder = false;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), method = (init.method || 'GET').toUpperCase();
    if (u.startsWith('https://api.dev.name.com/') && new URL(u).pathname === '/core/v1/domains' && method === 'POST') afterOrder = true;
    if (afterOrder && u.includes('/rest/v1/presence_sales_templates') && method !== 'GET') return new Response(JSON.stringify({ message: 'boom' }), { status: 500 });
    return real(url, init);
  };
  const b = await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299 });
  globalThis.fetch = real;
  ok('bought, but every save after it failed: the order written before paying is still on the site', b.status === 200 && W.orders.length === 1 && reg()?.domain === 'bakery-fresh.com' && reg()?.status === 'ordering', JSON.stringify(reg()));
  ok('…the answer says it wasn\'t recorded, and a second purchase is refused', b.body?.data?.recorded === false && (await buy({ domain: 'bakery-other.com', owner: OWNER, expect_cents: 1299 })).body?.error === 'has_domain' && W.orders.length === 1);
  const mine = await res(S.handleShopMine(siteRow(), studioWho, {}));
  ok('the Domain card settles it from Name.com: kept as bought', mine.body?.data?.registered === true && mine.body?.data?.status === 'active' && reg()?.status === 'active', JSON.stringify(mine.body));

  // no answer at all from Name.com (it ran out of time) after it took the order
  reset();
  W.mode = 'hang';
  const lost = await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299 });
  ok('Name.com doesn\'t answer in time: "we couldn\'t tell", never "not bought"', lost.status === 502 && lost.body?.error === 'unsure' && /couldn’t tell/.test(lost.body?.message || ''), JSON.stringify(lost.body));
  W.mode = 'ok';
  ok('…the order stays written down and nothing more is bought meanwhile', reg()?.status === 'ordering' && (await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299 })).body?.error === 'has_domain' && W.orders.length === 0);
  const settle = await res(S.handleShopMine(siteRow(), studioWho, {}));
  ok('…and the Domain card finds it at Name.com and keeps it as bought', settle.body?.data?.status === 'active' && reg()?.status === 'active');
  // builder item 822: the row's save named a column it never had, so none of this was kept
  const kept = siteNow(), says = notes();
  ok('822: settled late, the site keeps its company, the day it runs out and its DNS host', kept.domain_registrar === 'Name.com' && !!kept.domain_expires_at && kept.domain_dns_host === 'Name.com', JSON.stringify([kept.domain_registrar, kept.domain_expires_at, kept.domain_dns_host]));
  ok('822: …and its notes say whether it renews by itself, who said so and when', ['yes', 'no'].includes(says?.renews) && /^\d{4}-\d{2}-\d{2}$/.test(String(says?.renews_confirmed_at)) && !!says?.updated_by && !!says?.updated_at, JSON.stringify(says));
  // the coordinator's review of PR 697: settled late, it does what the buy would have done
  reset();
  T().presence_agency_clients[0].client_runs_site = true;
  W.mode = 'hang';
  await buy({ domain: 'bakery-late.com', owner: OWNER, expect_cents: 1299 }, clientWho);
  W.mode = 'ok';
  await res(S.handleShopMine(siteRow(), studioWho, {}));
  const late = (T().presence_plan_notices || []).find((n) => n.kind === 'domain_spend');
  ok('a client\'s order settled late still puts its line on the studio\'s Needs you, naming who placed it', !!late && late.site_id === STUDIO && /owner@bakery\.example bought bakery-late\.com/.test(late.headline), JSON.stringify(late));
  ok('…and the domain is connected to the site, as the buy asked', (T().presence_sites || []).find((x) => x.id === SITE)?.custom_domain === 'bakery-late.com', JSON.stringify((T().presence_sites || []).find((x) => x.id === SITE)));
  // the review of PR 697, second look: two Domain cards opened at the same moment both read the order
  // before either settles it; a real order is billed once and put on Needs you once
  reset();
  T().presence_agency_clients[0].client_runs_site = true;
  Deno.env.set('NAMECOM_API', 'https://api.name.com');
  W.mode = 'hang';
  await buy({ domain: 'bakery-twice.com', owner: OWNER, expect_cents: 1299 }, clientWho);
  W.mode = 'ok';
  for (const r of T().presence_sales_templates) if (r.name === '__domain_registration__') r.updated_at = '2026-12-01T00:00:00.000Z';   // saved a while ago
  let asked = 0, letThrough;
  const bothAsked = new Promise((r) => { letThrough = r; });
  W.getWait = async () => { if (++asked === 2) letThrough(); await bothAsked; };
  const [one, two] = await Promise.all([res(S.handleShopMine(siteRow(), studioWho, {})), res(S.handleShopMine(siteRow(), studioWho, {}))]);
  W.getWait = null;
  Deno.env.delete('NAMECOM_API');
  const billed = (T().presence_customer_costs || []).filter((c) => /bakery-twice\.com/.test(c.label || ''));
  const told = (T().presence_plan_notices || []).filter((n) => n.kind === 'domain_spend');
  ok('two Domain cards opened at once settle a late order once: one cost to bill, one line on Needs you', billed.length === 1 && told.length === 1 && one.body?.data?.status === 'active' && two.body?.data?.status === 'active' && reg()?.status === 'active', `costs=${billed.length} notices=${told.length} ${one.body?.data?.status}/${two.body?.data?.status}`);
  // a site no studio looks after, and a caller on no studio's team: nothing is bought on the account
  reset();
  T().presence_service_links = [];
  const orphan = await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299 }, clientWho);
  ok('a former client, with no studio looking after the site, can\'t buy on the studio\'s account', orphan.status === 403 && orphan.body?.error === 'no_studio' && W.orders.length === 0, JSON.stringify(orphan.body));
  const own = await buy({ domain: 'studio-own.com', owner: OWNER, expect_cents: 1299 }, { kind: 'client', userId: U.insider, email: 'designer@studio.example', requestId: 't' });
  ok('…while someone on a studio\'s team, on a site of its own, still can', own.status === 200 && W.orders.includes('studio-own.com'), JSON.stringify(own.body));
}

// ═══ 4. L13 #2, L08 #4: renew — one press is one renewal ═══
{
  reset();
  await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299 });
  const renew = (b, who = studioWho) => res(S.handleShopRenew(req('POST', '/domains/shop/renew', b), siteRow(), who, {}));
  const bare = await renew({ years: 1 });
  ok('renew with no date or price seen: refused, nothing renewed', bare.status === 422 && W.renewals.length === 0, JSON.stringify(bare.body));
  const seen = { years: 1, expect_expires_at: '2027-12-06T00:00:00Z', expect_cents: 1599 };
  const [a, b] = await Promise.all([renew(seen), renew(seen)]);
  ok('two presses at once: one renewal at Name.com', W.renewals.length === 1 && [a.status, b.status].sort().join() === '200,409', `${a.status} ${JSON.stringify(a.body?.error)} / ${b.status} ${JSON.stringify(b.body?.error)} renewals=${W.renewals.length}`);
  const again = await renew(seen);
  ok('a retry from the same page (the date it showed is gone): "renewed already", nothing charged', again.status === 409 && again.body?.error === 'already_renewed' && /December 6, 2028/.test(again.body?.message || '') && W.renewals.length === 1, JSON.stringify(again.body));
  ok('the renewal carried an "only once" key: the site, the domain and the date it was pressed against', W.keys.includes(`renew:${SITE}:bakery-fresh.com:2027-12-06`), JSON.stringify(W.keys));
  const moved = await renew({ years: 1, expect_expires_at: '2028-12-06T00:00:00Z', expect_cents: 999 });
  ok('a renewal price that changed since it was shown stops it', moved.status === 409 && moved.body?.error === 'price_changed' && W.renewals.length === 1);
  T().presence_agency_clients[0].client_runs_site = true;
  const dear = await renew({ years: 5, expect_expires_at: '2028-12-06T00:00:00Z', expect_cents: 1599 }, clientWho);
  ok('a client renewing over the studio\'s limit asks the studio', dear.status === 403 && dear.body?.error === 'ask_studio' && W.renewals.length === 1);
  W.getMode = 'fail';
  const blind = await renew({ years: 1, expect_expires_at: '2028-12-06T00:00:00Z', expect_cents: 1599 });
  W.getMode = 'ok';
  ok('the domain can\'t be read at Name.com: nothing renewed', blind.status === 502 && W.renewals.length === 1);
  // the review of PR 697, second look: a claim that couldn't be saved holds nothing, so nothing is renewed
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => String(url).includes('/rest/v1/presence_sales_templates') && (init.method || 'GET').toUpperCase() === 'PATCH' ? new Response(JSON.stringify({ message: 'boom' }), { status: 500 }) : real(url, init);
  const unsaved = await renew({ years: 1, expect_expires_at: '2028-12-06T00:00:00Z', expect_cents: 1599 });
  globalThis.fetch = real;
  ok('a renewal whose claim couldn\'t be saved isn\'t sent to Name.com', unsaved.status === 503 && unsaved.body?.error === 'not_started' && W.renewals.length === 1, `${unsaved.status} ${JSON.stringify(unsaved.body?.error)} renewals=${W.renewals.length}`);
}

// ═══ builder item 822: two saves, each on its own, and neither undoes the purchase ═══
{
  const quiet = async (fn) => { const e = console.error; const said = []; console.error = (...a) => said.push(a.join(' ')); try { return [await fn(), said]; } finally { console.error = e; } };
  const failing = async (when, fn) => { const real = globalThis.fetch; globalThis.fetch = async (url, init = {}) => when(String(url), (init.method || 'GET').toUpperCase(), String(init.body || '')) ? new Response(JSON.stringify({ message: 'boom' }), { status: 500 }) : real(url, init); try { return await fn(); } finally { globalThis.fetch = real; } };
  const theRow = (u, m, b) => m === 'PATCH' && u.includes('/rest/v1/presence_sites') && b.includes('domain_registrar');
  const theNotes = (u, m, b) => m !== 'GET' && u.includes('/rest/v1/presence_sales_templates') && (b.includes('__domain_notes__') || b.includes('renews_confirmed_at'));

  reset();
  const [a, saidA] = await quiet(() => failing(theRow, () => buy({ domain: 'bakery-row.com', owner: OWNER, expect_cents: 1299 })));
  ok('822: the website’s row doesn’t save: the domain is still bought, and kept as bought', a.status === 200 && a.body?.data?.bought === true && reg()?.status === 'active' && W.orders.length === 1, JSON.stringify([a.status, a.body?.error, reg()?.status]));
  ok('822: …and its notes still say it renews by itself, with who and when', notes()?.renews === 'yes' && notes()?.updated_by === 'designer@studio.example' && /^\d{4}-\d{2}-\d{2}$/.test(String(notes()?.renews_confirmed_at)), JSON.stringify(notes()));
  ok('822: …and the log says what didn’t save', saidA.some((x) => x.startsWith('[domain-shop]') && /row answered 500/.test(x)), JSON.stringify(saidA));

  reset();
  const [b, saidB] = await quiet(() => failing(theNotes, () => buy({ domain: 'bakery-notes.com', owner: OWNER, expect_cents: 1299 })));
  ok('822: the notes don’t save: the domain is still bought, and kept as bought', b.status === 200 && b.body?.data?.bought === true && reg()?.status === 'active', JSON.stringify([b.status, b.body?.error, reg()?.status]));
  ok('822: …and the website’s row still has its company, date and DNS host', siteNow().domain_registrar === 'Name.com' && !!siteNow().domain_expires_at && siteNow().domain_dns_host === 'Name.com', JSON.stringify(siteNow()));
  ok('822: …and the log says that too', saidB.some((x) => x.startsWith('[domain-shop]') && /notes/.test(x)), JSON.stringify(saidB));

  // what the studio wrote in the notes itself stays: only the answer about renewing changes
  const row = (T().presence_sales_templates || []).find((r) => r.name === '__domain_notes__');
  if (row) row.body = JSON.stringify({ account: 'The studio’s Name.com', renews: 'yes', renews_confirmed_at: '2026-12-01', note: 'Ask Pat before moving it.' });
  else T().presence_sales_templates.push({ id: 'n-1', site_id: SITE, kind: 'proposal', name: '__domain_notes__', body: JSON.stringify({ account: 'The studio’s Name.com', renews: 'yes', renews_confirmed_at: '2026-12-01', note: 'Ask Pat before moving it.' }), updated_at: '2026-12-01T00:00:00.000Z' });
  await res(S.handleShopSettings(req('POST', '/x', { autorenew: false }), siteRow(), studioWho, {}));
  ok('822: auto-renew off changes that one answer and leaves the rest of the notes', notes()?.renews === 'no' && notes()?.account === 'The studio’s Name.com' && notes()?.note === 'Ask Pat before moving it.', JSON.stringify(notes()));
}

// ═══ 5. L13 #2, L08 #4: move a domain in ═══
{
  reset();
  const tr = (b, who = studioWho) => res(S.handleShopTransfer(req('POST', '/domains/shop/transfer', b), siteRow(), who, {}));
  W.priceMode = 'missing';
  const blind = await tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' });
  ok('the move\'s price can\'t be read: nothing starts', blind.status === 502 && W.transfers.length === 0);
  W.priceMode = 'ok';
  const t = await tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' });
  const k1 = W.keys.find((k) => k?.startsWith(`transfer:${SITE}:old-bakery.com:`));
  ok('a move-in carries an "only once" key', t.status === 200 && !!k1, JSON.stringify(W.keys));
  // the coordinator's review of PR 697: a move started again with a new code gets a key of its own
  await res(S.handleShopTransferCancel(siteRow(), studioWho, {}));
  W.keys = [];
  await tr({ domain: 'old-bakery.com', auth_code: 'CODE-2' });
  const k2 = W.keys.find((k) => k?.startsWith(`transfer:${SITE}:old-bakery.com:`));
  ok('…and a move started again with a new code has a new one, so it can start', !!k2 && k2 !== k1, JSON.stringify([k1, k2]));
  reset();
  W.mode = 'hang';
  const lost = await tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' });
  W.mode = 'ok';
  ok('Name.com doesn\'t answer: "we couldn\'t tell", and the move stays written down, so it isn\'t paid for twice', lost.body?.error === 'unsure' && reg()?.status === 'transfer_in' && (await tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' })).body?.error === 'has_domain', JSON.stringify(lost.body));
}

// ═══ 5b. builder item 683 (F57): one order at a time, whoever presses ═══
{
  const tr = (b, who = studioWho) => res(S.handleShopTransfer(req('POST', '/domains/shop/transfer', b), siteRow(), who, {}));
  const both = (r) => r.map((x) => x.status).sort().join();
  // two people at once: on a site that never kept a domain, and on one whose last move was stopped (its row is there, empty)
  for (const [what, before] of [['never kept one', async () => {}], ['a move was stopped before', async () => { await tr({ domain: 'first-try.com', auth_code: 'CODE-0' }); await res(S.handleShopTransferCancel(siteRow(), studioWho, {})); }]]) {
    reset(); T().presence_agency_clients[0].client_runs_site = true;
    await before(); W.transfers = []; W.keys = [];
    const r = await Promise.all([tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' }), tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' }, clientWho)]);
    const no = r.find((x) => x.status === 409);
    ok(`two people press Move it here in the same moment (${what}): one order at Name.com`, both(r) === '200,409' && W.transfers.length === 1 && W.keys.length === 1, `${JSON.stringify(r.map((x) => [x.status, x.body?.error]))} orders ${W.transfers}`);
    ok('…the other is told that it is already on its way', no?.body?.error === 'has_domain' && /^old-bakery\.com is already on its way here\. Look at the Domain card/.test(no?.body?.message || ''), JSON.stringify(no?.body));
    ok('…and the site holds the one that was paid for, with its order', reg()?.domain === 'old-bakery.com' && reg()?.status === 'transfer_in' && reg()?.order === 1003, JSON.stringify(reg()));
  }
  reset();
  const two = await Promise.all([tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' }), tr({ domain: 'other-bakery.com', auth_code: 'CODE-2' })]);
  ok('two different domains at once: one is moved, and it is the one the site holds', both(two) === '200,409' && W.transfers.length === 1 && reg()?.domain === W.transfers[0], `${W.transfers} ${reg()?.domain}`);
  reset();
  const bought = await Promise.all([buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299 }), buy({ domain: 'bakery-other.com', owner: OWNER, expect_cents: 1299 })]);
  ok('two different domains bought at once: one is bought, and it is the one the site holds', both(bought) === '200,409' && W.orders.length === 1 && reg()?.domain === W.orders[0] && reg()?.status === 'active', `${W.orders} ${JSON.stringify(reg())}`);
  // the turn is taken from what is kept, so a first look that failed never writes over a domain that is here
  for (const [what, press] of [['a move', () => tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' })], ['a purchase', () => buy({ domain: 'bakery-other.com', owner: OWNER, expect_cents: 1299 })]]) {
    reset(); await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299 }); W.orders = [];
    const real = globalThis.fetch; let first = true;
    globalThis.fetch = (url, init = {}) => { const u = decodeURIComponent(String(url)); if (first && (init.method || 'GET') === 'GET' && u.includes('__domain_registration__')) { first = false; return Promise.resolve(reply({ message: 'boom' }, 500)); } return real(url, init); };
    const r = await press(); globalThis.fetch = real;
    ok(`${what} whose first look at what is kept here failed: refused, and the domain that is here stays`, r.status === 409 && r.body?.error === 'has_domain' && W.transfers.length + W.orders.length === 0 && reg()?.domain === 'bakery-fresh.com', `${r.status} ${JSON.stringify(r.body)} ${reg()?.domain}`);
  }
  // a turn that couldn't be written down holds nothing
  reset();
  const real = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => (String(url).includes('/rest/v1/presence_sales_templates') && (init.method || 'GET') !== 'GET' ? Promise.resolve(reply({ message: 'boom' }, 500)) : real(url, init));
  const unsaved = await tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' }); globalThis.fetch = real;
  ok('a move that couldn\'t be written down isn\'t sent to Name.com', unsaved.status === 503 && unsaved.body?.error === 'not_started' && W.transfers.length === 0, JSON.stringify(unsaved.body));
  // refused by Name.com: the turn is let go, so the next press can start
  reset(); const inner2 = globalThis.fetch; let refuse = true;
  globalThis.fetch = (url, init = {}) => { if (refuse && new URL(String(url)).pathname === '/core/v1/transfers' && init.method === 'POST') { refuse = false; return Promise.resolve(reply({ message: 'Invalid auth code' }, 400)); } return inner2(url, init); };
  const wrong = await tr({ domain: 'old-bakery.com', auth_code: 'WRONG' }), right = await tr({ domain: 'old-bakery.com', auth_code: 'CODE-1' }); globalThis.fetch = inner2;
  ok('a move Name.com refused lets go of its turn, and the next one starts', wrong.status === 502 && right.status === 200 && W.transfers.length === 1 && reg()?.domain === 'old-bakery.com', `${wrong.status} ${right.status}`);
}

// ═══ 6. L13 #2: the studio's price on top stays the studio's ═══
{
  reset();
  await res(S.handleShopPrice(req('PUT', '/domains/shop/price', { markup_cents: 500 }), 'PUT', siteRow(), studioWho, {}));
  const theirs = await res(S.handleShopPrice(req('GET', '/domains/shop/price'), 'GET', siteRow(), clientWho, {}));
  const ours = await res(S.handleShopPrice(req('GET', '/domains/shop/price'), 'GET', siteRow(), studioWho, {}));
  ok('a client asking for the price is told only whether the shop is set up, never the mark-up', theirs.status === 200 && theirs.body?.data?.set_up === true && theirs.body?.data?.markup_cents === undefined, JSON.stringify(theirs.body));
  ok('…the studio sees its mark-up and its limit for clients', ours.body?.data?.markup_cents === 500 && ours.body?.data?.client_limit_cents === 6000, JSON.stringify(ours.body));
  const lim = await res(S.handleShopPrice(req('PUT', '/domains/shop/price', { client_limit_cents: 2500 }), 'PUT', siteRow(), studioWho, {}));
  ok('the studio can set its own limit; the mark-up stays as it was', lim.status === 200 && lim.body?.data?.client_limit_cents === 2500 && lim.body?.data?.markup_cents === 500, JSON.stringify(lim.body));
  // builder item 1064: a price of $1,000 or more reads as the rest of the app writes one
  await res(S.handleShopPrice(req('PUT', '/domains/shop/price', { markup_cents: 100000 }), 'PUT', siteRow(), studioWho, {}));
  T().presence_agency_clients[0].client_runs_site = true;
  const says = []; for (const b of [{ expect_cents: 1299 }, { expect_cents: 101299, years: 5 }]) says.push((await buy({ domain: 'bakery-fresh.com', owner: OWNER, ...b }, clientWho)).body?.message || '');
  ok('a price of $1,000 or more has its comma: the price now, and what five years cost', says[0].includes('it is $1,012.99 a year now') && says[1].includes('for 5 years costs $5,064.95,') && says[1].includes('($25.00)') && !W.orders.length, JSON.stringify(says));
}

// ═══ 7. L08 #4: every call to Name.com has a time limit ═══
{
  reset();
  const r = await NC.ncCall('GET', '/core/v1/domains/x.com');
  const sig = W.signals[W.signals.length - 1];
  ok('a call to Name.com carries a time limit (an abort signal), so it can\'t wait for ever', sig instanceof AbortSignal && !sig.aborted, String(sig));
  ok('a call that ran out of time is "we can\'t tell", not "Name.com said no"', NC.ncRefused({ ok: false, status: 0 }) === false && NC.ncRefused({ ok: false, status: 503 }) === false && NC.ncRefused({ ok: false, status: 402 }) === true && r.status === 404);
}

// ═══ 8. a real purchase is kept as a cost paid for the customer ═══
{
  reset();
  Deno.env.set('NAMECOM_API', 'https://api.name.com');
  T().presence_agency_clients[0].client_runs_site = true;
  const b = await buy({ domain: 'bakery-fresh.com', owner: OWNER, expect_cents: 1299 }, clientWho);
  Deno.env.delete('NAMECOM_API');
  const cost = (T().presence_customer_costs || [])[0];
  ok('a real purchase is kept on the studio\'s costs for that customer, to bill', b.status === 200 && cost && cost.site_id === STUDIO && cost.customer_client_id === CLIENT && cost.amount_cents === 1299 && /Domain: bakery-fresh\.com, 1 year/.test(cost.label) && cost.bill === true, JSON.stringify(cost));
}

// ═══ 9. the money is spent, then one read fails: it is still theirs, the studio's cost is kept, and nobody reads an error ═══
// One read of the studio's time zone was enough: a paid domain answered with an error, unconnected and never billed.
{
  Deno.env.set('NAMECOM_API', 'https://api.name.com');
  const real = globalThis.fetch, log = console.error;
  const spent = () => W.orders.length + W.renewals.length + W.transfers.length;
  let from = 0, seen = null, refuse = '';
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if ((init.method || 'GET').toUpperCase() === 'GET' && u.pathname.startsWith('/rest/v1/') && spent() > from) {
      const what = u.pathname.split('/').pop() + '?' + (u.searchParams.get('name') || u.searchParams.get('select') || '');
      if (seen) seen.add(what);
      if (refuse && what === refuse) return reply({ message: 'busy' }, 503);
    }
    return real(url, init);
  };
  const costs = () => (T().presence_customer_costs || []).length;
  const presses = {
    'a bought domain': { before: async () => {}, press: () => buy({ domain: 'fresh-bakery.com', years: 1, owner: OWNER, expect_cents: 1299 }), good: (r) => r.body?.data?.bought === true && reg()?.status === 'active' },
    'a renewed domain': { before: () => buy({ domain: 'fresh-bakery.com', years: 1, owner: OWNER, expect_cents: 1299 }), press: () => res(S.handleShopRenew(req('POST', '/domains/shop/renew', { years: 1, expect_expires_at: '2027-12-06T00:00:00Z', expect_cents: 1599 }), siteRow(), studioWho, {})), good: (r) => r.body?.data?.ok === true },
    'a move that started': { before: async () => {}, press: () => res(S.handleShopTransfer(req('POST', '/domains/shop/transfer', { domain: 'old-bakery.com', auth_code: 'CODE-1' }), siteRow(), studioWho, {})), good: (r) => r.body?.data?.ok === true && reg()?.status === 'transfer_in' },
  };
  for (const [name, p] of Object.entries(presses)) {
    const run = async (lose, watch) => {
      reset(); refuse = ''; seen = null; await p.before();
      from = spent(); const had = costs(); refuse = lose; seen = watch; console.error = () => {};
      let r; try { r = await p.press(); } catch (e) { r = { status: 500, body: { thrown: String(e?.message || e).slice(0, 160) } }; }
      console.error = log; refuse = ''; seen = null;
      return { r, fine: r.status === 200 && p.good(r) && spent() === from + 1 && costs() === had + 1 };
    };
    const after = new Set(), all = await run('', after);
    ok(`${name}: every read answers, and the cost is kept to bill`, all.fine && after.size > 0, JSON.stringify([all.r, [...after]]));
    const lost = [];
    for (const what of after) { const one = await run(what, null); if (!one.fine) lost.push([what, one.r.status, one.r.body?.thrown || one.r.body?.error || '', costs()]); }
    ok(`${name}: whichever of the ${after.size} kinds of read after the payment fails, it is still theirs and billed`, lost.length === 0, JSON.stringify(lost));
  }
  globalThis.fetch = real; Deno.env.delete('NAMECOM_API');
}

const passed = results.filter(Boolean).length;
console.log(`\n════ DOMAIN SHOP SAFETY (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
