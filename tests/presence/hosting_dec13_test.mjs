// ── Round eight: hosting stays while any name points at it; a hosting name missed is claimed later ──
//   deno run --allow-read --allow-env --allow-net tests/presence/hosting_dec13_test.mjs
// The sixth full review (Dec 13 2026):
//   L06 #4  the hosting guard looked only at the main domain and its www twin. An old forwarding
//           domain (builder item 553) kept on the host as an alias was never looked at, so with the
//           main domain moved away, every clean-up deleted the hosting under the old name
//   06 #3   a domain connected while hosting names were off, or on a bad minute, pointed straight
//           at the host for good: the name was only ever claimed at connect, and nothing said so
// Drives the real lib/hosting_guard.ts, lib/hosting_name.ts, lib/domain_health.ts and the account
// closing run (commerce/deletion.ts) against stand-ins for the host, DNS and Route 53.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const unpin = pinClock('2026-12-14T12:00:00Z');   // the padlock's date and the closing run's "a day ago" read one clock

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
for (const k of ['HOSTING_DOMAIN', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']) Deno.env.delete(k);
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
const db = installFakePostgrest();
const SITE = '5e000000-0000-4000-8000-000000000001', CLIENT = 'c1000000-0000-4000-8000-000000000001';
const LB = '75.2.60.5', ELSEWHERE = '192.0.2.10', HOST = 'presence-site.netlify.app';
// the outside world
const W = { aliases: ['old-bakery.com'], hostDown: false, dns: new Map(), rrsets: [], aliasWrites: [] };
const reply = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'dns.google' || u.hostname === 'cloudflare-dns.com') {
    const name = u.searchParams.get('name'), type = u.searchParams.get('type');
    const ans = W.dns.get(`${name} ${type}`) || (name === 'apex-loadbalancer.netlify.com' && type === 'A' ? [LB] : []);
    return reply({ Status: 0, Answer: ans.map((d) => ({ data: d })) });
  }
  if (u.hostname === 'api.netlify.com') {
    if (W.hostDown) return reply({ message: 'down' }, 503);
    if (W.hostGone) return reply({ code: 404, message: 'Not Found' }, 404);
    let body = null; try { body = init.body ? JSON.parse(String(init.body)) : null; } catch { /* */ }
    if (method === 'PATCH' && Array.isArray(body?.domain_aliases)) { W.aliases = body.domain_aliases; W.aliasWrites.push(body.domain_aliases.join(',')); }
    if (u.pathname.endsWith('/ssl')) return reply({ state: 'issued', expires_at: '2027-06-01T00:00:00Z' });
    return reply({ id: 'nf1', name: 'presence-site', default_domain: HOST, custom_domain: null, domain_aliases: W.aliases, state: 'current' });
  }
  if (u.hostname === 'route53.amazonaws.com') {
    const xml = (b) => new Response(b, { status: 200, headers: { 'Content-Type': 'text/xml' } });
    const raw = typeof init.body === 'string' ? init.body : '';
    if (u.pathname.endsWith('/hostedzonesbyname')) return xml(`<ListHostedZonesByNameResponse><HostedZones>${u.searchParams.get('dnsname') === 'sites.studio.example' ? '<HostedZone><Id>/hostedzone/ZHOST</Id><Name>sites.studio.example.</Name><ResourceRecordSetCount>2</ResourceRecordSetCount></HostedZone>' : ''}</HostedZones><IsTruncated>false</IsTruncated></ListHostedZonesByNameResponse>`);
    if (u.pathname.endsWith('/rrset') && method === 'GET') return xml(`<ListResourceRecordSetsResponse><ResourceRecordSets>${W.rrsets.map((s) => `<ResourceRecordSet><Name>${s.name}</Name><Type>${s.type}</Type><TTL>300</TTL><ResourceRecords>${s.values.map((v) => `<ResourceRecord><Value>${v}</Value></ResourceRecord>`).join('')}</ResourceRecords></ResourceRecordSet>`).join('')}</ResourceRecordSets><IsTruncated>false</IsTruncated></ListResourceRecordSetsResponse>`);
    if (u.pathname.endsWith('/rrset') && method === 'POST') {
      const name = /<Name>([^<]+)</.exec(raw)?.[1], type = /<Type>([^<]+)</.exec(raw)?.[1];
      W.rrsets = W.rrsets.filter((s) => !(s.name === name && s.type === type));
      if (/<Action>UPSERT</.test(raw)) W.rrsets.push({ name, type, values: [...raw.matchAll(/<Value>([^<]*)<\/Value>/g)].map((x) => x[1]) });
      return xml('<ChangeResourceRecordSetsResponse><ChangeInfo><Id>/change/C1</Id><Status>PENDING</Status></ChangeInfo></ChangeResourceRecordSetsResponse>');
    }
    return xml('<ErrorResponse/>');
  }
  if (u.hostname === 'rdap.org' || u.hostname.endsWith('rdap.verisign.com')) return reply({}, 404);
  return inner(url, init);
};
const G = await import('../../supabase/functions/presence/lib/hosting_guard.ts');
const N = await import('../../supabase/functions/presence/lib/hosting_name.ts');
const D = await import('../../supabase/functions/presence/lib/domain_health.ts');
const { runDeletionSweep } = await import('../../supabase/functions/presence/commerce/deletion.ts');
const { eraseDeps } = await import('../../supabase/functions/presence/commerce/erase.ts');
eraseDeps.list = async () => []; eraseDeps.remove = async () => true;
const site = (over = {}) => ({ id: SITE, client_id: CLIENT, custom_domain: null, netlify_site_id: 'nf1', ...over });

