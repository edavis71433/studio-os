// ── Builder item 519: find and buy a domain, and everything after it, at Name.com ──
//   deno run --allow-read --allow-env --allow-net tests/presence/buy_domains_519_test.mjs
// Eric, Nov 30: "i want them to buy domains, look at records ect....everything you can do in
// namescheap." Drives routes/domain_shop.ts and the records screen (routes/dns_records.ts) on the
// in-memory PostgREST, against a stand-in for Name.com's sandbox built from its OpenAPI spec, and
// stand-ins for the host and DNS, so every outside call is seen. Nothing is bought anywhere.
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.set('SITE_URL', 'https://app.test');
Deno.env.delete('NAMECOM_USERNAME'); Deno.env.delete('NAMECOM_TOKEN'); Deno.env.delete('NAMECOM_API'); Deno.env.delete('HOSTING_DOMAIN');
Deno.env.delete('AWS_ACCESS_KEY_ID'); Deno.env.delete('AWS_SECRET_ACCESS_KEY');
import { installFakePostgrest } from './fake_pgrst.mjs';

const SITE = '51900000-0000-4000-8000-000000000001', SITE2 = '51900000-0000-4000-8000-000000000002', STUDIO = '51900000-0000-4000-8000-0000000000aa';
const users = { 'jwt-owner': { id: 'u1', email: 'owner@studio.test' } };
const db = installFakePostgrest({ users, columns: true });   // builder item 822: a column the website's row never had is refused here, as on the live app
// ── the outside world ──
const W = { nc: [], mails: [], netlify: [], domains: new Map(), records: new Map(), forwards: new Map(), transfers: new Map(), nextId: 1, payFail: false, transferStatus: 'pending', taken: new Set(['taken-bistro.com']), premium: new Set(['best.com']), keys: new Set(), seq: [], rrsets: [] };
const ok = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const AUTH = 'Basic ' + btoa('studio-test:tok-123');
function namecom(method, path, body, headers) {
  W.nc.push(`${method} ${path}`);
  if (headers.Authorization !== AUTH) return ok({ message: 'Unauthorized' }, 401);
  const price = (n) => W.taken.has(n) ? { domainName: n, purchasable: false } : W.premium.has(n) ? { domainName: n, purchasable: true, premium: true, purchasePrice: 2500, renewalPrice: 2500 } : { domainName: n, purchasable: true, premium: false, purchasePrice: 12.99, renewalPrice: 15.99 };
  if (path === '/core/v1/domains:checkAvailability') return ok({ results: body.domainNames.map(price) });
  if (path === '/core/v1/domains:search') return ok({ results: [`${body.keyword}.com`, `${body.keyword}.net`, 'taken-bistro.com', 'best.com'].map(price) });
  if (path === '/core/v1/domains' && method === 'POST') {
    if (W.payFail) return ok({ message: 'Payment failed' }, 402);
    const key = headers['X-Idempotency-Key'];
    const n = body.domain.domainName, years = body.years || 1;
    if (W.keys.has(key) && W.domains.has(n)) return ok({ message: 'idempotency key reused' }, 409);
    W.keys.add(key);
    const exp = new Date(Date.UTC(2027 + years - 1, 11, 6)).toISOString();
    W.domains.set(n, { domainName: n, expireDate: exp, autorenewEnabled: true, privacyEnabled: body.domain.privacyEnabled, locked: true, nameservers: ['ns1.name.com', 'ns2.name.com'], contacts: body.domain.contacts, renewalPrice: 15.99 });
    W.records.set(n, [{ id: W.nextId++, host: '', type: 'A', answer: '198.51.100.99', ttl: 300 }, { id: W.nextId++, host: 'www', type: 'CNAME', answer: 'parking.name.com', ttl: 300 }]);   // a parking page, as new domains come
    return ok({ domain: W.domains.get(n), order: 1001, totalPaid: 12.99 * years });
  }
  let m = path.match(/^\/core\/v1\/domains\/([^/:?]+)(?::([a-zA-Z]+))?(\?.*)?$/);
  if (m) {
    if (m[2] === 'getPricing') return ok({ premium: false, purchasePrice: 12.99, renewalPrice: 15.99, transferPrice: 12.99 });   // round eight: a move-in reads its price first
    const d = W.domains.get(decodeURIComponent(m[1]));
    if (!d) return ok({ message: 'Not Found' }, 404);
    const verb = m[2];
    if (!verb && method === 'GET') return ok(d);
    if (!verb && method === 'PATCH') { for (const k of ['autorenewEnabled', 'privacyEnabled', 'locked']) if (k in body) d[k] = body[k]; return ok(d); }
    if (verb === 'renew') { const e = new Date(d.expireDate); e.setUTCFullYear(e.getUTCFullYear() + (body.years || 1)); d.expireDate = e.toISOString(); return ok({ domain: d, order: 1002, totalPaid: 15.99 }); }
    if (verb === 'setContacts') { d.contacts = { ...d.contacts, ...body.contacts }; return ok(d); }
    if (verb === 'setNameservers') { d.nameservers = body.nameservers; return ok(d); }
    if (verb === 'getAuthCode') return ok({ authCode: 'AUTH-123' });
  }
  m = path.match(/^\/core\/v1\/domains\/([^/]+)\/records(?:\/(\d+))?(\?.*)?$/);
  if (m) {
    const list = W.records.get(decodeURIComponent(m[1])) || [];
    const id = m[2] ? Number(m[2]) : null;
    if (method === 'GET') return ok({ records: list });
    if (method === 'POST') { W.seq.push(`nc:${body.type} ${body.host}`); const r = { id: W.nextId++, ...body }; list.push(r); W.records.set(decodeURIComponent(m[1]), list); return ok(r); }
    const at = list.findIndex((r) => r.id === id);
    if (at < 0) return ok({ message: 'Not Found' }, 404);
    if (method === 'PUT') { list[at] = { id, ...body }; return ok(list[at]); }
    if (method === 'DELETE') { list.splice(at, 1); return ok(null, 204); }
  }
  m = path.match(/^\/core\/v1\/(?:urlforwarding\/([^/]+)(?:\/(\d+))?|domains\/([^/]+)\/url\/forwarding)$/);
  if (m) {
    const d = decodeURIComponent(m[1] || m[3]);
    const list = W.forwards.get(d) || [];
    if (method === 'GET') return ok({ urlForwarding: list });
    if (method === 'POST') { if (list.some((f) => f.host === body.host)) return ok({ message: 'exists' }, 409); const f = { id: W.nextId++, domainName: d, ...body }; list.push(f); W.forwards.set(d, list); return ok(f); }
    if (method === 'DELETE') { const at = list.findIndex((f) => f.id === Number(m[2])); if (at < 0) return ok({ message: 'Not Found' }, 404); list.splice(at, 1); return ok(null, 204); }
  }
  if (path === '/core/v1/transfers' && method === 'POST') { W.transfers.set(body.domainName, true); return ok({ order: 1003, totalPaid: 12.99, transfer: { domainName: body.domainName, status: 'pending' } }); }
  m = path.match(/^\/core\/v1\/transfers\/([^/:]+)(?::cancel)?$/);
  if (m) {
    const d = decodeURIComponent(m[1]);
    if (path.endsWith(':cancel')) { if (W.cancelFail) return ok({ message: 'Transfer cannot be canceled' }, 409); W.transfers.delete(d); return ok({}); }
    return ok({ domainName: d, status: W.transferStatus });
  }
  return ok({ message: 'unhandled ' + path }, 400);
}
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  let body = null; try { body = init.body ? JSON.parse(String(init.body)) : null; } catch { body = null; }
  if (u.hostname === 'api.dev.name.com') return namecom(method, u.pathname + u.search, body || {}, init.headers || {});
  if (u.hostname === 'api.name.com') { W.nc.push('PRODUCTION ' + u.pathname); return ok({ message: 'never in a test' }, 500); }
  if (u.hostname === 'api.resend.com') { W.mails.push({ to: body.to, subject: body.subject, html: body.html }); return ok({ id: 'm' + W.mails.length }); }
  if (u.hostname === 'api.netlify.com') {
    W.netlify.push(method + ' ' + u.pathname);
    if (method === 'PATCH' && Array.isArray(body?.domain_aliases)) W.seq.push(`netlify:aliases=${body.domain_aliases.join(',')}`);
    if (u.pathname.endsWith('/ssl')) return ok(method === 'POST' ? {} : { state: 'pending', domains: [] });
    return ok({ id: 'nf1', name: 'presence-site', default_domain: 'presence-site.netlify.app', custom_domain: body?.custom_domain ?? null, domain_aliases: body?.domain_aliases ?? [], state: 'current' });
  }
  // the studio's own zone for hosting names (builder item 550), only asked once HOSTING_DOMAIN is on
  if (u.hostname === 'route53.amazonaws.com') {
    const xml = (b, s = 200) => new Response(b, { status: s, headers: { 'Content-Type': 'text/xml' } });
    const raw = typeof init.body === 'string' ? init.body : '';
    if (u.pathname.endsWith('/hostedzonesbyname')) return xml(`<ListHostedZonesByNameResponse><HostedZones>${u.searchParams.get('dnsname') === 'sites.studio.example' ? '<HostedZone><Id>/hostedzone/ZHOST</Id><Name>sites.studio.example.</Name><ResourceRecordSetCount>2</ResourceRecordSetCount></HostedZone>' : ''}</HostedZones><IsTruncated>false</IsTruncated></ListHostedZonesByNameResponse>`);
    if (u.pathname.endsWith('/hostedzone/ZHOST/rrset') && method === 'GET') return xml(`<ListResourceRecordSetsResponse><ResourceRecordSets>${W.rrsets.map((s) => `<ResourceRecordSet><Name>${s.name}</Name><Type>${s.type}</Type><TTL>300</TTL><ResourceRecords>${s.values.map((v) => `<ResourceRecord><Value>${v}</Value></ResourceRecord>`).join('')}</ResourceRecords></ResourceRecordSet>`).join('')}</ResourceRecordSets><IsTruncated>false</IsTruncated></ListResourceRecordSetsResponse>`);
    if (u.pathname.endsWith('/hostedzone/ZHOST/rrset') && method === 'POST') {
      const action = /<Action>([^<]+)</.exec(raw)?.[1], name = /<Name>([^<]+)</.exec(raw)?.[1], type = /<Type>([^<]+)</.exec(raw)?.[1];
      const values = [...raw.matchAll(/<Value>([^<]*)<\/Value>/g)].map((x) => x[1]);
      W.seq.push(`r53:${action}:${type}:${name}`);
      W.rrsets = W.rrsets.filter((s) => !(s.name === name && s.type === type));
      if (action === 'UPSERT') W.rrsets.push({ name, type, values });
      return xml('<ChangeResourceRecordSetsResponse><ChangeInfo><Id>/change/C1</Id><Status>PENDING</Status></ChangeInfo></ChangeResourceRecordSetsResponse>');
    }
    return xml('<ErrorResponse><Error><Code>Unhandled</Code></Error></ErrorResponse>', 400);
  }
  if (u.hostname === 'cloudflare-dns.com' || u.hostname === 'dns.google') return ok({ Status: 0, Answer: [] });
  if (u.hostname === 'rdap.org' || u.hostname.endsWith('rdap.verisign.com')) return ok({}, 404);
  if (u.hostname !== 'stub.local' && !String(url).includes('/rest/v1/')) return ok('<h1>page</h1>');
  return inner(url, init);
};
const S = await import('../../supabase/functions/presence/routes/domain_shop.ts');
const R = await import('../../supabase/functions/presence/routes/dns_records.ts');
const NC = await import('../../supabase/functions/presence/lib/registrar_namecom.ts');

