// ── A domain nobody could look up: the list says so, and nobody is told it broke (builder item 677, F260) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/domain_look_failed_677_test.mjs
//
// 1. "Check now" on Domains, and the daily look, keep a list of what each name does. When a name couldn't be looked up
//    the list from the last look stayed, all green, under "Checked just now.", on the very day the domain was down. What
//    is known today is what the list says now, and a line nobody could check is never counted as a fault.
// 2. The daily watch tells the client by email when their domain points somewhere else. In a minute when the host's own
//    addresses couldn't be looked up, one that is right was told so too. Then nothing is known, and nothing is said.
// 3. A padlock that isn't on yet is counted from its first day, so Home and Domains can say it is stuck. One failed look-up
//    wiped that day and started the count again.
// The real daily check, watch and Domains row. Nothing leaves: look-ups, the host, the pages and the email service are
// answered here, and the database is fake_pgrst.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
for (const [k, v] of Object.entries({ RESEND_KEY: 're_test_unused', NETLIFY_AUTH_TOKEN: 'nf-test', SITE_URL: 'https://app.example', OPS_ALERT_EMAIL: 'ops@platform.example' })) Deno.env.set(k, v);
const NOW = '2026-12-22T20:00:00.000Z', YESTERDAY = '2026-12-21T20:00:00.000Z';
const restoreClock = pinClock(NOW);
const db = installFakePostgrest(), pg = globalThis.fetch;

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, x = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = x; console.log = l; } };

const LB = 'apex-loadbalancer.netlify.com', FIRST = '75.2.60.5', SECOND = '99.83.231.61', ELSEWHERE = '203.0.113.9';
const PAGE = '<h1>Bakery</h1><p>the latest publish</p>', TYPE = { A: 1, CNAME: 5, MX: 15, TXT: 16, AAAA: 28 };
let w, n = 0;
/** One client's site, its domain and what the outside world answers. Each has a name of its own at the host, so no list of
 *  the host's addresses kept for another one answers for it. `down`: names nobody can look up. */
function world({ main = [FIRST], www = [FIRST], pages = {}, down = [], checks = null, serving = null, padlock = 'issued', since = null } = {}) {
  const domain = `bakery${++n}.example`, twin = `www.${domain}`, target = `presence-${n}.netlify.app`;
  const at = { main: domain, www: twin, ours: target, host: LB };
  w = { domain, twin, target, padlock, mails: [], down: new Set(down.map((k) => at[k])), pages: Object.fromEntries(Object.entries(pages).map(([k, v]) => [at[k], v])),
    dns: { [domain]: { A: main }, [twin]: { A: www }, [LB]: { A: [FIRST, SECOND] }, [target]: { A: ['18.208.88.157'] } } };
  const green = [{ key: `points:${domain}`, ok: true, words: `${domain} points here` }, { key: `points:${twin}`, ok: true, words: `${twin} points here` }, { key: 'padlock', ok: true, words: 'The padlock covers both names' }, { key: 'serving', ok: true, words: 'Showing your latest site' }];
  db.reset({
    presence_sites: [{ id: 'site1', client_id: 'c1', status: 'live', edition: 'presence', last_published_at: '2026-10-01T00:00:00Z', custom_domain: domain, netlify_site_id: `nf-${n}`, offline_at: null, domain_registered_name: domain, domain_lookup_status: 'ok',
      cert_pending_since: since, cert_state: since ? padlock : null, domain_checked_at: YESTERDAY, domain_serving: serving, domain_checks: checks === 'green' ? green : null, domain_serving_checked_at: checks ? YESTERDAY : null }],
    clients: [{ id: 'c1', name: 'Bakery', email: 'owner@bakery.example', contact_email: null, contact_id: null, deleted_at: null }],
    presence_sales_templates: [], presence_change_events: [], presence_plan_notices: [],
  });
}
const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json', Server: body === PAGE ? 'Netlify' : 'nginx' } });
const DB_HOST = new URL(Deno.env.get('SUPABASE_URL')).hostname;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  if (u.hostname === DB_HOST) return pg(url, init);
  if (u.hostname === 'dns.google' || u.hostname === 'cloudflare-dns.com') {
    const name = u.searchParams.get('name'), type = u.searchParams.get('type');
    if (w.down.has(name)) return reply({ Status: 2 });
    return reply({ Status: 0, Answer: ((w.dns[name] || {})[type] || []).map((data) => ({ name: name + '.', type: TYPE[type], data })) });
  }
  if (u.hostname === 'api.netlify.com') {
    if (u.pathname.endsWith('/ssl')) return reply(method === 'POST' ? {} : { state: w.padlock, domains: [w.domain, w.twin], expires_at: w.padlock === 'issued' ? '2027-06-01T00:00:00Z' : null });
    return reply({ id: u.pathname.split('/').pop(), name: 'bakery', default_domain: w.target, custom_domain: w.domain, domain_aliases: [], state: 'current', ssl_url: null });
  }
  if (u.hostname === 'rdap.org') return reply({}, 404);
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); w.mails.push(`${[].concat(b.to).join(',')}: ${b.subject}`); return reply({ id: 'em' }); }
  if (!w.pages[u.hostname]) throw new TypeError(`${u.hostname} doesn’t answer`);
  return reply(w.pages[u.hostname]);
};

