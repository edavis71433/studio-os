// ── Builder item 465: a domain behind a proxy is told the truth ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/domain_proxy_465_test.mjs
//
// Full review of Nov 29 2026, back office finding 4, and the verifier's claim 36 (it drove
// lib/domain_health.ts with every lookup answered by its own script; this suite does the same
// through the real routes). Behind a proxy such as Cloudflare's, a domain's records are the
// proxy's addresses, so:
//   · the domain sheet compared the page only after the strict records test passed, so it never
//     did: "The records don't point at the site yet", and the records to add once more;
//   · the "www." page was never compared, so "www. doesn't point here yet" stayed for good, the
//     Domains page said "Not fully set up" and "your website is live" never went;
//   · the monthly apex check told the client "Your domain isn't pointing at your site".
// Now the page is compared at each name whatever its records say, through the URL guard (every
// redirect hop too). A name whose page is our latest one points here, "through a proxy" when
// someone other than the host answered it, and the sheet, the client's card, the daily round and
// the Domains page read it that way. Nothing leaves: DNS, the host, the pages and the email
// service are answered here, and the database is fake_pgrst.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
for (const [k, v] of Object.entries({ RESEND_KEY: 're_test_unused', NETLIFY_AUTH_TOKEN: 'nf-test', SITE_URL: 'https://app.example' })) Deno.env.set(k, v);
Deno.env.delete('OPS_ALERT_EMAIL');
const NOW = '2026-11-29T20:00:00.000Z';
const restoreClock = pinClock(NOW);   // the sheet stamps the live email with the clock
const db = installFakePostgrest();
const pg = globalThis.fetch;

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, x = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = x; console.log = l; } };

// ── the outside world: DNS, the host, the pages, the email service ──
const DOMAIN = 'sample-bakery.example', WWW = 'www.sample-bakery.example', TARGET = 'presence-sample.netlify.app';
const PROXY = ['203.0.113.10', '203.0.113.11'];   // stand-ins for a proxy's own addresses
const LB = ['75.2.60.5', '99.83.190.102'];         // what the host's load balancer answers
const PAGE = '<h1>Sample Bakery</h1><p>the latest publish</p>';
const TYPE = { A: 1, CNAME: 5, MX: 15, TXT: 16, AAAA: 28 };
let w;
function world(over = {}) {
  w = {
    // behind the proxy each name answers with the proxy's addresses, never a pointer to the site
    dns: { [DOMAIN]: { A: PROXY }, [WWW]: { A: PROXY } },
    // the proxy passes our page through untouched, and passes on the host's redirect from www.
    pages: { [TARGET]: { body: PAGE, server: 'Netlify' }, [DOMAIN]: { body: PAGE, server: 'cloudflare' }, [WWW]: { to: `https://${DOMAIN}/`, server: 'cloudflare' } },
    ssl: 'issued', mails: [], fetched: [], provisioned: 0,
    ...over,
  };
  db.reset({
    presence_sites: [{ id: 'site1', client_id: 'c1', status: 'live', edition: 'presence', last_published_at: '2026-10-01T00:00:00Z', custom_domain: DOMAIN, netlify_site_id: 'nf1', offline_at: null,
      domain_registered_name: DOMAIN, domain_registrar: 'Registrar B', domain_dns_host: 'Cloudflare', domain_lookup_status: 'ok', cert_pending_since: null }],
    clients: [{ id: 'c1', name: 'Sample Bakery', email: 'owner@sample-bakery.example', contact_email: null, contact_id: null, deleted_at: null }],
    presence_sales_templates: [], presence_change_events: [],
  });
}
const reply = (body, status = 200, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json', ...headers } });
const DB_HOST = new URL(Deno.env.get('SUPABASE_URL')).hostname;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === DB_HOST) return pg(url, init);
  if (u.hostname === 'dns.google' || u.hostname === 'cloudflare-dns.com') {
    const n = u.searchParams.get('name'), t = u.searchParams.get('type');
    const list = n === 'apex-loadbalancer.netlify.com' && t === 'A' ? LB : n === TARGET && t === 'A' ? ['18.208.88.157'] : ((w.dns[n] || {})[t] || []);
    return reply({ Status: 0, Answer: list.map((d) => ({ name: n + '.', type: TYPE[t], data: d })) });
  }
  if (u.hostname === 'api.netlify.com') {
    if (u.pathname.endsWith('/ssl')) { if (method === 'POST') { w.provisioned++; return reply({}); } return reply({ state: w.ssl, domains: [DOMAIN, WWW], expires_at: '2027-03-01T00:00:00Z' }); }
    return reply({ id: 'nf1', name: 'presence-sample', default_domain: TARGET, custom_domain: DOMAIN, domain_aliases: [], state: 'current', ssl_url: null });
  }
  if (u.hostname === 'rdap.org') return reply({}, 404);
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); w.mails.push({ to: [].concat(b.to).join(','), subject: b.subject }); return reply({ id: 'em' }); }
  // a page: what each name answers (a name with nothing there doesn't answer at all)
  w.fetched.push(u.hostname);
  const p = w.pages[u.hostname];
  if (!p) throw new TypeError(`dns error: ${u.hostname} doesn’t answer`);
  if (p.to) return new Response(null, { status: 301, headers: { Location: p.to, Server: p.server } });
  return reply(p.body, 200, { Server: p.server });
};

