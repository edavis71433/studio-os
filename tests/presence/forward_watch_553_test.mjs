// ── Builder item 553: a forwarding domain is watched, and a stuck padlock says which record blocks it ──
//   deno run --allow-read --allow-env tests/presence/forward_watch_553_test.mjs
// Whole-product check of Nov 29 2026, going-live gap 8: a second domain that forwards to a site
// (a client's old name) had no renewal watch and no padlock watch, and a padlock stuck for a day
// gave no reason, though one known cause can be read from the domain: a "who may issue
// certificates" record (CAA) that doesn't name Let's Encrypt.
// The pure rules first, then the real daily check against a stubbed registry, DNS, host,
// database and email, then what Home and the Domains page make of what it saved. No outside
// call leaves.
import { pinClock } from './clock.mjs';
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY', SITE_URL: 'https://app.example', RESEND_KEY: 're_test_unused', NETLIFY_AUTH_TOKEN: 'nf-test', OPS_ALERT_EMAIL: 'ops@platform.example' })) Deno.env.set(k, v);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
const P = '../../supabase/functions/presence';

const { caaIssuers, caaBlocksLetsEncrypt, caaBlock, caaMemo, caaWords } = await import(`${P}/lib/caa.ts`);
const { forwardGroups, certCovers, forwardPadlock, forwardExpiryWords, forwardChecksOf, FORWARDS_PER_ROUND } = await import(`${P}/lib/forward_watch.ts`);
const { buildNeedsYou } = await import(`${P}/agency/needs_you.ts`);
const { buildDomains } = await import(`${P}/agency/sites.ts`);

const NOW = '2026-11-11T12:00:00.000Z';

// ═══ the record that says who may issue a padlock ═══
ok('the issuers come from the issue records only, tidied', JSON.stringify(caaIssuers(['0 issue "Sectigo.com"', '0 issuewild "digicert.com"', '0 iodef "mailto:a@b.example"', '128 issue "letsencrypt.org; validationmethods=http-01"'])) === '["sectigo.com","letsencrypt.org"]');
ok('records that name Let’s Encrypt don’t block it', !caaBlocksLetsEncrypt(['0 issue "letsencrypt.org"', '0 issue "sectigo.com"']));
ok('records that name only another issuer block it', caaBlocksLetsEncrypt(['0 issue "sectigo.com"']));
ok('an empty issue record forbids everyone', caaBlocksLetsEncrypt(['0 issue ";"']));
ok('no issue record at all (only a wildcard or report one) blocks nothing', !caaBlocksLetsEncrypt(['0 issuewild "sectigo.com"', '0 iodef "mailto:a@b.example"']) && !caaBlocksLetsEncrypt([]));
{
  const asked = [];
  const zone = { 'bistro.example': ['0 issue "digicert.com"'], 'other.example': ['0 issue "letsencrypt.org"'], 'broken.example': null };
  const at = async (n) => { asked.push(n); return n in zone ? zone[n] : []; };
  const b = await caaBlock('www.bistro.example', at);
  ok('the name has none, so its parent decides', b && b.at === 'bistro.example' && JSON.stringify(b.issuers) === '["digicert.com"]' && JSON.stringify(asked) === '["www.bistro.example","bistro.example"]', JSON.stringify({ b, asked }));
  ok('a parent that allows Let’s Encrypt blocks nothing', (await caaBlock('www.other.example', at)) === null);
  ok('a lookup that fails says nothing rather than guess', (await caaBlock('broken.example', at)) === null);
  ok('the top of the name is never asked', (asked.length = 0, await caaBlock('plain.example', at)) === null && !asked.includes('example'));
  const memoAsked = [];
  const memo = caaMemo(async (n) => { memoAsked.push(n); return []; });
  await caaBlock('www.shop.example', memo); await caaBlock('shop.example', memo);
  ok('one check asks each name once', JSON.stringify(memoAsked) === '["www.shop.example","shop.example"]', JSON.stringify(memoAsked));
  ok('the words name the record’s place, who it allows, and who to ask', caaWords({ at: 'bistro.example', issuers: ['digicert.com'] }, 'GoDaddy') === 'A record at bistro.example lets only digicert.com issue its padlock. Ask GoDaddy to allow Let’s Encrypt.');
  ok('…and read plainly when it allows no one or the company isn’t known', caaWords({ at: 'a.example', issuers: [] }, null) === 'A record at a.example lets no one issue its padlock. Ask whoever keeps its records to allow Let’s Encrypt.');
}

