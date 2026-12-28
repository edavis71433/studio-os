// ── A month's report isn't lost because one question got lost (sales item 474) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/report_kept_due_474_test.mjs
//
// A client's record that couldn't be read passed for one with no email on it: their month was marked as skipped for good, and the
// card gave "no email on their record" as the reason. The month stays due now, and the next round sends it: once, to them, and in
// the name of the studio that looks after them. The database, the email service and every name here are stand-ins.
import { at, calm, everyWay, fault, iso, mail, me, press, quiet, rows, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const P = '../../supabase/functions/presence';
const M = await import(`${P}/ops/monthly_report.ts`);
const CARDS = await import(`${P}/agency/monthly_reports.ts`);
const REACH = await import(`${P}/lib/client_reach.ts`);

const MIN = 60_000, HOUR = 60 * MIN, DEC5 = Date.parse('2026-12-05T18:00:00Z');   // 10 in the morning in Burbank: November's reports go out
const WS = '5a5a5a5a-0000-4000-8000-000000000001', CID = '5b5b5b5b-0000-4000-8000-000000000001', KID = '5c5c5c5c-0000-4000-8000-000000000001', AG = '5d5d5d5d-0000-4000-8000-000000000001';
const TO = 'nora@bakery.example', NAME = '__monthly_report__';
/** The studio looks after a bakery whose website is live and whose report is on. `where`: which of the four places has their email. */
const bakery = (where = 'email', { listed = false, own = {} } = {}) => () => studio((x) => ({
  presence_sites: [{ id: x.SITE, client_id: x.CLIENT, status: 'live', edition: 'presence', custom_domain: null }, { id: WS, client_id: CID, status: 'live', edition: 'presence', custom_domain: 'bakery.example', last_published_at: '2026-06-01T00:00:00+00:00' }],
  clients: [{ id: x.CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, contact_id: null, deleted_at: null },
    { id: CID, name: 'Nora Vale', email: where === 'email' ? TO : null, contact_email: where === 'contact_email' ? TO : null, contact_id: where === 'contact' ? KID : null, deleted_at: null }],
  contacts: where === 'contact' ? [{ id: KID, name: 'Nora Vale', email: TO }] : [],
  presence_contacts: where === 'person' ? [{ id: x.PERSON, site_id: x.SITE, name: 'Nora Vale', email: TO, client_id: CID, deleted_at: null, created_at: iso(DEC5 - 90 * 24 * HOUR) }] : [],
  presence_identity: [{ site_id: x.SITE, business_name: 'Pine Studio', email: 'hello@studio.example' }, { site_id: WS, business_name: 'Harbor Bakery', email: '' }],
  presence_locations: [{ id: x.WHERE, site_id: x.SITE, timezone: 'America/Los_Angeles', address_line1: '1 Pine St', city: 'Burbank', region: 'CA', postal_code: '91502', created_at: '2026-01-01T00:00:00+00:00' }, { id: KID, site_id: WS, timezone: 'America/Los_Angeles', created_at: '2026-01-01T00:00:00+00:00' }],
  presence_agencies: [{ id: AG, name: 'Pine Studio', status: 'active', plan: 'agency', client_limit: 25, seat_limit: 5, branding: {}, home_site_id: x.SITE }],
  presence_agency_clients: [{ agency_id: AG, site_id: WS, status: 'active', portal_only: false, tags: [], owner_email: '', assigned: [], notes: '' }],
  presence_service_links: listed ? [] : [{ id: KID, agency_site_id: x.SITE, customer_client_id: CID, customer_site_id: WS, project_id: null, status: 'active', created_at: '2026-06-01T00:00:00+00:00' }],
  presence_sales_templates: [{ id: KID, site_id: WS, kind: 'proposal', name: NAME, title: '', body: JSON.stringify({ enabled: true, last_month: '2026-10', ...own }), deleted_at: null, updated_at: '2026-11-01T00:00:00+00:00', created_by: 'studio' }],
}), DEC5);
const kept = () => JSON.parse(rows('presence_sales_templates').find((r) => r.site_id === WS && r.name === NAME).body);
const theirs = () => mail.filter((m) => m.to === TO);
const run = () => quiet(() => M.runMonthlyReports(20));
const later = [15, 45, 75, 135].map((m) => [DEC5 + m * MIN, run]);

// ═══ A. whichever question gets no answer, the month's report goes: once, and in the studio's name ═══
for (const [what, seed] of [['their email is on their record', bakery('email')], ['their email is on the person in the studio’s contacts', bakery('person')], ['their email is on their sign-in', bakery('contact')], ['the studio has them on its list, with no link', bakery('email', { listed: true })]]) {
  const went = await everyWay({ seed, steps: [[DEC5, run], ...later], ways: ['refused', 'never'],
    only: /^(GET|HEAD) \S*(presence_sales_templates|presence_sites|clients|contacts|service_links|presence_agenc|presence_identity|presence_settings|suppressed)/,
    check: () => {
      const m = theirs(), s = kept();
      if (m.length !== 1) return `${m.length} emails, and the month reads ${JSON.stringify(s.last_result)}`;
      if (s.last_result?.status !== 'sent' || s.last_month !== '2026-11') return `it went, and the month reads ${JSON.stringify({ r: s.last_result, m: s.last_month })}`;
      return /Pine Studio/.test(m[0].html) && !/Studio OS/.test(m[0].html) ? '' : 'it went in the name Studio OS';
    } });
  ok(`A ${what}: one report, sent by the next rounds at the latest, in the studio’s name (${went.tried} tries over ${went.requests} questions)`, !went.bad.length && went.tried > 5, went.bad);
}

// ═══ B. nobody answers for a whole round: nothing is marked, nothing goes, and the round says that it waits ═══
for (const [what, has, method = 'GET'] of [['their record', '/clients?id='], ['their person', 'presence_contacts?client_id'], ['which studio looks after them', 'presence_service_links?customer_site_id'], ['the studio’s name', 'presence_identity?'], ['their website', /presence_sites\?id=eq\.5a5a/]]) {
  const x = bakery(what === 'their person' ? 'person' : 'email')();
  if (what === 'which studio looks after them') fault({ method, has: 'presence_agency_clients?site_id', times: 99 });
  fault({ method, has, times: 99 });
  const r = await run(), s = kept();
  ok(`B ${what} can’t be read all round long: the month stays due and nothing goes`, !mail.length && s.last_month === '2026-10' && !s.last_result && !s.claim, { s, mail: mail.length });
  ok(`B …and the round says that one waits, so it is tried again in 15 minutes (${what})`, r?.failures === 1 && !r.unreachable, r);
  if (what === 'their record') {
    const card = (await press(() => M.handleReportGet({ ...rows('presence_sites').find((q) => q.id === WS) }, { email: 'owner@studio.example' }, {}))).body.data;
    ok('B …the card doesn’t say that they have no email', card.blocked === null && card.to === null && card.to_unread === true, card);
    const list = await press(() => CARDS.handleMonthlyReports('/agency/monthly-reports', 'GET', { agency_id: AG, member_id: x.PERSON, email: 'owner@studio.example', role: 'owner' }, {}));
    ok('B …and neither does the list of reports: it couldn’t load', list.status === 502 && !JSON.stringify(list.body).includes('no_email'), list);
  }
  calm(); at(DEC5 + 15 * MIN); await run(); await run();
  ok(`B …once it answers, the report goes, once (${what})`, theirs().length === 1 && kept().last_result?.status === 'sent', kept());
}

// ═══ C. somebody with no email anywhere is still said so, once, and isn't asked about all day ═══
{
  bakery('none')();
  const r = await run(), s = kept();
  ok('C no email anywhere: the month is skipped with that reason, as before', r.unreachable === 1 && !r.failures && s.last_month === '2026-11' && s.last_result?.reason === 'no_email', { r, s });
  const card = (await press(() => M.handleReportGet({ ...rows('presence_sites').find((q) => q.id === WS) }, { email: 'owner@studio.example' }, {}))).body.data;
  ok('C …and the card says so', card.blocked === 'no_email' && !card.to_unread, card);
}

// ═══ D. the one answer to "where can they be reached" ═══
{
  bakery('person')(); fault({ has: 'presence_contacts?client_id', times: 1 });
  const once = await quiet(() => REACH.clientReach(CID));
  fault({ has: 'presence_contacts?client_id', times: 9 });
  const never = await quiet(() => REACH.clientReach(CID)); calm();
  bakery('none')(); const none = await quiet(() => REACH.clientReach(CID));
  bakery('email')(); fault({ has: 'presence_contacts?client_id', times: 9 });
  const main = await quiet(() => REACH.clientReach(CID)); calm();
  ok('D one lost answer is asked again; two are “nobody can say”; an address found stands; and none is none', once.email === TO && !once.unread && never.email === null && never.unread === true && none.email === null && !none.unread && main.email === TO && !main.unread, { once, never, none, main });
}
done();