const P = '../../supabase/functions/presence';
const { handleDomain, handleClientDomain } = await import(`${P}/routes/admin.ts`);
const { checkOneDomain, runApexDriftWatch } = await import(`${P}/commerce/lifecycle.ts`);
const { buildDomains } = await import(`${P}/agency/sites.ts`);
const { namesReached, healthReached, domainChecklist } = await import(`${P}/lib/domain_health.ts`);
const SITE = { id: 'site1', client_id: 'c1', status: 'live', last_published_at: '2026-10-01T00:00:00Z', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: DOMAIN, netlify_site_id: 'nf1', edition: 'presence' };
const OWNER = { kind: 'client', userId: 'u1', email: 'owner@sample-bakery.example', requestId: 'r1' };
const sheet = async () => quiet(async () => { const r = await handleDomain(new Request('http://stub.local/functions/v1/presence/foundations/domain'), 'GET', SITE, OWNER, {}); return { status: r.status, body: await r.json() }; });
const card = async () => quiet(async () => (await (await handleClientDomain(SITE, {})).json()).data);
const round = async () => { await quiet(() => checkOneDomain({ id: 'site1', client_id: 'c1', custom_domain: DOMAIN, netlify_site_id: 'nf1', edition: 'presence', cert_pending_since: null }, NOW)); return db.tables.presence_sites[0]; };
const words = (lines) => (lines || []).map((l) => `${l.ok ? 'ok' : 'FAIL'} ${l.words}`);
const liveMails = () => w.mails.filter((m) => m.subject === `Your website is live at ${DOMAIN}`);
const domainsRow = (row) => buildDomains([{ ...row, site_id: row.id, name: 'Sample Bakery', uptime_ok: true }], NOW).domains[0];