let pass = 0, fail = 0;
const check = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const cors = {};
const siteRow = (id) => ({ id, client_id: 'c-' + id.slice(-2), status: 'live', edition: 'presence', custom_domain: null, netlify_site_id: 'nf1', last_published_at: '2026-11-01T00:00:00Z' });
const studioWho = (id) => ({ kind: 'client', userId: 'u1', email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't', scope: { site_id: id, name: 'Maple Lawn Care' } });
const ownerWho = { kind: 'client', userId: 'u2', email: 'pat@maple.example', requestId: 't' };
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (p) => { const r = await p; return { status: r.status, body: await r.json().catch(() => null) }; };
const OWNER = { firstName: 'Pat', lastName: 'Lee', companyName: 'Maple Lawn Care', address1: '12 Example Street', city: 'Testville', state: 'CA', zip: '90001', email: 'pat@maple.example', phone: '(555) 123-4567' };
const T = () => db.tables;
// builder item 822: whether a domain renews by itself is in its notes, where the domain sheet keeps it, with who and when
const BUYER = 'owner@studio.test';
const notesOf = (id) => { const row = (T().presence_sales_templates || []).find((r) => r.site_id === id && r.name === '__domain_notes__'); return row ? JSON.parse(row.body) : null; };
const saidRenews = (id, want, by) => { const n = notesOf(id); return !!n && n.renews === want && /^\d{4}-\d{2}-\d{2}$/.test(String(n.renews_confirmed_at)) && n.updated_by === by && Number.isFinite(Date.parse(String(n.updated_at))); };
const reg = (id) => { const row = (T().presence_sales_templates || []).find((r) => r.site_id === id && r.name === '__domain_registration__'); return row ? JSON.parse(row.body) : null; };
const base = () => ({
  presence_sites: [{ ...siteRow(SITE) }, { ...siteRow(SITE2) }, { id: STUDIO, client_id: 'c-st', status: 'live', edition: 'presence' }],
  presence_service_links: [{ agency_site_id: STUDIO, customer_site_id: SITE, customer_client_id: 'c-01', status: 'active', created_at: '2026-11-01T00:00:00Z' }, { agency_site_id: STUDIO, customer_site_id: SITE2, customer_client_id: 'c-02', status: 'active', created_at: '2026-11-01T00:00:00Z' }],
  presence_sales_templates: [], presence_change_events: [], clients: [{ id: 'c-01', name: 'Maple Lawn Care', email: 'pat@maple.example' }],
});