const P = '../../supabase/functions/presence';
const { checkOneDomain, runApexDriftWatch } = await import(`${P}/commerce/lifecycle.ts`);
const { buildDomains } = await import(`${P}/agency/sites.ts`);
/** Press Check now: what is kept, and the row the Domains page draws of it. */
const checkNow = async () => {
  const row = db.tables.presence_sites[0];
  await quiet(() => checkOneDomain({ id: 'site1', client_id: 'c1', custom_domain: w.domain, netlify_site_id: row.netlify_site_id, edition: 'presence', cert_pending_since: row.cert_pending_since }, NOW));
  const kept = db.tables.presence_sites[0];
  return { kept, lines: (kept.domain_checks || []).map((l) => `${l.ok ? 'ok' : 'no'} ${l.words}`), row: buildDomains([{ ...kept, site_id: kept.id, name: 'Bakery', uptime_ok: true }], NOW).domains[0] };
};
const unknown = (name) => `no We couldn’t check where ${name} points just now`;

// ═══ 1. what Check now leaves on the page ═══
{ // the name servers refuse, as on the day the records broke, and the website is down
  world({ checks: 'green', serving: 'latest', down: ['main', 'www'], pages: { ours: PAGE } });
  const { kept, lines, row } = await checkNow();
  ok('every look-up fails and the site is down: yesterday’s green list doesn’t stay under "Checked just now."', kept.domain_serving_checked_at === NOW && !lines.some((l) => /points here|Showing your latest site/.test(l)), JSON.stringify(lines));
  ok('…it says neither name could be checked, and that the domain didn’t answer', lines.includes(unknown(w.domain)) && lines.includes(unknown(w.twin)) && lines.some((l) => /didn’t answer just now$/.test(l)), JSON.stringify(lines));
  ok('…the row draws those lines, and doesn’t call the domain connected, nor its set-up unfinished', row.checks.some((c) => !c.ok && /couldn’t check where/.test(c.words)) && !['connected', 'partly'].includes(row.status), JSON.stringify([row.status, row.checks]));
  await quiet(() => checkOneDomain({ id: 'site1', client_id: 'c1', custom_domain: w.domain, netlify_site_id: 'nf-1', edition: 'presence' }, NOW));
  ok('…and so on every day it stays broken', !(db.tables.presence_sites[0].domain_checks || []).some((l) => l.ok && /points here/.test(l.words)));
}
{ // one bad moment, on a domain that is right
  world({ checks: 'green', serving: 'latest', down: ['www'], pages: { ours: PAGE, main: PAGE } });
  const { kept, lines, row } = await checkNow();
  ok('one name missed for a moment on a good domain: its line says so', lines.includes(`ok ${w.domain} points here`) && lines.includes(unknown(w.twin)) && kept.domain_serving === 'latest', JSON.stringify(lines));
  ok('…and the row still says Connected, never "Not fully set up"', row.status === 'connected', JSON.stringify([row.status, row.status_words]));
}
{ // the bare name is known to be elsewhere, and www can't be looked up
  world({ checks: 'green', serving: 'latest', main: [ELSEWHERE], down: ['www'], pages: { ours: PAGE, main: '<h1>Parked</h1>' } });
  const { lines, row } = await checkNow();
  ok('the bare name moved away and www can’t be checked: the list agrees with the row', row.status_words === 'Showing something else' && lines.includes(`no ${w.domain} doesn’t point here yet`) && lines.includes(unknown(w.twin)) && !lines.some((l) => /^ok .*points here|Showing your latest site/.test(l)), JSON.stringify([row.status_words, lines]));
}
{ // a first set-up whose name servers never answer
  world({ down: ['main', 'www'], pages: { ours: PAGE } });
  const { lines } = await checkNow();
  ok('a first look that finds nothing out leaves a list that says so', lines.includes(unknown(w.domain)) && lines.includes(unknown(w.twin)), JSON.stringify(lines));
}
{ // a name that is known to be wrong is still a set-up to finish
  world({ checks: 'green', serving: 'latest', www: [ELSEWHERE], pages: { ours: PAGE, main: PAGE } });
  const { lines, row } = await checkNow();
  ok('a name that was looked up and points elsewhere still reads "Not fully set up"', row.status === 'partly' && lines.includes(`no ${w.twin} doesn’t point here yet`), JSON.stringify([row.status, lines]));
}