// ═══ 1. both names behind the proxy, our page passed through untouched ═══
world();
{
  const r = await sheet();
  const d = r.body.data;
  ok('1: the sheet compares the page though the records are the proxy’s, so the domain points here', r.status === 200 && d.health === 'ok' && d.dns.ok === true && d.dns.via === 'proxy', JSON.stringify({ health: d.health, dns: d.dns }));
  ok('1: both names say they point here through a proxy, and every line passes', JSON.stringify(words(d.checklist)) === JSON.stringify([`ok ${DOMAIN} points here through a proxy`, `ok ${WWW} points here through a proxy`, 'ok The padlock covers both names', 'ok Showing your latest site']) && d.all_ok === true, JSON.stringify(words(d.checklist)));
  ok('1: both names come back as pointing here, so no record is asked for', d.names.length === 2 && d.names.every((n) => n.points === true && n.via === 'proxy'), JSON.stringify(d.names));
  ok('1: the www. page was compared too, through the redirect to the main name', w.fetched.filter((h) => h === WWW).length === 1 && w.fetched.filter((h) => h === DOMAIN).length >= 2, w.fetched.join(' '));
  ok('1: "your website is live" goes to the owner, once', liveMails().length === 1 && liveMails()[0].to === 'owner@sample-bakery.example', JSON.stringify(w.mails));
  w.mails = [];
  await sheet();
  ok('1: …and opening the sheet again sends nothing', liveMails().length === 0);
  ok('1: the client’s card says it is live, with nothing left to add', (await card()).state === 'live');
}
world();
{
  const row = await round();
  ok('1: the daily round saves the same lines', JSON.stringify(words(row.domain_checks)) === JSON.stringify([`ok ${DOMAIN} points here through a proxy`, `ok ${WWW} points here through a proxy`, 'ok The padlock covers both names', 'ok Showing your latest site']) && row.domain_serving === 'latest', JSON.stringify(words(row.domain_checks)));
  ok('1: …and sends "your website is live" when every line passes', liveMails().length === 1, JSON.stringify(w.mails));
  const dr = domainsRow(row);
  ok('1: the Domains page says Connected, not "Not fully set up"', dr.status === 'connected' && dr.status_words === 'Connected' && dr.checks.every((c) => c.ok), JSON.stringify(dr));
}

// ═══ 2. the main name points straight at the host; only www. is behind the proxy ═══
world({ dns: { [DOMAIN]: { A: LB }, [WWW]: { A: PROXY } }, pages: { [TARGET]: { body: PAGE, server: 'Netlify' }, [DOMAIN]: { body: PAGE, server: 'Netlify' }, [WWW]: { to: `https://${DOMAIN}/`, server: 'cloudflare' } } });
{
  const d = (await sheet()).body.data;
  ok('2: the main name passes on its records, www. through the proxy that answers it first', JSON.stringify(words(d.checklist)) === JSON.stringify([`ok ${DOMAIN} points here`, `ok ${WWW} points here through a proxy`, 'ok The padlock covers both names', 'ok Showing your latest site']) && d.all_ok === true, JSON.stringify(words(d.checklist)));
  const row = await round();
  ok('2: the daily round agrees, so the Domains page says Connected', domainsRow(row).status === 'connected', JSON.stringify(words(row.domain_checks)));
}

// ═══ 3. the proxy changes the page: nothing is rescued ═══
world();
w.pages[DOMAIN] = { body: PAGE + '<script src="/proxy-insights.js"></script>', server: 'cloudflare' };
{
  const d = (await sheet()).body.data;
  ok('3: a page that isn’t ours leaves the records test as it was: the records to add, no checklist', d.health === 'dns_pending' && !d.checklist && d.names.every((n) => n.points === false) && liveMails().length === 0, JSON.stringify({ health: d.health, names: d.names }));
  ok('3: the client’s card still shows the records to add', (await card()).state === 'records');
  const row = await round();
  ok('3: the daily round says something else is showing', row.domain_serving === 'other' && domainsRow(row).status_words === 'Showing something else', JSON.stringify({ serving: row.domain_serving, lines: words(row.domain_checks) }));
}

// ═══ 4. every hop goes through the URL guard ═══
world();
w.pages[WWW] = { to: 'http://127.0.0.1/', server: 'cloudflare' };
{
  const d = (await sheet()).body.data;
  ok('4: www. sent on to a private address is refused there, so it doesn’t pass', d.checklist && d.checklist.find((l) => l.key === `points:${WWW}`).ok === false && d.checklist.find((l) => l.key === `points:${DOMAIN}`).ok === true && d.all_ok === false && liveMails().length === 0, JSON.stringify(words(d.checklist)));
  ok('4: …and the private address was never fetched', !w.fetched.includes('127.0.0.1'), w.fetched.join(' '));
}