// ═══ 1. pure: where calls go, the owner's details ═══
{
  check('the sandbox unless production is named exactly; nothing else is ever called', NC.namecomBase() === NC.NAMECOM_SANDBOX && (Deno.env.set('NAMECOM_API', 'https://evil.example'), NC.namecomBase() === NC.NAMECOM_SANDBOX) && (Deno.env.set('NAMECOM_API', 'https://api.name.com/'), NC.namecomBase() === NC.NAMECOM_PRODUCTION));
  Deno.env.delete('NAMECOM_API');
  check('a domain name is bare and plain; anything else is no name', NC.domainName('https://www.Maple-Lawn.com/about') === 'maple-lawn.com' && NC.domainName('not a name') === '' && NC.domainName('x') === '');
  check('a phone number becomes +1 and ten digits; an odd one is no number', NC.e164('(555) 123-4567') === '+15551234567' && NC.e164('+44 20 7946 0958') === '+442079460958' && NC.e164('12') === '');
  const o = NC.ownerContact({ firstName: 'Pat', email: 'not-an-email' });
  check('the owner’s missing details are named in words', o.missing.join(',') === 'last name,street address,town or city,state,ZIP code,email,phone number' && o.contact.country === 'US');
  check('a price in dollars is whole cents', NC.centsOf(12.99) === 1299 && NC.centsOf('x') === null);
}