// ═══ the forwards ═══
ok('a name and its "www." twin are one forward, in order, tidied', JSON.stringify(forwardGroups(['www.old.example', 'OLD.example.', 'b.example'])) === '[{"domain":"b.example","names":["b.example"]},{"domain":"old.example","names":["old.example","www.old.example"]}]');
ok(`at most ${FORWARDS_PER_ROUND} a site a round`, forwardGroups(['a.ex', 'b.ex', 'c.ex', 'd.ex', 'e.ex', 'f.ex', 'g.ex']).length === 5 && FORWARDS_PER_ROUND === 5);
ok('the padlock covers a name by itself or by a wildcard one level up', certCovers(['old.example'], 'old.example') && certCovers(['*.old.example'], 'www.old.example') && !certCovers(['*.old.example'], 'a.b.old.example') && !certCovers(['*.old.example'], 'old.example'));
{
  const pad = (o) => forwardPadlock({ pointing: ['old.example'], certOn: true, certNames: ['bistro.example'], prevSince: null, nowIso: NOW, ...o });
  ok('pointing here and not covered: waiting, and the clock starts', JSON.stringify(pad({})) === JSON.stringify({ padlock: 'waiting', pending_since: NOW }));
  ok('…and keeps running from yesterday', pad({ prevSince: '2026-11-09T00:00:00Z' }).pending_since === '2026-11-09T00:00:00Z');
  ok('covered: on, no clock', JSON.stringify(pad({ certNames: ['bistro.example', 'old.example'] })) === JSON.stringify({ padlock: 'on', pending_since: null }));
  ok('a padlock that lists no names is taken as covering them', pad({ certNames: [] }).padlock === 'on');
  ok('no padlock at all: waiting', pad({ certOn: false, certNames: [] }).padlock === 'waiting');
  ok('not pointing here: the client’s side, no clock', JSON.stringify(pad({ pointing: [] })) === JSON.stringify({ padlock: 'not_pointing', pending_since: null }));
}
{
  const w = forwardExpiryWords('old.example', 'bistro.example', 7, 'GoDaddy');
  ok('the reminder names the forward, where it sends visitors, and the registrar', w.headline === 'Your other domain expires in 7 days' && w.body.startsWith('old.example, which sends visitors on to bistro.example, expires in 7 days at GoDaddy.'));
  ok('…says what stops and that letting it go is fine, and the website isn’t affected', /old links and bookmarks working/.test(w.after) && /you can let it go/.test(w.after) && /bistro\.example isn’t affected/.test(w.after));
  const gone = forwardExpiryWords('old.example', 'bistro.example', -2, '');
  ok('after it lapses: has expired, old links stop now, usually still renewable', gone.when === 'has expired' && /stop working now/.test(gone.after) && /about 30 days/.test(gone.after));
  ok('the words carry no dashes or brackets', ![w.body, gone.body].some((x) => /[—–()]/.test(x)));
}
ok('saved forwards are read without trusting them', JSON.stringify(forwardChecksOf([{ domain: 'Old.example', padlock: 'weird', lookup: 'x' }, null, 'x', { names: [] }])) === JSON.stringify([{ domain: 'old.example', names: ['old.example'], lookup: 'failed', expires_at: null, registrar: '', padlock: 'not_pointing', pending_since: null, blocked_by: null, checked_at: '' }]) && forwardChecksOf(null).length === 0);