// ═══ 2. the daily watch's email ═══
const watch = async () => { const r = await quiet(() => runApexDriftWatch(10)); await new Promise((res) => setTimeout(res, 30)); return { ...r, bell: db.tables.presence_plan_notices.filter((x) => x.kind === 'apex_drift').length, mails: w.mails }; };
{ // on the host's second address, which is right; our own copy answers too slowly to compare the pages
  world({ main: [SECOND], down: ['host'] });
  const r = await watch();
  ok('the host’s addresses can’t be looked up: a domain that is right rings no bell and emails nobody', r.checked === 1 && r.drifted === 0 && r.bell === 0 && r.mails.length === 0, JSON.stringify(r));
  w.down.clear();
  const next = await watch();
  ok('…and the next day’s look finds it right', next.drifted === 0 && next.recovered === 1 && next.mails.length === 0, JSON.stringify(next));
}
{
  world({ main: [ELSEWHERE] });
  const r = await watch();
  ok('a domain that did move is still told: the bell, the client and the platform', r.drifted === 1 && r.bell === 1 && r.mails.some((m) => /^owner@bakery\.example: Action needed: bakery\d+\.example isn’t pointing at your site$/.test(m)) && r.mails.some((m) => m.startsWith('ops@platform.example:')), JSON.stringify(r));
}

// ═══ 3. how long a padlock has waited ═══
const FIRST_DAY = '2026-12-07T20:00:00.000Z';
{ // stuck since December 7, and today nobody can look the names up
  world({ checks: 'green', serving: 'latest', padlock: 'pending', since: FIRST_DAY, down: ['main', 'www'], pages: { ours: PAGE } });
  const before = buildDomains([{ ...db.tables.presence_sites[0], site_id: 'site1', name: 'Bakery', uptime_ok: true }], NOW).domains[0];
  const { kept, row } = await checkNow();
  ok('one look-up fails: a padlock stuck since December 7 is still counted from December 7', kept.cert_pending_since === FIRST_DAY && kept.cert_state === 'pending', JSON.stringify([kept.cert_pending_since, kept.cert_state]));
  ok('…and its row keeps saying so', before.status === 'padlock' && row.status === 'padlock', JSON.stringify([before.status, row.status, row.status_words]));
  w.down.clear();
  const next = await checkNow();
  ok('…and the next day’s look counts on from there', next.kept.cert_pending_since === FIRST_DAY && next.row.status === 'padlock', JSON.stringify([next.kept.cert_pending_since, next.row.status]));
}
{ // the page itself shows it points here, though its records can't be read
  world({ checks: 'green', serving: 'latest', padlock: 'pending', since: FIRST_DAY, down: ['main'], pages: { ours: PAGE, main: PAGE } });
  const { kept } = await checkNow();
  ok('a name whose own page shows our site counts on too', kept.cert_pending_since === FIRST_DAY, String(kept.cert_pending_since));
}
{ // records that were looked up and are wrong: that is the client's side, not a padlock that is stuck
  world({ checks: 'green', serving: 'latest', padlock: 'pending', since: FIRST_DAY, main: [ELSEWHERE], www: [ELSEWHERE], pages: { ours: PAGE } });
  const { kept } = await checkNow();
  ok('a domain that did move away stops the count, as before', kept.cert_pending_since === null, String(kept.cert_pending_since));
}
{ // and a padlock that came on
  world({ checks: 'green', serving: 'latest', since: FIRST_DAY, pages: { ours: PAGE, main: PAGE, www: PAGE } });
  const { kept } = await checkNow();
  ok('one that came on is no longer waiting, as before', kept.cert_pending_since === null && kept.cert_state === 'issued', JSON.stringify([kept.cert_pending_since, kept.cert_state]));
}

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n${passed} passed, ${results.length - passed} failed`);
if (passed !== results.length) Deno.exit(1);