// ═══ 2. off until the studio's Name.com account is set up ═══
db.reset(base());
{
  const s = await res(S.handleShopSearch(req('GET', '/domains/shop?q=maple'), siteRow(SITE), studioWho(SITE), cors));
  const b = await res(S.handleShopBuy(req('POST', '/domains/shop/buy', { domain: 'maple-lawn.com', owner: OWNER }), siteRow(SITE), studioWho(SITE), cors));
  const m = await res(S.handleShopMine(siteRow(SITE), studioWho(SITE), cors));
  check('not set up: search and buy say the studio sets it up first, and Name.com is never called', s.status === 503 && b.status === 503 && /Name\.com account first/.test(b.body.message) && W.nc.length === 0);
  check('…and the Domain card is told so', m.body.data.registered === false && m.body.data.set_up === false);
}
Deno.env.set('NAMECOM_USERNAME', 'studio-test');
Deno.env.set('NAMECOM_TOKEN', 'tok-123');

// ═══ 3. search, with the studio's own price on top ═══
db.reset(base());
{
  const set = await res(S.handleShopPrice(req('PUT', '/domains/shop/price', { markup_cents: 500 }), 'PUT', siteRow(SITE), studioWho(SITE), cors));
  check('the studio sets its own price on top, kept on the studio’s own site', set.status === 200 && (T().presence_sales_templates || []).some((r) => r.site_id === STUDIO && r.name === '__domain_prices__' && JSON.parse(r.body).markup_cents === 500));
  const no = await res(S.handleShopPrice(req('PUT', '/domains/shop/price', { markup_cents: 100 }), 'PUT', siteRow(SITE), ownerWho, cors));
  check('…and only the studio does', no.status === 403);
  const s = await res(S.handleShopSearch(req('GET', '/domains/shop?q=maple'), siteRow(SITE), studioWho(SITE), cors));
  const r = s.body.data.results;
  const one = r.find((x) => x.domain === 'maple.com');
  check('search: each name with its price a year, the studio’s price on top, and what Name.com charges for the studio', s.status === 200 && one.available === true && one.price_cents === 1799 && one.renewal_cents === 2099 && one.cost_cents === 1299 && one.markup_cents === 500 && s.body.data.sandbox === true, JSON.stringify(one));
  check('…a taken name and a premium one are said, not offered', r.find((x) => x.domain === 'taken-bistro.com').available === false && r.find((x) => x.domain === 'taken-bistro.com').why === 'Taken.' && r.find((x) => x.domain === 'best.com').available === false && /premium/.test(r.find((x) => x.domain === 'best.com').why));
  const c = await res(S.handleShopSearch(req('GET', '/domains/shop?q=maple'), siteRow(SITE), ownerWho, cors));
  check('a client sees the studio’s price alone', c.body.data.results.find((x) => x.domain === 'maple.com').price_cents === 1799 && c.body.data.results.every((x) => x.cost_cents === undefined));
  const exact = await res(S.handleShopSearch(req('GET', '/domains/shop?q=maple-lawn.com'), siteRow(SITE), studioWho(SITE), cors));
  const typed = async (q) => (await res(S.handleShopSearch(req('GET', '/domains/shop?q=' + encodeURIComponent(q)), siteRow(SITE), studioWho(SITE), cors))).body.data.results.map((x) => x.domain);
  check('a name typed with its accents is looked for without them, never with its letters gone (builder item 970)', (await typed('Café Niños'))[0] === 'cafeninos.com' && (await typed('café.com')).join() === 'cafe.com');
  check('a whole name is checked as it is', exact.body.data.results.length === 1 && exact.body.data.results[0].domain === 'maple-lawn.com' && W.nc.some((x) => x.startsWith('POST /core/v1/domains:checkAvailability')));
}