// ═══ the real daily check, against stubs ═══
const STUDIO = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc';
const SITE = { id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', client_id: CLIENT, custom_domain: 'bistro.example', netlify_site_id: 'nf1', edition: 'presence', cert_pending_since: null };
const POINTS = { a: ['75.2.60.5'] }, POINTS_WWW = { cname: 'bistro.netlify.app.' };
let w;
function reset(over = {}) {
  w = {
    rdap: { 'bistro.example': { expires: '2027-06-01T00:00:00Z' }, 'old.example': { expires: '2026-11-18T00:00:00Z' } },
    dns: { 'bistro.example': POINTS, 'www.bistro.example': POINTS_WWW, 'old.example': POINTS, 'www.old.example': POINTS_WWW },
    caa: { 'old.example': ['0 issue "sectigo.com"', '0 iodef "mailto:security@old.example"'] },
    aliases: ['www.bistro.example', 'old.example', 'www.old.example'], siteFails: false,
    ssl: { state: 'issued', domains: ['bistro.example', 'www.bistro.example'], expires_at: '2027-02-01T00:00:00Z' },
    patches: [], notices: [], dismissed: [], emails: [], reask: 0, rdapAsked: [], caaAsked: [], ...over,
  };
}
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'rdap.org') {
    const name = decodeURIComponent(u.pathname.split('/').pop()); w.rdapAsked.push(name);
    const r = w.rdap[name]; if (!r) return reply({ errorCode: 404 }, 404);
    return reply({ events: [{ eventAction: 'expiration', eventDate: r.expires }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', r.registrar || 'GoDaddy']]] }] });
  }
  if (u.hostname === 'dns.google') {
    const name = String(u.searchParams.get('name') || '').toLowerCase(), type = u.searchParams.get('type');
    if (type === 'CAA') {
      w.caaAsked.push(name);
      const recs = w.caa[name];
      if (recs === 'fail') return reply({ Status: 2 });
      return reply({ Status: 0, Answer: (recs || []).map((data) => ({ name: name + '.', type: 257, data })) });
    }
    if ((w.dnsFails || []).includes(name)) return reply({ Status: 2 });
    const d = w.dns[name] || {};
    if (type === 'CNAME') return reply({ Status: 0, Answer: d.cname ? [{ name: name + '.', type: 5, data: d.cname }] : [] });
    if (type === 'A') return reply({ Status: 0, Answer: (d.a || []).map((ip) => ({ name: name + '.', type: 1, data: ip })) });
    return reply({ Status: 0, Answer: [] });
  }
  if (u.hostname === 'api.netlify.com') {
    if (u.pathname.endsWith('/ssl') && method === 'POST') { w.reask++; return reply({}); }
    if (u.pathname.endsWith('/ssl')) return reply(w.ssl);
    if (w.siteFails) return reply({ message: 'busy' }, 503);
    return reply({ id: 'nf1', name: 'bistro', default_domain: 'bistro.netlify.app', custom_domain: SITE.custom_domain, domain_aliases: w.aliases });
  }
  if (u.hostname === 'api.resend.com') { w.emails.push(JSON.parse(init.body)); return reply({ id: 'em' }); }
  if (u.hostname !== 'stub.local') return reply({}, 404);   // the pages at the domains: nothing to compare
  const table = u.pathname.replace('/rest/v1/', ''); const q = decodeURIComponent(u.search);
  if (table === 'presence_sites' && method === 'PATCH') { w.patches.push(JSON.parse(init.body)); return reply([]); }
  if (table === 'presence_sites') return reply([{ id: STUDIO, client_id: 'studio-client' }]);
  if (table === 'presence_plan_notices' && method === 'POST') { const b = JSON.parse(init.body); if (w.notices.some((n) => n.period === b.period)) return reply([]); w.notices.push(b); return reply([{ id: 'n' + w.notices.length }]); }
  if (table === 'presence_plan_notices' && method === 'PATCH') { w.dismissed.push(q); return reply([]); }
  if (table === 'clients') return reply([{ email: 'owner@bistro.example', name: 'Bistro' }]);
  if (table === 'presence_service_links') return reply([{ agency_site_id: STUDIO }]);
  if (table === 'presence_identity') return reply([{ business_name: 'The Studio', email: q.includes(STUDIO) ? 'studio@studio.example' : '' }]);
  return reply([]);
};
const { checkOneDomain } = await import(`${P}/commerce/lifecycle.ts`);
const quiet = async (fn) => { const e = console.error, wn = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = wn; console.log = l; } };
const mailsTo = (to) => w.emails.filter((m) => [].concat(m.to).includes(to));
// the platform's email is sent without waiting for it, so a check lets it land before counting
const settle = () => new Promise((res) => setTimeout(res, 40));
const BLOCKED_OLD = 'A record at old.example lets only sectigo.com issue its padlock. Ask GoDaddy to allow Let’s Encrypt.';

const restoreClock = pinClock(NOW);
try {
  // ── a forward 7 days from lapsing, pointing here, its padlock kept off by a record ──
  reset();
  const r = await quiet(() => checkOneDomain(SITE, NOW));
  await settle();
  const p = w.patches[0] || {};
  const f = (p.forward_checks || [])[0] || {};
  ok('the forward is looked up in the same round as the main domain', JSON.stringify(w.rdapAsked) === '["bistro.example","old.example"]', JSON.stringify(w.rdapAsked));
  ok('what the round saw is saved on the site, a name and its twin as one', (p.forward_checks || []).length === 1 && f.domain === 'old.example' && JSON.stringify(f.names) === '["old.example","www.old.example"]' && f.lookup === 'ok' && f.expires_at === '2026-11-18T00:00:00.000Z' && f.registrar === 'GoDaddy' && f.checked_at === NOW, JSON.stringify(p.forward_checks));
  ok('its padlock waits, the clock starts, and the record that blocks it is named with who to ask', f.padlock === 'waiting' && f.pending_since === NOW && f.blocked_by === BLOCKED_OLD, JSON.stringify(f));
  ok('the padlock is asked for again, once', w.reask === 1 && r.reasked === true);
  ok('the main padlock is on, so it has no blocking record', 'cert_blocked_by' in p && p.cert_blocked_by === null && p.cert_pending_since === null);
  const n = w.notices.find((x) => x.period === 'exp:old.example:2026-11-18:7');
  ok('the forward gets the 7-day reminder (six days and a half left), keyed by its own name', !!n && n.kind === 'domain_expiry' && n.headline === 'Your other domain expires in 6 days' && /sends visitors on to bistro\.example/.test(n.body) && w.notices.length === 1, JSON.stringify(w.notices.map((x) => x.period)));
  ok('the client and the studio are emailed, the forward named as one', mailsTo('owner@bistro.example').some((m) => m.subject === 'Your domain old.example expires in 6 days' && /which sends visitors on to <strong>bistro\.example<\/strong>/.test(m.html)) && mailsTo('studio@studio.example').some((m) => /old\.example expires in 6 days/.test(m.subject)), JSON.stringify(w.emails.map((m) => [m.to, m.subject])));
  ok('the platform isn’t told: a forward’s lapse stops old links, not the website', mailsTo('ops@platform.example').length === 0);
  ok('only the forward’s own older reminders are put away', w.dismissed.length === 1 && /period=like\.exp:old\.example:%/.test(w.dismissed[0]), JSON.stringify(w.dismissed));
  ok('the run says a reminder went out', r.warned === true);

  // ── the next day: the clock keeps running, and nothing is said twice ──
  const before = w.emails.length, notices = w.notices.length;
  w.patches = []; w.reask = 0;
  await quiet(() => checkOneDomain({ ...SITE, forward_checks: p.forward_checks }, '2026-11-12T12:00:00.000Z'));
  const f2 = (w.patches[0].forward_checks || [])[0] || {};
  ok('the next day the forward’s padlock clock runs on from yesterday', f2.pending_since === NOW && f2.padlock === 'waiting');
  ok('…and the same rung is never said twice', w.notices.length === notices && w.emails.length === before);

  // ── the main padlock waits, kept off by a record at the registered name ──
  reset({ aliases: [], ssl: { state: 'pending', domains: [] }, caa: { 'bistro.example': ['0 issue "digicert.com"'] }, rdap: { 'bistro.example': { expires: '2027-06-01T00:00:00Z' } } });
  await quiet(() => checkOneDomain({ ...SITE, custom_domain: 'www.bistro.example' }, NOW));
  const pm = w.patches[0] || {};
  ok('a waiting main padlock names the record and who to ask', pm.cert_pending_since === NOW && pm.cert_blocked_by === 'A record at bistro.example lets only digicert.com issue its padlock. Ask GoDaddy to allow Let’s Encrypt.', JSON.stringify(pm.cert_blocked_by));
  ok('…asking each name’s record once', JSON.stringify(w.caaAsked) === '["www.bistro.example","bistro.example"]', JSON.stringify(w.caaAsked));
  ok('a site with no forwards saves an empty list, and its padlock is asked for once', JSON.stringify(pm.forward_checks) === '[]' && w.reask === 1);

  // ── the record can't be read: nothing guessed ──
  reset({ aliases: [], ssl: { state: 'pending', domains: [] }, caa: { 'bistro.example': 'fail', 'www.bistro.example': 'fail' } });
  await quiet(() => checkOneDomain(SITE, NOW));
  ok('a record that can’t be read gives no reason, and the padlock is still asked for', w.patches[0].cert_blocked_by === null && w.reask === 1);

  // ── a record that allows Let’s Encrypt among others: not the cause ──
  reset({ aliases: [], ssl: { state: 'pending', domains: [] }, caa: { 'bistro.example': ['0 issue "letsencrypt.org"', '0 issue "digicert.com"'] } });
  await quiet(() => checkOneDomain(SITE, NOW));
  ok('a record that names Let’s Encrypt isn’t blamed', w.patches[0].cert_blocked_by === null);

  // ── the main padlock waits because of a forward’s record (one padlock covers every name) ──
  reset({ ssl: { state: 'pending', domains: [] } });
  await quiet(() => checkOneDomain(SITE, NOW));
  ok('the main padlock waiting on a forward’s record names that record', w.patches[0].cert_blocked_by === BLOCKED_OLD && w.reask === 1, JSON.stringify([w.patches[0].cert_blocked_by, w.reask]));

  // ── a forward under the main domain's own registration: one reminder, the main one ──
  reset({ aliases: ['shop.bistro.example'], dns: { 'bistro.example': POINTS, 'shop.bistro.example': POINTS_WWW }, rdap: { 'bistro.example': { expires: '2026-11-18T00:00:00Z' } },
    ssl: { state: 'issued', domains: ['bistro.example', 'www.bistro.example', 'shop.bistro.example'], expires_at: '2027-02-01T00:00:00Z' } });
  await quiet(() => checkOneDomain(SITE, NOW));
  await settle();
  const sf = (w.patches[0].forward_checks || [])[0] || {};
  ok('a forward registered under the main name is watched for its padlock', sf.domain === 'shop.bistro.example' && sf.padlock === 'on' && sf.lookup === 'ok');
  ok('…but its renewal is the main domain’s, said once, with the platform told at 7 days', JSON.stringify(w.notices.map((x) => x.period)) === '["exp:bistro.example:2026-11-18:7"]' && mailsTo('ops@platform.example').length === 1, JSON.stringify(w.notices.map((x) => x.period)));

  // ── a forward that doesn't point here: the client's side, nothing asked ──
  reset({ aliases: ['far.example'], dns: { 'bistro.example': POINTS, 'www.bistro.example': POINTS_WWW }, rdap: { 'bistro.example': { expires: '2027-06-01T00:00:00Z' }, 'far.example': { expires: '2027-06-01T00:00:00Z' } } });
  await quiet(() => checkOneDomain(SITE, NOW));
  const ff = (w.patches[0].forward_checks || [])[0] || {};
  ok('a forward that doesn’t point here: no clock, no asking, no record read', ff.padlock === 'not_pointing' && ff.pending_since === null && w.reask === 0 && w.caaAsked.length === 0);

  // ── many forwards: five a round ──
  const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => `${x}.example`);
  reset({ aliases: many, rdap: Object.fromEntries([['bistro.example', { expires: '2027-06-01T00:00:00Z' }], ...many.map((d) => [d, { expires: '2027-06-01T00:00:00Z' }])]) });
  await quiet(() => checkOneDomain(SITE, NOW));
  // builder item 747: past five, the day's window moves along, so each forward is watched in turn
  const asked = w.rdapAsked.slice(1);
  ok('five forwards a round, in order', w.rdapAsked[0] === 'bistro.example' && asked.length === 5 && new Set(asked).size === 5 && asked.every((d) => /^[a-g]\.example$/.test(d)) && JSON.stringify(asked) === JSON.stringify([...asked].sort()) && w.patches[0].forward_checks.length === 5, JSON.stringify(w.rdapAsked));

  // ── the host's list of names can't be read: yesterday's look stays ──
  reset({ siteFails: true });
  await quiet(() => checkOneDomain(SITE, NOW));
  ok('when the host can’t list the names, the saved forwards aren’t touched', w.patches.length === 1 && !('forward_checks' in w.patches[0]) && w.rdapAsked.length === 1);

  // ── where a name points can't be looked up: yesterday's look stays (builder item 677, F260) ──
  const yesterday = { domain: 'old.example', names: ['old.example', 'www.old.example'], lookup: 'ok', expires_at: '2027-06-01T00:00:00Z', registrar: 'GoDaddy', padlock: 'waiting', pending_since: '2026-11-10T06:00:00.000Z', blocked_by: BLOCKED_OLD, checked_at: '2026-11-10T06:00:00.000Z' };
  reset({ dnsFails: ['old.example', 'www.old.example', 'www.bistro.example'] });
  await quiet(() => checkOneDomain({ ...SITE, forward_checks: [yesterday] }, NOW));
  const un = w.patches[0] || {}, uf = (un.forward_checks || [])[0] || {};
  ok('a forward whose look-up failed isn’t said to have stopped pointing here', uf.padlock === 'waiting' && uf.pending_since === yesterday.pending_since && uf.blocked_by === BLOCKED_OLD && uf.checked_at === NOW, JSON.stringify(uf));
  const www = (un.domain_checks || []).find((l) => l.key === 'points:www.bistro.example');
  ok('…nor is www: the main domain’s list says it couldn’t be checked, and the page is still compared', !!www && www.ok === false && www.unsure === true && /couldn’t check where www\.bistro\.example points/.test(www.words) && 'domain_serving' in un, JSON.stringify(un.domain_checks));

  // ── a site on its own host: none of ours ──
  reset();
  await quiet(() => checkOneDomain({ ...SITE, edition: 'monitor' }, NOW));
  ok('a site on its own host isn’t asked about forwards or padlocks', !('forward_checks' in w.patches[0]) && !('cert_blocked_by' in w.patches[0]) && w.caaAsked.length === 0);
} finally { restoreClock(); }

