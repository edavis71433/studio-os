// ── Builder items 359, 363, 364 and 490's first part: watched sites and domains ──────────
//   deno run --allow-read --allow-env --allow-net tests/presence/watched_domains_359_363_364_test.mjs
//
//   359  a site we only watch is probed on the 15-minute round: two misses tell the studio, never
//        the client, once per outage, and its answering again tells the studio too
//   363  the studio's own domain is read once a day: its reminders go once per rung, Health names
//        it; and each domain keeps one line on which email records answer
//   364  an AAAA record an old host left is a leftover; signed records at the registry are saved
//        and the Domains panel says to ask before moving who runs the records
//   490  a name with "&" stays "&" in an email's subject
// The database is fake_pgrst; the sites' addresses, the registry, the resolver and every email
// are answered here. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-06T18:00:00.000Z';
let restoreClock = pinClock(NOW);
const moveClock = (iso) => { restoreClock(); restoreClock = pinClock(iso); };
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('OPS_ALERT_EMAIL', 'ops@platform.test');
Deno.env.set('PLATFORM_REPLY_TO', 'studio@studio.test');
Deno.env.set('SITE_URL', 'https://app.samplestudio.test');
Deno.env.delete('AGENCY_SITE_ID');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const db = installFakePostgrest({});
const pg = globalThis.fetch;

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

const down = new Set(), sent = [];
let rdap = null, dns = {};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
Deno.resolveDns = async (_name, type) => (type === 'A' ? ['93.184.216.34'] : []);   // a name is answered here too, never by a real name server
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname.endsWith('.example')) return new Response(null, { status: down.has(u.hostname) ? 503 : 200 });
  if (u.hostname === 'api.resend.com') {
    let body = null; try { body = JSON.parse(String(init.body || '')); } catch { /* */ }
    sent.push({ to: Array.isArray(body?.to) ? body.to[0] : body?.to, subject: String(body?.subject || ''), html: String(body?.html || '') });
    return json({ id: 're_' + sent.length });
  }
  if (u.hostname === 'rdap.org') return rdap ? json(rdap) : json({}, 404);
  if (u.hostname === 'dns.google') {
    const name = u.searchParams.get('name'), type = u.searchParams.get('type');
    const NUM = { A: 1, CNAME: 5, MX: 15, TXT: 16, AAAA: 28 };
    return json({ Status: 0, Answer: (dns[`${name}|${type}`] || []).map((data) => ({ name: name + '.', type: NUM[type], data })) });
  }
  return pg(url, init);
};

const P = '../../supabase/functions/presence';
const HB = await import(`${P}/monitor/heartbeat.ts`);
const W = await import(`${P}/monitor/watched_uptime.ts`);
const OD = await import(`${P}/ops/own_domain.ts`);
const DH = await import(`${P}/lib/domain_health.ts`);
const R = await import(`${P}/lib/rdap.ts`);
const HC = await import(`${P}/lib/health_center.ts`);

// ═══ 490: plain names in subjects ═══
{
  const d = HB.studioDownEmail('https://pine-and-pour.example', true, 'Pine & Pour');
  const u = HB.studioUpEmail('https://pine-and-pour.example', 'Pine & Pour');
  const w = W.watchedDownEmail('https://pine-and-pour.example', 'Pine & Pour');
  ok('490: a hosted site’s down and up subjects keep "&"', d.subject === 'Pine & Pour: pine-and-pour.example isn’t answering' && u.subject === 'Pine & Pour: pine-and-pour.example is answering again', `${d.subject} | ${u.subject}`);
  ok('490: …and the html still escapes it', d.html.includes('Pine &amp; Pour'));
  ok('359: a watched site’s subject keeps "&" too, and says the client wasn’t emailed', w.subject === 'Pine & Pour: pine-and-pour.example isn’t answering' && /They have not been emailed by us/.test(w.html) && w.html.includes('Pine &amp; Pour'));
}