// ═══ 4. buy, and connect it in the same step ═══
{
  const buy = (b, who = studioWho(SITE), site = siteRow(SITE)) => res(S.handleShopBuy(req('POST', '/domains/shop/buy', b), site, who, cors));
  const miss = await buy({ domain: 'maple-lawn.com', owner: { firstName: 'Pat' } });
  check('buy: the owner’s missing details are asked for, nothing bought', miss.status === 422 && miss.body.error === 'owner_missing' && /last name/.test(miss.body.message) && !W.domains.size);
  const moved = await buy({ domain: 'maple-lawn.com', owner: OWNER, expect_cents: 1599 });
  check('buy: a price that changed since the search stops it and says the price now', moved.status === 409 && moved.body.error === 'price_changed' && moved.body.price_cents === 1799 && /\$17\.99 a year now/.test(moved.body.message) && !W.domains.size);
  check('buy: a taken name and a premium one are refused', (await buy({ domain: 'taken-bistro.com', owner: OWNER, expect_cents: 1799 })).status === 409 && (await buy({ domain: 'best.com', owner: OWNER, expect_cents: 1799 })).body.error === 'premium');
  W.payFail = true;
  const broke = await buy({ domain: 'maple-lawn.com', owner: OWNER, expect_cents: 1799 });
  W.payFail = false;
  check('buy: when the studio’s account can’t pay, nothing is bought or kept', broke.status === 402 && !reg(SITE));
  const b = await buy({ domain: 'maple-lawn.com', owner: OWNER, expect_cents: 1799, years: 1 });
  const d = W.domains.get('maple-lawn.com');
  check('buy: bought on the studio’s account, the business its registered owner, privacy on', b.status === 200 && b.body.data.bought === true && d && d.contacts.registrant.companyName === 'Maple Lawn Care' && d.contacts.registrant.phone === '+15551234567' && d.privacyEnabled === true, JSON.stringify(b.body));
  const r = reg(SITE);
  check('buy: kept on the site, with what it cost and what the studio charges', r && r.domain === 'maple-lawn.com' && r.status === 'active' && r.cost_cents === 1299 && r.price_cents === 1799 && r.sandbox === true, JSON.stringify(r));
  const site = T().presence_sites.find((x) => x.id === SITE);
  check('buy: the site knows its registrar, when it runs out, and that it renews by itself', site.domain_registrar === 'Name.com' && site.domain_dns_host === 'Name.com' && /^2027-12-06/.test(String(site.domain_expires_at)) && saidRenews(SITE, 'yes', BUYER), JSON.stringify([site, notesOf(SITE)]));
  const recs = W.records.get('maple-lawn.com').map((x) => `${x.type} ${x.host} ${x.answer}`).sort();
  check('connect: the parking records went, and the root and www point at the site', JSON.stringify(recs) === JSON.stringify(['A  75.2.60.5', 'CNAME www presence-site.netlify.app']), JSON.stringify(recs));
  check('connect: attached to the site the way the Domain sheet attaches one', b.body.data.connected?.ok === true && site.custom_domain === 'maple-lawn.com' && W.netlify.some((x) => x.startsWith('PATCH /api/v1/sites/nf1')), JSON.stringify(b.body.data.connected));
  check('connect: no email asks anyone to add records', !W.mails.some((m) => /CNAME|records to add|Add these/i.test(String(m.html))));
  check('buy: the site’s history says so', (T().presence_change_events || []).some((e) => e.site_id === SITE && /Bought maple-lawn\.com at Name\.com for 1 year \(sandbox, nothing charged\)/.test(e.summary)));
  const again = await buy({ domain: 'maple-lawn.net', owner: OWNER, expect_cents: 1799 });
  check('buy: one domain kept here a site; a second is refused', again.status === 409 && again.body.error === 'has_domain');
  check('nothing ever reached the real Name.com', !W.nc.some((x) => x.startsWith('PRODUCTION')));
}