// ═══ Home: what the studio is asked to do ═══
{
  const fw = (o = {}) => ({ domain: 'old.example', names: ['old.example', 'www.old.example'], lookup: 'ok', expires_at: '2026-11-18T00:00:00Z', registrar: 'GoDaddy', padlock: 'on', pending_since: null, blocked_by: null, checked_at: NOW, ...o });
  const rows = (site) => buildNeedsYou({ nowIso: NOW, links: [{ site_id: 's1', status: 'active' }], clientNames: { s1: 'Bistro' }, sites: [{ id: 's1', edition: 'presence', status: 'live', last_published_at: '2026-10-01T00:00:00Z', custom_domain: 'bistro.example', domain_expires_at: '2027-06-01T00:00:00Z', ...site }] });
  const exp = rows({ forward_checks: [fw()] }).find((x) => x.key === 'broken:forward:s1:old.example');
  ok('Home: a forward lapsing within 30 days is a row, with its registrar and what stops', !!exp && exp.what === 'old.example, which forwards to the site, expires in 7 days' && exp.when === 'Registrar: GoDaddy · old links to it stop if it lapses' && exp.href.endsWith('#domain'), JSON.stringify(exp));
  ok('…and one far off isn’t', !rows({ forward_checks: [fw({ expires_at: '2027-06-01T00:00:00Z' })] }).some((x) => x.key.startsWith('broken:forward')));
  const stuck = rows({ forward_checks: [fw({ expires_at: '2027-06-01T00:00:00Z', padlock: 'waiting', pending_since: '2026-11-10T06:00:00Z', blocked_by: BLOCKED_OLD })] }).find((x) => x.key === 'broken:forward-padlock:s1:old.example');
  ok('Home: a forward’s padlock stuck a day is a row that says which record and who to ask', !!stuck && stuck.what === 'the padlock for old.example hasn’t come on' && stuck.when === BLOCKED_OLD, JSON.stringify(stuck));
  const plain = rows({ forward_checks: [fw({ expires_at: '2027-06-01T00:00:00Z', padlock: 'waiting', pending_since: '2026-11-10T06:00:00Z' })] }).find((x) => x.key === 'broken:forward-padlock:s1:old.example');
  ok('…and with no record to blame, says it’s asked for again each day', !!plain && plain.when === 'It forwards to bistro.example · asked again each day');
  ok('…but not before a day', !rows({ forward_checks: [fw({ expires_at: '2027-06-01T00:00:00Z', padlock: 'waiting', pending_since: '2026-11-11T06:00:00Z' })] }).some((x) => x.key.startsWith('broken:forward-padlock')));
  const main = rows({ cert_pending_since: '2026-11-10T06:00:00Z', cert_blocked_by: 'A record at bistro.example lets only digicert.com issue its padlock. Ask GoDaddy to allow Let’s Encrypt.' }).find((x) => x.key === 'broken:padlock:s1');
  ok('Home: the main padlock stuck a day says which record blocks it', !!main && /hasn’t come on/.test(main.what) && main.when.startsWith('A record at bistro.example lets only digicert.com'), JSON.stringify(main));
  const old = rows({ cert_pending_since: '2026-11-10T06:00:00Z' }).find((x) => x.key === 'broken:padlock:s1');
  ok('…and without one, reads as before', !!old && /^Records right since .* · asked again each day$/.test(old.when));
}