// ═══ 5. through the proxy, but the host's padlock isn't on yet ═══
world({ ssl: 'pending' });
{
  const d = (await sheet()).body.data;
  ok('5: the records count as right, so it waits on the padlock, which is asked for again', d.health === 'ssl_pending' && d.names.every((n) => n.points) && w.provisioned === 1 && liveMails().length === 0, JSON.stringify({ health: d.health, provisioned: w.provisioned }));
  ok('5: the client’s card says the padlock is being switched on, not the records to add', (await card()).state === 'padlock');
  const row = await round();
  ok('5: the daily round watches the padlock as for any domain whose records are right', row.cert_pending_since === NOW && row.cert_state === 'pending' && words(row.domain_checks).includes('FAIL The padlock isn’t on yet'), JSON.stringify({ since: row.cert_pending_since, lines: words(row.domain_checks) }));
}

// ═══ 6. the monthly apex check: a proxy in front is not a drift ═══
world();
{
  const r = await quiet(() => runApexDriftWatch(10));
  const notices = (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'apex_drift');
  ok('6: the bare name answering with the proxy’s addresses, but showing our page, raises nothing and emails no one', r.checked === 1 && r.drifted === 0 && notices.length === 0 && w.mails.length === 0, JSON.stringify({ r, notices, mails: w.mails }));
}
world();
w.pages[DOMAIN] = { body: '<h1>This domain is parked</h1>', server: 'nginx' };
{
  const r = await quiet(() => runApexDriftWatch(10));
  await quiet(() => new Promise((res) => setTimeout(res, 50)));   // the client's email goes without being waited for
  const notices = (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'apex_drift');
  ok('6: …a bare name showing someone else’s page is still told, as before', r.drifted === 1 && notices.length === 1 && w.mails.some((m) => /isn’t pointing at your site/.test(m.subject)), JSON.stringify({ r, mails: w.mails }));
}

// ═══ 7. the rules, on their own ═══
{
  const seen = (serving, server) => ({ serving, server });
  const names = [{ name: DOMAIN, points: false, leftovers: [] }, { name: WWW, points: false, leftovers: [] }];
  const viaHost = namesReached(names, { [DOMAIN]: seen('latest', 'Netlify'), [WWW]: seen('latest', 'Netlify') });
  ok('7: the host answering though the lookup saw other addresses (a flattened record) points here, not "through a proxy"', viaHost.every((n) => n.points && n.via === 'page')
    && domainChecklist({ domain: DOMAIN, names: viaHost, padlockOn: true, padlockNames: [DOMAIN, WWW], serving: 'latest' }).filter((l) => l.key.startsWith('points:')).every((l) => l.ok && / points here$/.test(l.words)));
  const mixed = namesReached(names, { [DOMAIN]: seen('latest', 'cloudflare'), [WWW]: seen('old_copy', 'cloudflare') });
  ok('7: only a page that is our latest one rescues a name', mixed[0].points === true && mixed[0].via === 'proxy' && mixed[1].points === false && mixed[1].via === undefined);
  ok('7: a name whose records point here is left as it is', namesReached([{ name: DOMAIN, points: true, leftovers: [] }], { [DOMAIN]: seen('latest', 'cloudflare') })[0].via === undefined);
  const h = { custom_domain: DOMAIN, health: 'dns_pending', message: 'x', dns: { ok: false }, ssl: { state: 'issued' } };
  ok('7: the main name reached through the proxy passes the records test; the padlock decides the rest', healthReached(h, mixed).health === 'ok' && healthReached({ ...h, ssl: { state: 'none' } }, mixed).health === 'ssl_pending'
    && healthReached(h, [{ name: DOMAIN, points: false, leftovers: [] }]).health === 'dns_pending' && healthReached({ ...h, health: 'ok' }, mixed).message === 'x');
}

restoreClock();
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) { console.log('FAILED:', failed.map((f) => f.n).join(' | ')); Deno.exit(1); }