// ═══ 5. the domain as it stands, and each change ═══
{
  const who = studioWho(SITE), site = { ...siteRow(SITE), custom_domain: 'maple-lawn.com' };
  const mine = await res(S.handleShopMine(site, who, cors));
  const m = mine.body.data;
  check('mine: when it renews and for how much, auto-renew, privacy, the lock, nameservers and the owner', m.registered === true && m.domain === 'maple-lawn.com' && m.autorenew === true && m.privacy === true && m.locked === true && m.nameservers.join() === 'ns1.name.com,ns2.name.com' && m.renewal_cents === 2099 && m.renewal_cost_cents === 1599 && m.owner.companyName === 'Maple Lawn Care' && /^2027-12-06/.test(m.expires_at), JSON.stringify(m));
  const post = (fn, b) => res(fn(req('POST', '/x', b), site, who, cors));
  const off = await post(S.handleShopSettings, { autorenew: false });
  check('auto-renew off: at Name.com and on the site', off.status === 200 && W.domains.get('maple-lawn.com').autorenewEnabled === false && saidRenews(SITE, 'no', BUYER) && T().presence_sites.find((x) => x.id === SITE).domain_registrar === 'Name.com', JSON.stringify(notesOf(SITE)));
  const lock = await post(S.handleShopSettings, { locked: false, privacy: false });
  check('the lock and privacy switch together, and the history names both', lock.status === 200 && W.domains.get('maple-lawn.com').locked === false && (T().presence_change_events || []).some((e) => /Turned privacy off and transfer lock off for maple-lawn\.com/.test(e.summary)));
  check('a switch with nothing named is refused', (await post(S.handleShopSettings, {})).status === 422);
  const renew = await post(S.handleShopRenew, { years: 1, expect_expires_at: m.expires_at, expect_cents: m.renewal_cents });   // round eight: the date and price the card showed
  check('renew: a year more, at Name.com and on the site', renew.status === 200 && /^2028-12-06/.test(W.domains.get('maple-lawn.com').expireDate) && /^2028-12-06/.test(String(T().presence_sites.find((x) => x.id === SITE).domain_expires_at)));
  const own = await post(S.handleShopOwner, { owner: { ...OWNER, companyName: 'Maple Lawn & Garden' } });
  check('owner: the registered owner’s details change; missing ones are asked for', own.status === 200 && W.domains.get('maple-lawn.com').contacts.registrant.companyName === 'Maple Lawn & Garden' && (await post(S.handleShopOwner, { owner: { firstName: 'X' } })).status === 422);
  check('nameservers: one, or a name that isn’t one, is refused', (await post(S.handleShopNameservers, { nameservers: ['ns1.name.com'] })).status === 422 && (await post(S.handleShopNameservers, { nameservers: ['ns1.name.com', 'not a name'] })).status === 422);
  const code = await res(S.handleShopAuthCode(site, who, cors));
  check('the code to move it away, with what to do first', code.status === 200 && code.body.data.auth_code === 'AUTH-123' && /transfer lock off first/.test(code.body.data.words));
  const fwd = await res(S.handleShopForwarding(req('POST', '/x', { host: 'shop', to: 'https://shop.example.com/maple' }), 'POST', site, who, cors));
  check('forwarding: a name sends visitors on, as a lasting forward', fwd.status === 200 && W.forwards.get('maple-lawn.com')[0].host === 'shop' && W.forwards.get('maple-lawn.com')[0].type === 'redirect');
  check('…the same name twice is refused, and an address that isn’t one too', (await res(S.handleShopForwarding(req('POST', '/x', { host: 'shop', to: 'https://other.example.com' }), 'POST', site, who, cors))).status === 409 && (await res(S.handleShopForwarding(req('POST', '/x', { host: 'blog', to: 'javascript:alert(1)' }), 'POST', site, who, cors))).status === 422);
  const listed = (await res(S.handleShopMine(site, who, cors))).body.data.forwards;
  const stop = await res(S.handleShopForwarding(req('DELETE', '/x', { id: listed[0].id }), 'DELETE', site, who, cors));
  check('…it shows on the card, and stops', listed.length === 1 && listed[0].to === 'https://shop.example.com/maple' && stop.status === 200 && !W.forwards.get('maple-lawn.com').length);
}

