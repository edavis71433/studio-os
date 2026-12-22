// ── The day a domain ends, and the days left, are on one calendar (builder item 860) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/domain_day_860_test.mjs
// Sites, Domains, a domain's panel, Home and Health each say when a domain ends. The Domains table showed the day here and
// counted the days from London's, so from 4 PM in Burbank the two were a day apart: "Jan 4" beside "In 13 days" on
// Dec 21. One calendar now: the studio's own, from its location. The real routes run on the fake database, with the clock
// at 9 AM and 9:30 PM Pacific, for a studio in Burbank and one in New York. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `— got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const ME = 'aaaaaaaa-0000-4000-8000-000000000001', AGENCY = 'cccccccc-0000-4000-8000-000000000001', OWN = '11111111-1111-4111-8111-111111111111', OLD = '2026-06-01T00:00:00.000Z';
const id = (n) => `5ee00000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// where each one ends, and what a person in Burbank calls that day
const NOON = '2027-01-04T20:00:00+00:00', EIGHT = '2027-01-05T04:00:00+00:00', TONIGHT = '2026-12-22T05:00:00+00:00', GONE = '2026-12-20T18:00:00+00:00';
const DOMAINS = [[1, 'noon.example', NOON], [2, 'eight.example', EIGHT], [3, 'tonight.example', TONIGHT], [4, 'gone.example', GONE], [5, 'nodate.example', null]];
const db = installFakePostgrest({ users: { 'jwt-owner': { id: ME, email: 'owner@studio.test' } } });
const A = await import('../../supabase/functions/presence/agency/routes.ts');
const H = await import('../../supabase/functions/presence/lib/health_sites.ts');
const principal = { kind: 'client', userId: ME, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const member = { agency_id: AGENCY, member_id: 'm1', email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: OWN };
const world = (zone) => ({
  presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: OWN }],
  presence_agency_members: [{ id: 'm1', agency_id: AGENCY, email: 'owner@studio.test', user_id: ME, role: 'owner', status: 'active', created_at: OLD }],
  presence_agency_clients: DOMAINS.map(([n]) => ({ site_id: id(n), agency_id: AGENCY, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: OLD, portal_only: false })),
  presence_sites: [{ id: OWN, client_id: id(90), status: 'live', edition: 'presence' }, ...DOMAINS.map(([n, d, at]) => ({ id: id(n), client_id: id(50 + n), status: 'live', edition: 'presence', last_published_at: OLD, last_change_at: OLD, created_at: OLD, custom_domain: d, domain_expires_at: at, domain_serving: 'latest', domain_lookup_status: 'ok' }))],
  clients: [{ id: id(90), name: 'Bright Studio' }, ...DOMAINS.map(([n, d]) => ({ id: id(50 + n), name: d.split('.')[0] }))],
  presence_locations: zone ? [{ id: id(80), site_id: OWN, timezone: zone, created_at: OLD }] : [],
});
const quietly = (at, fn) => { const restore = pinClock(at); return quiet(fn).finally(restore); };
const get = async (path) => { const r = await A.handleAgency(new Request(`https://fn.test/functions/v1/presence${path}`, { headers: { 'x-dds-user-jwt': 'jwt-owner' } }), path.split('?')[0], 'GET', member, principal, {}); return await r.json(); };
/** What each page is told about each domain, at that moment. `q` is the day and clock the reader's browser sends to Home. */
async function told(at, zone, q) {
  return await quietly(at, async () => {
    db.reset(world(zone)); A.forgetKeptNeeds?.();
    const sites = (await get('/agency/sites')).data, doms = (await get('/agency/domains')).data.domains, home = (await get(`/agency/needs-you?fresh=1&${q}`)).data;
    const lines = [...(home.rows || []), ...(home.rest || [])];
    return Object.fromEntries(DOMAINS.map(([n, d]) => {
      const s = sites.find((x) => x.domain === d), m = doms.find((x) => x.domain === d), h = lines.find((r) => r.key === `broken:domain:${id(n)}`);
      return [d.split('.')[0], { sites: [s.domain_ends ?? null, s.domain_days ?? null], domains: [m.expires_on ?? null, m.days_left], words: m.status_words, home: h ? h.what : null }];
    }));
  });
}