// ═══ the Domains page ═══
{
  const base = { site_id: 's1', name: 'Bistro', edition: 'presence', status: 'live', last_published_at: '2026-10-01T00:00:00Z', custom_domain: 'bistro.example', uptime_ok: true, domain_expires_at: '2027-06-01T00:00:00Z', domain_lookup_status: 'ok',
    domain_checks: [{ key: 'padlock', ok: false, words: 'The padlock isn’t on yet' }] };
  const one = (over) => buildDomains([{ ...base, ...over }], NOW).domains[0];
  const blocked = 'A record at bistro.example lets only digicert.com issue its padlock. Ask GoDaddy to allow Let’s Encrypt.';
  const d = one({ cert_pending_since: '2026-11-10T06:00:00Z', cert_blocked_by: blocked });
  ok('Domains: a stuck padlock’s row says which record blocks it, first', d.status_words === 'Padlock not on yet' && d.checks[0].words === blocked && d.checks[0].ok === false && d.padlock_blocked === blocked, JSON.stringify(d.checks));
  ok('…not before a day', one({ cert_pending_since: '2026-11-11T06:00:00Z', cert_blocked_by: blocked }).checks.every((c) => c.words !== blocked));
  const fwd = one({ forward_checks: [{ domain: 'old.example', padlock: 'on', lookup: 'ok', expires_at: '2027-06-01T00:00:00Z', registrar: 'GoDaddy' }, 'junk'] });
  ok('Domains: each forward’s renewal and padlock travel with the row for the panel', fwd.forward_checks.length === 1 && fwd.forward_checks[0].domain === 'old.example' && fwd.forward_checks[0].padlock === 'on');
  const mon = one({ edition: 'monitor', cert_blocked_by: blocked, forward_checks: [{ domain: 'old.example' }] });
  ok('Domains: a site on its own host carries neither', mon.padlock_blocked === '' && mon.forward_checks.length === 0);
}