// ═══ 6. its records, on the records screen of item 550, kept at Name.com ═══
{
  const who = studioWho(SITE), site = { ...siteRow(SITE), custom_domain: 'maple-lawn.com' };
  const get = async () => (await (await R.handleRecordsGet(site, cors)).json()).data;
  const post = async (b) => res(R.handleRecordsWrite(req('POST', '/foundations/records', b), site, who, cors));
  const g = await get();
  check('records: the screen runs a domain kept at Name.com, its records listed', g.runs === true && g.at === 'namecom' && g.records.some((r) => r.type === 'CNAME' && r.name === 'www.maple-lawn.com' && r.value === 'presence-site.netlify.app' && r.guarded === 'site'), JSON.stringify(g));
  const add = await post({ action: 'add', record: { type: 'TXT', name: '@', value: 'google-site-verification=abc', ttl: 60 } });
  check('records: add a record, kept five minutes at least as Name.com wants', add.status === 200 && W.records.get('maple-lawn.com').some((r) => r.type === 'TXT' && r.host === '' && r.ttl === 300));
  const chNo = await post({ action: 'change', was: { type: 'CNAME', name: 'www', value: 'presence-site.netlify.app' }, record: { type: 'CNAME', name: 'www', value: 'other.host.example' } });
  const ch = await post({ action: 'change', was: { type: 'CNAME', name: 'www', value: 'presence-site.netlify.app' }, record: { type: 'CNAME', name: 'www', value: 'other.host.example' }, confirm: true });
  check('records: the website’s own record asks first, then changes in place', chNo.status === 409 && ch.status === 200 && W.records.get('maple-lawn.com').some((r) => r.host === 'www' && r.answer === 'other.host.example') && W.nc.some((x) => /^PUT \/core\/v1\/domains\/maple-lawn\.com\/records\/\d+$/.test(x)));
  const an = await post({ action: 'add', record: { type: 'ANAME', name: 'blog', value: 'blog-host.example' } });
  check('records: an ANAME, which Name.com keeps, can be added there', an.status === 200 && W.records.get('maple-lawn.com').some((r) => r.type === 'ANAME' && r.host === 'blog'));
  const rm = await post({ action: 'remove', record: { type: 'TXT', name: '@', value: 'google-site-verification=abc' } });
  check('records: remove one, found by what it says', rm.status === 200 && !W.records.get('maple-lawn.com').some((r) => r.type === 'TXT'));
  const srv = await post({ action: 'add', record: { type: 'SRV', name: '_sip._tcp', value: '10 5 5061 sip.example.org' } });
  const keptSrv = W.records.get('maple-lawn.com').find((r) => r.type === 'SRV'), listedSrv = (await get()).records.find((r) => r.type === 'SRV');
  check('records: an SRV goes to Name.com with its priority on its own, and reads back whole', srv.status === 200 && keptSrv?.host === '_sip._tcp' && keptSrv?.priority === 10 && keptSrv?.answer === '5 5061 sip.example.org' && listedSrv?.value === '10 5 5061 sip.example.org', JSON.stringify({ srv: srv.body, keptSrv, listedSrv }));
  const srvRm = await post({ action: 'remove', record: { type: 'SRV', name: '_sip._tcp', value: '10 5 5061 sip.example.org' } });
  check('…and is found by what it says to remove it', srvRm.status === 200 && !W.records.get('maple-lawn.com').some((r) => r.type === 'SRV'), JSON.stringify(srvRm.body));
  const ns = await res(S.handleShopNameservers(req('POST', '/x', { nameservers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'] }), site, who, cors));
  const g2 = await get();
  check('records: moved to another company’s nameservers, its records are kept there, said plainly', ns.status === 200 && g2.runs === false && g2.why === 'not_here');
}

// ═══ 7. move a domain in ═══
{
  const who = studioWho(SITE2), site = siteRow(SITE2);
  const tr = (b) => res(S.handleShopTransfer(req('POST', '/x', b), site, who, cors));
  check('move in: the domain and its code are asked for', (await tr({ domain: 'not a name', auth_code: 'X' })).status === 422 && (await tr({ domain: 'old-bakery.com' })).status === 422);
  const t = await tr({ domain: 'old-bakery.com', auth_code: 'CODE-9' });
  check('move in: it starts, is kept as moving, and says how long', t.status === 200 && t.body.data.status === 'pending' && /5 days/.test(t.body.data.words) && reg(SITE2)?.status === 'transfer_in');
  const m1 = (await res(S.handleShopMine(site, who, cors))).body.data;
  check('…the card says where it stands', m1.registered === true && m1.status === 'transfer_in' && m1.transfer.status === 'pending');
  check('…and nothing can be changed on it until it arrives', (await res(S.handleShopRenew(req('POST', '/x', { years: 1 }), site, who, cors))).body.error === 'moving');
  const stop = await res(S.handleShopTransferCancel(site, who, cors));
  check('move in: it can be stopped, and the site keeps nothing of it', stop.status === 200 && !reg(SITE2));
  await tr({ domain: 'old-bakery.com', auth_code: 'CODE-9' });
  W.transferStatus = 'completed';
  W.domains.set('old-bakery.com', { domainName: 'old-bakery.com', expireDate: '2027-06-01T00:00:00Z', autorenewEnabled: true, privacyEnabled: true, locked: true, nameservers: ['ns1.name.com'], contacts: {}, renewalPrice: 15.99 });
  const m2 = (await res(S.handleShopMine(site, who, cors))).body.data;
  check('move in: once it arrives it is kept here like one bought here', m2.status === 'active' && reg(SITE2)?.status === 'active' && m2.autorenew === true);
  const s2 = T().presence_sites.find((x) => x.id === SITE2);
  check('…and the site’s record names Name.com, with the date it runs out and that it renews by itself', s2.domain_registrar === 'Name.com' && /^2027-06-01/.test(String(s2.domain_expires_at)) && saidRenews(SITE2, 'yes', BUYER), JSON.stringify([s2, notesOf(SITE2)]));
}

// ═══ 8. with the studio's hosting names on, a bought domain points at its site's name (builder item 550) ═══
{
  const SITE3 = '51900000-0000-4000-8000-000000000003';
  T().presence_sites.push({ ...siteRow(SITE3) });
  T().presence_service_links.push({ agency_site_id: STUDIO, customer_site_id: SITE3, customer_client_id: 'c-03', status: 'active', created_at: '2026-11-01T00:00:00Z' });
  Deno.env.set('HOSTING_DOMAIN', 'sites.studio.example'); Deno.env.set('AWS_ACCESS_KEY_ID', 'AKIDTEST'); Deno.env.set('AWS_SECRET_ACCESS_KEY', 'secret'); Deno.env.set('AWS_REGION', 'us-east-1');
  const HN = (await import('../../supabase/functions/presence/lib/hosting_name.ts')).hostingNameFor(SITE3);
  W.seq = []; W.rrsets = [];
  const b = await res(S.handleShopBuy(req('POST', '/domains/shop/buy', { domain: 'cedar-roofing.com', owner: OWNER, expect_cents: 1799 }), siteRow(SITE3), studioWho(SITE3), cors));
  const held = W.seq.indexOf(`netlify:aliases=${HN}`), rec = W.seq.indexOf(`r53:UPSERT:CNAME:${HN}.`), own = W.seq.findIndex((x) => x.startsWith('nc:'));
  check('hosting names on: the bought domain is attached first, so the site holds its name, then that name’s one record, then the domain’s own records', b.status === 200 && b.body.data.connected?.ok === true && held >= 0 && rec > held && own > rec, W.seq.join(' > '));
  const recs = W.records.get('cedar-roofing.com').map((x) => `${x.type} ${x.host} ${x.answer}`).sort();
  check('…the root is an ANAME and www a CNAME, both at the site’s name on the studio’s domain', !!HN && JSON.stringify(recs) === JSON.stringify([`ANAME  ${HN}`, `CNAME www ${HN}`]), JSON.stringify(recs));
  check('…and that name points at the site’s own host, never through a wildcard', W.rrsets.length === 1 && W.rrsets[0].name === HN + '.' && W.rrsets[0].values[0] === 'presence-site.netlify.app.' && !W.rrsets.some((s) => s.name.includes('*')), JSON.stringify(W.rrsets));
  Deno.env.delete('HOSTING_DOMAIN'); Deno.env.delete('AWS_ACCESS_KEY_ID'); Deno.env.delete('AWS_SECRET_ACCESS_KEY');
}

// ═══ 9. a move that ended without arriving can be cleared, and started again ═══
{
  const SITE4 = '51900000-0000-4000-8000-000000000004';
  T().presence_sites.push({ ...siteRow(SITE4) });
  T().presence_service_links.push({ agency_site_id: STUDIO, customer_site_id: SITE4, customer_client_id: 'c-04', status: 'active', created_at: '2026-11-01T00:00:00Z' });
  const who = studioWho(SITE4), site = siteRow(SITE4);
  const tr = (code) => res(S.handleShopTransfer(req('POST', '/x', { domain: 'pine-bakery.com', auth_code: code }), site, who, cors));
  W.transferStatus = 'pending'; W.cancelFail = true;
  await tr('CODE-1');
  const live = await res(S.handleShopTransferCancel(site, who, cors));
  check('move in: one still on its way that Name.com won’t stop stays kept, and says so', live.status === 409 && live.body.error === 'not_stopped' && reg(SITE4)?.status === 'transfer_in');
  W.transferStatus = 'rejected';
  const m = (await res(S.handleShopMine(site, who, cors))).body.data;
  check('move in: one the old company said no to is shown as over, with what to do next', m.status === 'transfer_in' && m.transfer.over === true && /start again/.test(m.transfer.words));
  const clear = await res(S.handleShopTransferCancel(site, who, cors));
  check('…clearing it works though nothing is left at Name.com to stop, and the history says so', clear.status === 200 && !reg(SITE4) && (T().presence_change_events || []).some((e) => e.site_id === SITE4 && /Cleared the move of pine-bakery\.com/.test(e.summary)));
  W.transferStatus = 'pending'; W.cancelFail = false;
  const again = await tr('CODE-2');
  check('…and the move can start again with a new code', again.status === 200 && reg(SITE4)?.status === 'transfer_in');
  check('move in: one still on its way is not shown as over', (await res(S.handleShopMine(site, who, cors))).body.data.transfer.over === false);
}

console.log(`\n════ BUY DOMAINS (builder item 519): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