// ═══ 359: watched sites on the round ═══
const STUDIO = uuid('9'), WATCHED = uuid('1'), TRASHED = uuid('2'), ADDRESSED = uuid('3'), CLIENT = uuid('a');
function world() {
  return {
    presence_ops_state: [{ id: 1 }],
    presence_sites: [
      { id: WATCHED, client_id: CLIENT, edition: 'monitor', status: 'ready', last_published_at: null, custom_domain: null, netlify_site_id: null, uptime_ok: null, uptime_fail_streak: 0, uptime_checked_at: null },
      { id: TRASHED, client_id: uuid('b'), edition: 'monitor', status: 'ready', last_published_at: null, custom_domain: null, netlify_site_id: null, uptime_ok: null, uptime_fail_streak: 0, uptime_checked_at: null },
    ],
    presence_monitor_connections: [
      { site_id: WATCHED, url: 'https://pine-and-pour.example', domain: 'pine-and-pour.example', status: 'verified' },
      { site_id: TRASHED, url: 'https://old-shop.example', domain: 'old-shop.example', status: 'verified' },
    ],
    presence_agency_clients: [{ site_id: WATCHED, agency_id: 'ag1', status: 'active' }, { site_id: TRASHED, agency_id: 'ag1', status: 'trashed' }],
    presence_service_links: [{ customer_site_id: WATCHED, agency_site_id: STUDIO, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Sample Studio', email: 'studio@studio.test' }],
    clients: [{ id: CLIENT, name: 'Pine & Pour', email: 'owner@pine.test', contact_email: null, contact_id: null }],
    presence_plan_notices: [],
  };
}
const site = (id) => db.tables.presence_sites.find((s) => s.id === id);
{
  db.reset(world()); sent.length = 0; down.add('pine-and-pour.example'); down.add('old-shop.example');
  const r1 = await quiet(() => W.runWatchedUptime());
  ok('359: round one, a miss: checked, nobody told yet (one miss is forgiven)', r1.checked === 1 && r1.confirmed_down === 0 && sent.length === 0 && site(WATCHED).uptime_fail_streak === 1, JSON.stringify(r1));
  ok('359: a site in the Trash is left alone', site(TRASHED).uptime_checked_at === null && !site(TRASHED).uptime_ok);
  moveClock('2026-12-06T18:15:00.000Z');
  const r2 = await quiet(() => W.runWatchedUptime());
  const toStudio = sent.filter((m) => m.to === 'studio@studio.test');
  ok('359: round two, the second miss: the studio is told, once', r2.confirmed_down === 1 && toStudio.length === 1 && toStudio[0].subject === 'Pine & Pour: pine-and-pour.example isn’t answering', JSON.stringify(sent.map((m) => m.to + ' ' + m.subject)));
  ok('359: the client is never emailed, and nothing goes on their bell', !sent.some((m) => m.to === 'owner@pine.test') && !(db.tables.presence_plan_notices || []).length);
  moveClock('2026-12-06T18:30:00.000Z');
  await quiet(() => W.runWatchedUptime());
  ok('359: still down: nothing more', sent.length === 1);
  down.delete('pine-and-pour.example'); moveClock('2026-12-06T18:45:00.000Z');
  const r4 = await quiet(() => W.runWatchedUptime());
  ok('359: answering again: the studio hears it, once', r4.recovered === 1 && sent.length === 2 && sent[1].subject === 'Pine & Pour: pine-and-pour.example is answering again' && site(WATCHED).uptime_ok === true);
  // the hosted round runs the watched sites at its end, and says how many
  db.reset({ ...world(), presence_sites: world().presence_sites }); sent.length = 0;
  const hb = await quiet(() => HB.runUptimeHeartbeat(25));
  ok('359: the hosted round checks the watched sites too', hb.watched === 1 && hb.watched_down === 0, JSON.stringify(hb));
  // builder item 361: a site whose address was given on its card, with no verified connection, is watched too
  const w = world();
  w.presence_sites.push({ id: ADDRESSED, client_id: uuid('c'), edition: 'monitor', status: 'ready', last_published_at: null, custom_domain: 'maple-lane.example', netlify_site_id: null, uptime_ok: null, uptime_fail_streak: 0, uptime_checked_at: null });
  w.presence_agency_clients.push({ site_id: ADDRESSED, agency_id: 'ag1', status: 'active' });
  db.reset(w); sent.length = 0; down.add('maple-lane.example');
  const r5 = await quiet(() => W.runWatchedUptime());
  ok('361: an address given on the card is checked on the round', r5.checked === 2 && site(ADDRESSED).uptime_fail_streak === 1, JSON.stringify(r5));
  // builder item 836 (which finishes 652): an address saved in the watched-site record (Add a customer, "watch it")
  // and not proven yet shows on Sites, which says it is checked every 15 minutes; no round ever visited it
  const SAVED = uuid('4'), INSIDE = uuid('5'), w2 = world();
  for (const id of [SAVED, INSIDE]) {
    w2.presence_sites.push({ id, client_id: uuid('d'), edition: 'monitor', status: 'ready', last_published_at: null, custom_domain: null, netlify_site_id: null, uptime_ok: null, uptime_fail_streak: 0, uptime_checked_at: null });
    w2.presence_agency_clients.push({ site_id: id, agency_id: 'ag1', status: 'active' });
  }
  w2.presence_monitor_connections.push({ site_id: SAVED, url: 'https://fig-tree.example/', domain: 'fig-tree.example', status: 'pending' }, { site_id: INSIDE, url: 'https://inside.example/', domain: 'inside.example', status: 'pending' });
  Object.defineProperty(Deno, 'resolveDns', { configurable: true, value: async (host) => (host === 'inside.example' ? ['10.0.0.5'] : ['93.184.216.34']) });
  w2.presence_service_links.push({ customer_site_id: SAVED, agency_site_id: STUDIO, status: 'active', created_at: '2026-11-01T00:00:00Z' });
  db.reset(w2); sent.length = 0; down.add('fig-tree.example');
  const r6 = await quiet(() => W.runWatchedUptime());
  ok('836: a saved address nobody has proven yet is checked on the round, as its Sites card says', r6.checked === 2 && site(SAVED).uptime_fail_streak === 1 && !!site(SAVED).uptime_checked_at, JSON.stringify([r6, site(SAVED).uptime_fail_streak]));
  ok('836: …but one that leads inside a private network is never visited, nor called down', !site(INSIDE).uptime_checked_at && site(INSIDE).uptime_fail_streak === 0, JSON.stringify(site(INSIDE)));
  moveClock('2026-12-06T19:00:00.000Z');
  const r7 = await quiet(() => W.runWatchedUptime());
  const { siteState } = await import(`${P}/lib/site_live.ts`);
  const said = siteState(site(SAVED), site(SAVED));
  ok('836: …and a second miss tells the studio once, never the client, and Sites says it is down (652)', r7.confirmed_down === 1 && sent.length === 1 && sent[0].to === 'studio@studio.test' && said.down === true && said.words === 'Not answering, hosted elsewhere', JSON.stringify([r7, sent.map((m) => m.to), said]));
}

// ═══ 361: a site on its own host takes its address from its Sites card ═══
{
  const S = await import(`${P}/agency/sites.ts`);
  const member = { agency_id: 'ag1', member_id: uuid('6'), email: 'studio@studio.test', role: 'owner', agency_name: 'Sample Studio' };
  const principal = { kind: 'staff', userId: uuid('7'), email: 'studio@studio.test', jwt: 'x', requestId: 't' };
  const deps = { gather: async () => ({}), ownSite: async () => null };
  const post = async (id, address, who = member) => { const r = await quiet(() => S.handleAgencySites(new Request('https://fn.test/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address }) }), `/agency/sites/${id}/address`, 'POST', who, principal, {}, deps)); return { status: r.status, body: await r.json() }; };
  const w = world();
  w.presence_sites.push({ id: uuid('4'), client_id: uuid('d'), edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z', custom_domain: 'taken.example', netlify_site_id: 'nf4' });
  w.presence_agency_clients.push({ site_id: uuid('4'), agency_id: 'ag1', status: 'active' });
  db.reset(w);
  const a = await post(WATCHED, 'https://www.Pine-And-Pour.example/menu');
  ok('361: an address is saved as the site’s domain, its watch to start soon', a.status === 200 && a.body.data.domain === 'www.pine-and-pour.example' && site(WATCHED).custom_domain === 'www.pine-and-pour.example' && site(WATCHED).domain_checked_at === null, JSON.stringify(a));
  const b = await post(WATCHED, 'not a website');
  ok('361: a typed thing that isn’t an address is refused with a sentence', b.status === 400 && b.body.message === 'Type their website’s address, like pineandpour.com.');
  const c = await post(WATCHED, 'taken.example');
  ok('361: an address already on another site here is refused', c.status === 409 && c.body.error === 'taken_here');
  const d = await post(uuid('4'), 'other.example');
  ok('361: a site hosted here connects its domain in the editor instead', d.status === 409 && d.body.error === 'hosted_here');
  const e = await post(WATCHED, 'other.example', { ...member, role: 'viewer' });
  ok('361: a seat that can’t manage clients is refused', e.status === 403);
  const f = await post(uuid('8'), 'other.example');
  ok('361: a site not on the studio’s list is not theirs', f.status === 404);
  // builder item 649, live Dec 7: a saved address couldn't be changed or taken off. Now it can, and
  // what the daily watch learned about the old one goes with it
  const del = async (id, who = member) => { const r = await quiet(() => S.handleAgencySites(new Request('https://fn.test/x', { method: 'DELETE' }), `/agency/sites/${id}/address`, 'DELETE', who, principal, {}, deps)); return { status: r.status, body: await r.json() }; };
  Object.assign(site(WATCHED), { domain_registrar: 'Sample Registrar', domain_expires_at: '2027-08-13T04:00:00Z', domain_registered_name: 'pine-and-pour.example', domain_lookup_status: 'ok', domain_checked_at: '2026-12-06T10:00:00Z' });
  const g = await post(WATCHED, 'www.pine-and-pour.example');
  ok('649: the same address again keeps what was learned about it', g.status === 200 && site(WATCHED).domain_expires_at === '2027-08-13T04:00:00Z' && site(WATCHED).domain_registrar === 'Sample Registrar', JSON.stringify(site(WATCHED)));
  const h = await post(WATCHED, 'maple-and-oak.example');
  ok('649: a changed address is saved, and the old one’s renewal date and company go with it', h.status === 200 && site(WATCHED).custom_domain === 'maple-and-oak.example' && site(WATCHED).domain_expires_at === null && site(WATCHED).domain_registrar === '' && site(WATCHED).domain_registered_name === null && site(WATCHED).domain_lookup_status === null && site(WATCHED).domain_checked_at === null, JSON.stringify(site(WATCHED)));
  Object.assign(site(WATCHED), { domain_expires_at: '2027-03-01T00:00:00Z', domain_registrar: 'Other Registrar' });
  const i = await del(WATCHED);
  ok('649: Remove takes the address off, and what was learned about it', i.status === 200 && i.body.data.removed === 'maple-and-oak.example' && site(WATCHED).custom_domain === null && site(WATCHED).domain_expires_at === null && site(WATCHED).domain_registrar === '', JSON.stringify(i));
  const j = await del(WATCHED);
  ok('649: removing it again changes nothing and says so', j.status === 200 && j.body.data.removed === null);
  const k = await del(WATCHED, { ...member, role: 'viewer' }), l = await del(uuid('4'));
  ok('649: Remove is refused to a seat that can’t manage clients, and on a site hosted here', k.status === 403 && l.status === 409 && l.body.error === 'hosted_here' && site(uuid('4')).custom_domain === 'taken.example');
}

// ═══ 363: the studio's own domain ═══
{
  ok('363: the own domain comes from the app’s address', OD.ownDomainName('https://app.samplestudio.test') === 'samplestudio.test' && OD.ownDomainName('https://studio-os.netlify.app') === null && OD.ownDomainName('http://localhost:8000') === null);
  const m = OD.mailWords(['mx1.mail.test'], ['v=spf1 include:mail.test ~all'], []);
  ok('363: one line on the email records, with a plain sentence for the missing one', m.has && m.spf && !m.dmarc && m.words === 'Email runs here, but it has no DMARC record, which tells inboxes what to do with fakes.');
  ok('363: …all set, and no email at all', OD.mailWords(['mx'], ['v=spf1 -all'], ['v=DMARC1; p=none']).words === 'Email runs here and is protected: SPF and DMARC are both set.' && OD.mailWords([], [], []).words === 'No email runs on this domain.');
  // live Dec 7: a domain whose only mail record is the null one, RFC 7505's "0 .", takes no email
  const nullMx = DH.recordsFromAnswer('example.com', 'MX', [{ name: 'example.com.', type: 15, data: '0 .' }]);
  ok('363: the null mail record, as the lookup hands it back, is no email', nullMx.length === 1 && DH.mailHosts(nullMx).length === 0 && OD.mailWords(nullMx, ['v=spf1 -all'], ['v=DMARC1; p=reject']).words === 'No email runs on this domain.' && !OD.mailWords(nullMx, [], []).has);
  ok('363: real mail hosts still count, with or without their number', DH.mailHosts(['0 ', '0 .', '.', '', '10 mx.mail.test', 'mx2.mail.test']).join('|') === '10 mx.mail.test|mx2.mail.test');
  db.reset({ presence_ops_state: [{ id: 1 }] }); sent.length = 0;
  rdap = { ldhName: 'samplestudio.test', status: ['client transfer prohibited'], events: [{ eventAction: 'expiration', eventDate: '2026-12-20T00:00:00Z' }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Sample Registrar']]] }] };
  dns = { 'samplestudio.test|MX': ['10 mx1.mail.test.'], 'samplestudio.test|TXT': ['"v=spf1 include:mail.test ~all"'], '_dmarc.samplestudio.test|TXT': [] };
  moveClock(NOW);
  const n1 = await quiet(() => OD.runOwnDomainWatch(NOW));
  const saved = db.tables.presence_ops_state[0].own_domain;
  ok('363: 14 days out: the 15-day reminder goes to the platform’s alerts address', n1 === 1 && sent.length === 1 && sent[0].to === 'ops@platform.test' && sent[0].subject === 'samplestudio.test expires in 13 days', JSON.stringify(sent));
  ok('363: what it saw is kept: expiry, registrar, the email line, the reminder', saved && saved.domain === 'samplestudio.test' && saved.expires_at.startsWith('2026-12-20') && saved.mail.words.includes('no DMARC record') && Object.keys(saved.told).length === 1);
  const n2 = await quiet(() => OD.runOwnDomainWatch('2026-12-06T23:00:00.000Z'));
  ok('363: read once a day', n2 === 0 && sent.length === 1);
  moveClock('2026-12-07T19:00:00.000Z');
  const n3 = await quiet(() => OD.runOwnDomainWatch('2026-12-07T19:00:00.000Z'));
  ok('363: the next day, the same rung isn’t sent again', n3 === 0 && sent.length === 1);
  const line = OD.ownDomainLine(saved, NOW);
  ok('363: Health names it, and inside 30 days it needs a look', line.soon && line.words.startsWith('samplestudio.test, the studio’s own, expires in 13 days'));
  const area = HC.summarizeHealthCenter({ nowIso: NOW, cronLastRunAt: NOW, secretsMissingRequired: [], domainsWatched: 0, domainsExpiringSoon: 0, ownDomain: line, billing: { active: 0, paused: 0, lapsed: 0 }, aiConfigured: true, aiOpsThisMonth: 0, emailConfigured: true, sitesLive: 0, notices: 0, failedPublishes: 0 }).areas.find((a) => a.key === 'domains');
  ok('363: Health’s Domains area says it, never "No custom domains to watch"', area && area.state === 'attention' && area.detail.startsWith('samplestudio.test, the studio’s own') && area.detail.includes('No client domain to watch yet.'), JSON.stringify(area));
  const far = OD.ownDomainLine({ ...saved, expires_at: '2027-03-03T00:00:00Z' }, NOW);
  ok('363: further off: when it renews, all well', !far.soon && far.words === 'samplestudio.test, the studio’s own, renews Mar 2, 2027 at Sample Registrar.');
  // builder item 657 (Dec 12 live check): Health's line read "NameCheap, Inc..", with two stops
  const inc = OD.ownDomainLine({ ...saved, expires_at: '2027-03-03T00:00:00Z', registrar: 'NameCheap, Inc.' }, NOW);
  const incSoon = OD.ownDomainLine({ ...saved, registrar: 'NameCheap, Inc.' }, NOW);
  ok('657: a registrar whose name ends in a stop gets no second one', inc.words === 'samplestudio.test, the studio’s own, renews Mar 2, 2027 at NameCheap, Inc.' && incSoon.words.endsWith('at NameCheap, Inc.') && !incSoon.words.includes('..'), inc.words + ' | ' + incSoon.words);
  // builder item 860: the reminder counts as Domains does: at 4:30 PM on Dec 18 one that ends at 4 PM on the 20th has two days
  db.reset({ presence_ops_state: [{ id: 1 }] }); sent.length = 0;
  rdap.events[0].eventDate = '2026-12-21T00:00:00Z';
  moveClock('2026-12-19T00:30:00.000Z');
  await quiet(() => OD.runOwnDomainWatch('2026-12-19T00:30:00.000Z'));
  ok('860: the studio’s own domain: two days before, the reminder says 2 days, not tomorrow', sent.length === 1 && sent[0].subject === 'samplestudio.test expires in 2 days', JSON.stringify(sent.map((s) => s.subject)));
  moveClock(NOW);
  rdap = null;
}

// ═══ 364: an AAAA record an old host left, and signed records ═══
{
  const ours = new Set(['75.2.60.5']), ours6 = new Set(['2600:1f18::1']);
  const left = DH.nameCheckFrom('bakery.example', 'bakery.netlify.app', [], ['75.2.60.5'], ours, '', ['2001:db8::7', '2600:1f18::1'], ours6);
  ok('364: an old IPv6 record on a name that points here is a leftover; Netlify’s own is not', left.points && JSON.stringify(left.leftovers) === '["2001:db8::7"]', JSON.stringify(left));
  ok('364: a name that doesn’t point here yet has no leftovers to name', DH.nameCheckFrom('bakery.example', null, [], ['1.2.3.4'], ours, '', ['2001:db8::7'], ours6).leftovers.length === 0);
  ok('364: …nor one reached through a CNAME', DH.nameCheckFrom('www.bakery.example', 'bakery.netlify.app', ['bakery.netlify.app'], [], ours, '', ['2001:db8::7'], ours6).leftovers.length === 0);
  const lines = DH.domainChecklist({ domain: 'bakery.example', names: [left], padlockOn: true, padlockNames: ['bakery.example'], serving: null });
  ok('364: the checklist says which record to delete, and why', lines.some((l) => l.words === 'An old IPv6 record is still on bakery.example: delete the AAAA record 2001:db8::7 at the provider, or many phones reach the old site'), JSON.stringify(lines.map((l) => l.words)));
  ok('364: signed records are saved with the lookup', R.lookupPatch({ status: 'ok', name: 'bakery.example', info: { registrar: 'X', expires_at: null }, facts: { lock: true, dns_host: '', nameservers: [], statuses: [], registered_at: null, dnssec: true } }).domain_signed === true);
  const warn = R.registryWarnings({ lock: true, statuses: ['client transfer prohibited'], signed: true });
  ok('364: and the panel says to ask before moving who runs the records', warn.some((w) => w.key === 'signed' && w.words.startsWith('Signed records are on at the registry. Ask before changing who runs the records')));
  ok('364: unsigned, nothing is said', !R.registryWarnings({ lock: true, statuses: [], signed: false }).some((w) => w.key === 'signed'));
}

restoreClock();
const failed = results.filter((r) => !r.p);
console.log(`\n════ WATCHED SITES AND DOMAINS (359, 363, 364, 490): ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