// ═══ 9:30 PM in Burbank: London is on Dec 22 already ═══
const NINE = '2026-12-21T17:00:00.000Z', LATE = '2026-12-22T05:30:00.000Z';
const LA = 'America/Los_Angeles', NY = 'America/New_York';
{
  const t = await told(LATE, LA, 'today=2026-12-21&tzo=480');
  eq('9:30 PM in Burbank: one that ends at noon on Jan 4 is 14 days away, on Sites and on Domains', [t.noon.sites, t.noon.domains, t.noon.words], [['2027-01-04', 14], ['2027-01-04', 14], 'Expires in 14 days']);
  eq('…and one that ends at 8 PM that day ends that same day, not on London’s Jan 5', [t.eight.sites, t.eight.domains, t.eight.words], [['2027-01-04', 14], ['2027-01-04', 14], 'Expires in 14 days']);
  eq('…Home counts the same days for both', [t.noon.home, t.eight.home], ['noon.example expires in 14 days', 'eight.example expires in 14 days']);
  eq('…one that ended at 9 PM tonight is today’s, not yesterday’s or tomorrow’s', [t.tonight.sites, t.tonight.domains, t.tonight.words, t.tonight.home], [['2026-12-21', 0], ['2026-12-21', 0], 'Expires today', 'tonight.example expires today']);
  eq('…one that ended yesterday morning ended 1 day ago', [t.gone.sites, t.gone.domains, t.gone.words, t.gone.home], [['2026-12-20', -1], ['2026-12-20', -1], 'Expired 1 day ago', 'gone.example expired 1 day ago']);
  eq('…and one with no date on file has no day and no count', [t.nodate.sites, t.nodate.domains, t.nodate.home], [[null, null], [null, null], null]);
}
// ═══ 9 AM the same day: nothing moves ═══
{
  const t = await told(NINE, LA, 'today=2026-12-21&tzo=480');
  eq('9 AM in Burbank: the same days and the same counts', ['noon', 'eight', 'tonight', 'gone'].map((k) => [...t[k].sites, ...t[k].domains]), [['2027-01-04', 14, '2027-01-04', 14], ['2027-01-04', 14, '2027-01-04', 14], ['2026-12-21', 0, '2026-12-21', 0], ['2026-12-20', -1, '2026-12-20', -1]]);
  eq('…on Home too', ['noon', 'eight', 'tonight', 'gone'].map((k) => t[k].home), ['noon.example expires in 14 days', 'eight.example expires in 14 days', 'tonight.example expires today', 'gone.example expired 1 day ago']);
}
// ═══ a studio in New York, where it is 12:30 AM on the 22nd, and one with no zone on file ═══
{
  const t = await told(LATE, NY, 'today=2026-12-22&tzo=300');
  eq('a studio in New York counts from its own Dec 22', [t.noon.sites, t.noon.domains, t.eight.sites, t.noon.home], [['2027-01-04', 13], ['2027-01-04', 13], ['2027-01-04', 13], 'noon.example expires in 13 days']);
  const u = await told(LATE, '', 'today=2026-12-21&tzo=480');
  eq('a studio with no zone on file goes by Pacific time, as its other days do', [u.noon.sites, u.noon.domains], [['2027-01-04', 14], ['2027-01-04', 14]]);
}
// ═══ the domain's own panel, and Health ═══
{
  const panel = await quietly(LATE, async () => { db.reset(world(LA)); return (await get(`/agency/domains/${id(1)}`)).data; });
  eq('the domain’s panel says the same day and the same count', [panel?.expires_on, panel?.days_left, panel?.status_words], ['2027-01-04', 14, 'Expires in 14 days']);
  const health = (at, now) => H.healthSiteRow({ id: id(1), name: 'Noon', edition: 'presence', status: 'live', last_published_at: OLD, custom_domain: 'noon.example', domain_expires_at: at, domain_serving: 'latest', domain_lookup_status: 'ok' }, { speed: [], failedPublishAt: null, gsc: false, clicks: null }, now, 'November').domain;
  eq('Health says it too', [health(NOON, LATE).words, health(EIGHT, NINE).words], ['noon.example: Expires in 14 days', 'noon.example: Expires in 14 days']);
  eq('…and one that ends in 31 days is left alone there, as on Domains', health('2027-01-21T20:00:00+00:00', LATE), { state: 'ok', words: 'noon.example, renews Jan 21' });
}
// ═══ Health’s front lists every studio’s sites: each row goes by its own studio’s clock ═══
// 9:30 PM in Burbank is 5:30 AM on the 22nd in London, where a domain that ends at 4 AM UTC on Jan 5 ends that day, not on Jan 4
{
  const front = (at, zone, over = {}) => quietly(at, async () => { db.reset({ ...world(zone), ...over }); return (await (await H.handleHealthSites({}, at)).json()).data; });
  const words = (d, n) => d.rows.find((r) => r.site_id === id(n))?.domain.words;
  const london = await front(LATE, 'Europe/London'), there = await told(LATE, 'Europe/London', 'today=2026-12-22&tzo=0');
  eq('a studio in London: Health counts from its Dec 22, as its own Domains page does', [words(london, 1), words(london, 2), words(london, 3)], ['noon.example: Expires in 13 days', 'eight.example: Expires in 14 days', 'tonight.example: Expires today']);
  eq('…the same words as Domains', [1, 2, 3, 4].map((n) => words(london, n)), ['noon', 'eight', 'tonight', 'gone'].map((k) => `${k}.example: ${there[k].words}`));
  const burbank = await front(LATE, LA), home = await told(LATE, LA, 'today=2026-12-21&tzo=480');
  eq('a studio in Burbank: the same words as its Domains page too', [1, 2, 3, 4].map((n) => words(burbank, n)), ['noon', 'eight', 'tonight', 'gone'].map((k) => `${k}.example: ${home[k].words}`));
  const far = [{ id: id(80), site_id: OWN, timezone: 'Europe/London', created_at: OLD }];
  const later = world('Europe/London').presence_sites.map((s) => ({ ...s, domain_expires_at: '2027-02-05T04:00:00+00:00', cert_expires_at: '2027-03-05T04:00:00+00:00', last_published_at: '2026-12-02T05:00:00+00:00' }));
  const row = (await front(LATE, 'Europe/London', { presence_sites: later, presence_locations: far })).rows.find((r) => r.site_id === id(1));
  eq('…and its other days are on that clock: the renewal, the padlock and the last publish', [row.domain.words, row.padlock.words, row.publish.words], ['noon.example, renews Feb 5', 'On, renews by itself before Mar 5', 'Dec 2']);
  const cut = await quietly(LATE, async () => { db.reset(world('Europe/London')); const f = globalThis.fetch; globalThis.fetch = (u, i) => (/presence_locations|presence_agencies/.test(String(u)) ? Promise.resolve(new Response('{}', { status: 500 })) : f(u, i)); try { return (await (await H.handleHealthSites({}, LATE)).json()).data; } finally { globalThis.fetch = f; } });
  eq('…and when the clocks can’t be read, every row is still there, in Pacific time', [cut.rows.length, words(cut, 1)], [london.rows.length, 'noon.example: Expires in 14 days']);
}
console.log(`\n════ THE DAY A DOMAIN ENDS (builder item 860): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