// ═══ Home reads them, and still loads on a database before 0355 ═══
{
  const { gather } = await import(`${P}/agency/routes.ts`);
  const AG = 'dddddddd-4444-4444-8444-dddddddddddd', S1 = 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee';
  let before0355 = false; const siteReads = [];
  globalThis.fetch = async (url) => {
    const u = new URL(String(url)); const q = decodeURIComponent(u.search);
    if (u.pathname === '/rest/v1/presence_agency_clients') return reply([{ agency_id: AG, site_id: S1, status: 'active' }]);
    if (u.pathname === '/rest/v1/presence_sites') {
      siteReads.push(q);
      if (before0355 && /forward_checks|cert_blocked_by/.test(q)) return reply({ code: '42703', message: 'column presence_sites.forward_checks does not exist' }, 400);
      return reply([{ id: S1, client_id: 'c1', edition: 'presence', status: 'live', custom_domain: 'bistro.example', ...(/forward_checks/.test(q) ? { forward_checks: [{ domain: 'old.example' }], cert_blocked_by: 'x' } : {}) }]);
    }
    return reply([]);
  };
  const g = await quiet(() => gather(AG, NOW));
  ok('Home reads each site’s forwards and its padlock’s blocking record', g.sites.length === 1 && Array.isArray(g.sites[0].forward_checks) && g.sites[0].cert_blocked_by === 'x', JSON.stringify(g.sites));
  before0355 = true; siteReads.length = 0;
  const g0 = await quiet(() => gather(AG, NOW));
  ok('…and on a database before 0355 the sites still load, without them', g0.sites.length === 1 && !('forward_checks' in g0.sites[0]) && siteReads.length === 2, JSON.stringify({ sites: g0.sites, siteReads }));
}

const passed = results.filter((x) => x.p).length;
console.log(`\n════ FORWARDS WATCHED + WHY A PADLOCK IS STUCK (builder item 553): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