// ═══ 1. L06 #4: an old forwarding domain that still points here keeps the hosting ═══
{
  db.reset({ presence_sales_templates: [] });
  W.dns.set('old-bakery.com A', [LB]);
  const h = await G.domainStillPointsHere(site());
  ok('the main domain moved away, the old name still points here: the hosting stays, and says which name', h.held === true && h.why === 'points' && JSON.stringify(h.names) === '["old-bakery.com"]' && /old-bakery\.com still points here/.test(G.heldWords(h)), JSON.stringify(h));
  W.dns.set('old-bakery.com A', [ELSEWHERE]);
  const gone = await G.domainStillPointsHere(site());
  ok('…once it points elsewhere, the hosting may go', gone.held === false, JSON.stringify(gone));
  W.hostDown = true;
  const blind = await G.domainStillPointsHere(site());
  W.hostDown = false;
  ok('a host that can\'t be read can\'t say which names it holds: the hosting stays, never removed on a guess', blind.held === true && blind.why === 'unknown' && /never removed on a guess/.test(G.heldWords(blind)), JSON.stringify(blind));
  // the coordinator's review of PR 697: a 404 is an answer, the hosting is already gone
  W.hostGone = true;
  W.dns.set('moved-away.example A', [ELSEWHERE]);
  const none = await G.domainStillPointsHere(site()), moved = await G.domainStillPointsHere(site({ custom_domain: 'moved-away.example' }));
  W.hostGone = false;
  ok('the host says the site is gone (404): nothing is held, with no domain or with one that moved away', none.held === false && moved.held === false, JSON.stringify({ none, moved }));
  // the account closing run, for a site with no main domain and an old name pointing here
  W.dns.set('old-bakery.com A', [LB]);
  db.reset({
    clients: [{ id: CLIENT, name: 'Bakery', email: 'owner@bakery.example', contact_email: null, contact_id: null, status: 'active' }],
    presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', stripe_subscription_id: null }],
    presence_sites: [{ id: SITE, client_id: CLIENT, netlify_site_id: 'nf1', custom_domain: null, status: 'live' }],
    presence_account_deletions: [{ id: 'd0000000-0000-4000-8000-000000000001', client_id: CLIENT, site_id: SITE, status: 'pending', scheduled_for: new Date(Date.now() - 86_400_000).toISOString(), attempts: 0, updated_at: new Date(Date.now() - 86_400_000).toISOString() }],
    presence_sales_templates: [], contacts: [], presence_signups: [], presence_push_subscriptions: [], audit_leads: [], presence_stripe_accounts: [],
  });
  const res = await runDeletionSweep(5);
  ok('closing the account keeps that site\'s hosting while the old name points here', res.held === 1 && db.tables.presence_sites[0].netlify_site_id === 'nf1', JSON.stringify(res));
}

// ═══ 2. 06 #3: a hosting name missed at connect is claimed later, and the records are asked for ═══
{
  db.reset({ presence_sales_templates: [] });
  const s = site({ custom_domain: 'www.bakery.example' });
  ok('with hosting names off, nothing is claimed', (await N.claimHostingNameLater(s, HOST)) === '');
  Deno.env.set('HOSTING_DOMAIN', 'sites.studio.example'); Deno.env.set('AWS_ACCESS_KEY_ID', 'AKIDTEST'); Deno.env.set('AWS_SECRET_ACCESS_KEY', 'secret'); Deno.env.set('AWS_REGION', 'us-east-1');
  const want = N.hostingNameFor(SITE);
  W.aliases = [];
  const name = await N.claimHostingNameLater(s, HOST);
  ok('switched on later: the daily round claims the site\'s hosting name (held on the host, then its record)', name === want && W.aliases.includes(want) && W.rrsets.some((r) => r.name === want + '.' && r.values[0] === HOST + '.'), JSON.stringify({ name, aliases: W.aliases, rr: W.rrsets }));
  ok('…and asking again changes nothing', (await N.claimHostingNameLater(s, HOST)) === want && W.aliasWrites.length === 1);
  // the domain's www still names the host straight: right, but said, with the one change to make
  W.dns.set('www.bakery.example CNAME', [HOST]);
  const h = await D.domainHealth({ id: SITE, custom_domain: 'www.bakery.example', netlify_site_id: 'nf1' });
  ok('the Domain sheet says the records point straight at the host, and names the change', h.health === 'ok' && h.dns?.straight_to_host === true && h.message.includes(`point www.bakery.example at ${want} instead of ${HOST}`), JSON.stringify({ health: h.health, msg: h.message, dns: h.dns }));
  W.dns.set('www.bakery.example CNAME', [want]);
  const right = await D.domainHealth({ id: SITE, custom_domain: 'www.bakery.example', netlify_site_id: 'nf1' });
  ok('…pointed at the hosting name, it says nothing more', right.health === 'ok' && !right.dns?.straight_to_host && right.message === 'The records point at the site and the padlock is on.', JSON.stringify({ health: right.health, msg: right.message }));
  // the hosting name itself is the site's own name on the host: it never holds the hosting
  db.reset({ presence_sales_templates: db.tables.presence_sales_templates || [] });
  W.aliases = [want];
  W.dns.set(`${want} CNAME`, [HOST]);
  const own = await G.domainStillPointsHere(site());
  ok('the site\'s own hosting name on the studio\'s domain never keeps the hosting (it is let go first)', own.held === false, JSON.stringify(own));
}

unpin();
const passed = results.filter(Boolean).length;
console.log(`\n════ HOSTING (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
