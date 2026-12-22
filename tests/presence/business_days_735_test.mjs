// ── The last days and months worked out on London's clock (builder item 735) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/business_days_735_test.mjs
// From 4 PM in Burbank (5 in summer) it is already tomorrow in London, and on a month's last evening already next month.
// Each part runs the real code at 4:30 PM Pacific, on a month's last evening and across a clock change, for a business in
// Burbank and, where it matters, one in New York. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.set('TZ', 'UTC');   // the server's own clock, whatever this computer's is
Deno.env.set('APPROVAL_SECRET', 'business-days-secret-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test');   // so an email is built and handed to the stand-in for Resend (part F)
const U = (n, k = '7') => `${k.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STUDIO = U(1), OWNER = U(2), EAST = U(3), EAST_OWNER = U(4), CLIENT = U(5), SITE = U(6), DEAL = U(7), EAST_CLIENT = U(8), EAST_DEAL = U(9), PROJECT = U(10);
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U(20), email: 'owner@studio.example' } }, ownSite: { 'jwt-owner': SITE }, unique: { presence_care_months: [['deal_id', 'month']], presence_plan_notices: [['client_id', 'kind', 'period']] } });
const P = '../../supabase/functions/presence';
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const LA = 'America/Los_Angeles', NY = 'America/New_York';
const at = async (iso, fn) => { const back = pinClock(iso); try { return await fn(); } finally { back(); } };
// the moments: 4:30 PM Pacific on Dec 21, and on Dec 31, a month's last evening
const DEC21 = '2026-12-22T00:30:00Z', DEC31 = '2027-01-01T00:30:00Z';

// ═══ A · Monthly care goes by the studio's own month (review F495, F518) ═══
{
  const M = await import(`${P}/lib/care_month.ts`);
  const { handleCareBoard, handleCareSave } = await import(`${P}/routes/care.ts`);
  const ask = (id, subject, created_at, site = STUDIO, client = CLIENT) => ({ id: U(id, '8'), site_id: site, client_id: client, subject, status: 'open', created_at, deleted_at: null });
  const deal = (id, site, title, client) => ({ id, site_id: site, title, contact_id: null, converted_client_id: client, converted_site_id: null, created_project_id: null, deleted_at: null, retainer: { status: 'active', amount_cents: 30000, interval: 'month' }, updated_at: DEC21 });
  const seed = () => db.reset({
    presence_sites: [{ id: STUDIO, client_id: OWNER }, { id: EAST, client_id: EAST_OWNER }],
    presence_locations: [{ id: U(1, '9'), site_id: STUDIO, timezone: LA, created_at: '2026-01-01T00:00:00Z' }, { id: U(2, '9'), site_id: EAST, timezone: NY, created_at: '2026-01-01T00:00:00Z' }],
    presence_deals: [deal(DEAL, STUDIO, 'Bakery care', CLIENT), deal(EAST_DEAL, EAST, 'Diner care', EAST_CLIENT)],
    clients: [{ id: CLIENT, name: 'Corner Bakery' }, { id: EAST_CLIENT, name: 'Corner Diner' }],
    presence_support_requests: [
      ask(1, 'Asked Nov 30, 6 PM in Burbank', '2026-12-01T02:00:00Z'),
      ask(2, 'Asked Dec 10', '2026-12-10T18:00:00Z'),
      ask(3, 'Asked Dec 31, 4:15 PM in Burbank', '2027-01-01T00:15:00Z'),
    ],
    presence_care_months: [], presence_plan_notices: [],
  });
  const board = async (site, month, now) => { const r = await handleCareBoard(new Request(`https://x/sales/care${month ? '?month=' + month : ''}`), { id: site }, {}, now); return { status: r.status, ...(await r.json()) }; };
  const asked = (b) => (b.data?.rows?.[0]?.asked || []).map((a) => a.subject.replace(/^Asked /, '').replace(/ in Burbank$/, '')).join(' | ');

  seed();
  const dec = await board(STUDIO, '', DEC31);
  ok('A · 4:30 PM on Dec 31 in Burbank: this month is still December', dec.data?.month === '2026-12-01', dec);
  ok('A · …with what they asked at 4:15 that afternoon, and not what they asked on the evening of Nov 30', asked(dec) === 'Dec 31, 4:15 PM | Dec 10', asked(dec));
  const nov = await board(STUDIO, '2026-11', DEC31);
  ok('A · …which is on November’s board, across the change to winter time', asked(nov) === 'Nov 30, 6 PM', asked(nov));
  ok('A · January’s board has none of them', asked(await board(STUDIO, '2027-01', DEC31)) === '');
  ok('A · in New York it is December until midnight there, and January five minutes later', (await board(EAST, '', '2027-01-01T04:55:00Z')).data?.month === '2026-12-01' && (await board(EAST, '', '2027-01-01T05:05:00Z')).data?.month === '2027-01-01');

  // the two edges of November 2026, whose clocks go back on its first day: it starts at 7:00 UTC and ends at 8:00 UTC
  seed();
  db.tables.presence_support_requests = [
    ask(4, 'Asked Oct 31, 11:59 PM', '2026-11-01T06:59:00Z'), ask(5, 'Asked Nov 1, 12:01 AM', '2026-11-01T07:01:00Z'),
    ask(6, 'Asked Nov 30, 11:59 PM', '2026-12-01T07:59:00Z'), ask(7, 'Asked Dec 1, 12:01 AM', '2026-12-01T08:01:00Z'),
  ];
  ok('A · a month starts and ends at midnight in Burbank, summer time at one end and winter time at the other', asked(await board(STUDIO, '2026-11', DEC21)) === 'Nov 30, 11:59 PM | Nov 1, 12:01 AM', asked(await board(STUDIO, '2026-11', DEC21)));

  seed();
  const save = async (site, dealId, body, now) => { const r = await handleCareSave(new Request('https://x/c', { method: 'PUT', body: JSON.stringify(body) }), { id: site }, { email: 'studio@example.com' }, dealId, {}, now); return { status: r.status, ...(await r.json()) }; };
  const kept = await save(STUDIO, DEAL, { what_i_did: 'Fixed the menu page.' }, DEC31);
  ok('A · what was done that evening is saved under December', kept.status === 200 && db.tables.presence_care_months.length === 1 && db.tables.presence_care_months[0].month === '2026-12-01', db.tables.presence_care_months);
  ok('A · …and a month the page names is that month', (await save(STUDIO, DEAL, { month: '2026-11', what_i_did: 'Checked the forms.' }, DEC31)).status === 200 && db.tables.presence_care_months.some((c) => c.month === '2026-11-01'));

  // a studio's clock that can't be read is never a guess at the month
  seed();
  db.fail.add('presence_locations');
  const blind = await board(STUDIO, '', DEC31), blindSave = await save(STUDIO, DEAL, { what_i_did: 'Fixed the menu page.' }, DEC31);
  const named = await save(STUDIO, DEAL, { month: '2026-12', what_i_did: 'Fixed the menu page.' }, DEC31);
  db.fail.delete('presence_locations');
  ok('A · its clock can’t be read: the board asks to try again, and nothing is saved under a guessed month', blind.status === 502 && blindSave.status === 502 && named.status === 200 && db.tables.presence_care_months.length === 1, { blind, blindSave, named });

  // from the 20th, on each studio's own clock
  seed();
  const nudge = async (now) => { const r = await M.runCareNudge(now); return { ...r, periods: db.tables.presence_plan_notices.map((n) => `${n.client_id === OWNER ? 'Burbank' : 'New York'} ${n.period}`).sort().join(', ') }; };
  ok('A · 4:30 PM on Dec 19 in Burbank: nobody is asked yet', (await nudge('2026-12-20T00:30:00Z')).periods === '');
  ok('A · the 20th comes to New York first', (await nudge('2026-12-20T05:30:00Z')).periods === 'New York care:2026-12');
  ok('A · …then to Burbank, once each', (await nudge('2026-12-20T17:00:00Z')).told === 1 && (await nudge('2026-12-20T18:00:00Z')).periods === 'Burbank care:2026-12, New York care:2026-12');
  seed();
  const last = await nudge(DEC31);
  ok('A · on Dec 31 at 4:30 PM the words are still about December', last.periods === 'Burbank care:2026-12, New York care:2026-12' && db.tables.presence_plan_notices.every((n) => /for December 2026$/.test(n.headline)), { last, notices: db.tables.presence_plan_notices });
  seed();
  db.tables.presence_care_months = [{ id: U(1, 'a'), site_id: STUDIO, deal_id: DEAL, month: '2026-12-01', what_i_did: 'Done', done_at: DEC21 }];
  ok('A · …and whoever is done for December isn’t in them', (await nudge(DEC31)).periods === 'New York care:2026-12');
  seed();
  db.fail.add('presence_locations');
  const unread = await nudge(DEC31);
  db.fail.delete('presence_locations');
  ok('A · their clocks can’t be read: nobody is told, and the job says it fell short', unread.told === 0 && unread.failures > 0 && unread.periods === '', unread);
}

// ═══ B · A day's health is the site's own day (review F494) ═══
{
  const { runEvidence } = await import(`${P}/evidence/engine.ts`);
  const { healthDays } = await import(`${P}/agency/site_numbers.ts`);
  const site = (zone) => {
    db.reset({
      presence_identity: [{ site_id: SITE, business_name: 'Corner Bakery' }],
      presence_locations: [{ id: U(1, '9'), site_id: SITE, timezone: zone, city: 'Burbank', region: 'CA', created_at: '2026-01-01T00:00:00Z' }],
      presence_settings: [{ site_id: SITE }], presence_health_days: [], presence_evidence: [], presence_evidence_runs: [],
    });
    return { id: SITE, client_id: CLIENT, status: 'ready', last_published_at: null, template_slug: 'harbor', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
  };
  const days = () => db.tables.presence_health_days.map((d) => d.day).sort().join(' ');
  const check = async (s, iso) => { const r = await at(iso, () => runEvidence(s, 'schedule')); return r.ok ? '' : JSON.stringify(r); };

  const burbank = site(LA);
  const bad = [await check(burbank, '2026-12-22T00:30:00Z')];
  ok('B · a check at 4:30 PM on Dec 21 in Burbank is Dec 21’s', !bad[0] && days() === '2026-12-21', bad[0] || days());
  bad.push(await check(burbank, '2026-12-22T07:00:00Z'));
  ok('B · …and one at 11 PM is the same day’s, not a second row', !bad[1] && days() === '2026-12-21', days());
  bad.push(await check(burbank, '2026-12-22T17:00:00Z'));
  ok('B · the next morning’s is the next day’s', !bad[2] && days() === '2026-12-21 2026-12-22', days());
  site(LA);
  await check(burbank, DEC31);
  ok('B · at 4:30 PM on Dec 31 the check stays in December, for that month’s report', days() === '2026-12-31', days());
  site(LA);
  await check(burbank, '2026-11-02T07:30:00Z');
  ok('B · 11:30 PM on the day the clocks go back is still that day', days() === '2026-11-01', days());
  const newYork = site(NY);
  await check(newYork, '2026-12-22T04:30:00Z'); await check(newYork, '2026-12-22T05:30:00Z');
  ok('B · in New York the day turns at midnight there', days() === '2026-12-21 2026-12-22', days());

  // the Sites page finds the newest one on any clock: at 9 AM on Dec 22 in Auckland it is still Dec 21 in London
  const auckland = site('Pacific/Auckland');
  await check(auckland, '2026-12-21T20:00:00Z');
  ok('B · the Sites page reads today’s for a site whose day is ahead of London’s', days() === '2026-12-22' && healthDays('2026-12-21T20:00:00Z').current.includes('2026-12-22'), days());
}

// ═══ C · Google's visitors, the last 30 days (review F486) ═══
// Google counts a day in the property's own time zone and says which in its answer (metadata.timeZone). Its words for a day,
// "yesterday" and "30daysAgo", are read in that zone too:
// https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/DateRange
{
  const { readGa4 } = await import(`${P}/connected/adapters.ts`);
  const { localClock, addDays } = await import(`${P}/lib/recurring_invoices.ts`);
  const inner = globalThis.fetch;
  let propertyZone = LA, asked = [];
  globalThis.fetch = async (url, init = {}) => {
    if (!String(url).includes('analyticsdata.googleapis.com')) return inner(url, init);
    const today = localClock(propertyZone, Date.now()).ymd;
    const day = (w) => (w === 'today' ? today : w === 'yesterday' ? addDays(today, -1) : /^\d+daysAgo$/.test(w) ? addDays(today, -parseInt(w, 10)) : w);
    const [r] = JSON.parse(init.body).dateRanges;
    asked = [day(r.startDate), day(r.endDate)];
    return new Response(JSON.stringify({ metricHeaders: [{ name: 'totalUsers' }], rows: [{ metricValues: [{ value: '30' }] }], metadata: { timeZone: propertyZone } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  db.reset({ presence_connections: [{ id: U(1, 'b'), site_id: SITE, provider_key: 'google_analytics', config: { property_id: '4242' } }] });
  const read = async (iso) => { const r = await at(iso, () => readGa4(SITE, 'token')); return r.ok ? asked.join(' to ') : JSON.stringify(r); };
  let w = await read(DEC31);
  ok('C · 4:30 PM on Dec 31 in Burbank: 30 whole days, up to yesterday, Dec 30', w === '2026-12-01 to 2026-12-30', w);
  w = await read('2026-12-31T18:00:00Z');
  ok('C · …the same as that morning', w === '2026-12-01 to 2026-12-30', w);
  w = await read('2026-11-02T00:30:00Z');
  ok('C · 4:30 PM on the day the clocks go back: up to Oct 31', w === '2026-10-02 to 2026-10-31', w);
  propertyZone = NY;
  w = await read('2027-01-01T05:30:00Z');
  ok('C · a property that counts in New York is on Jan 1 at half past midnight there, so Dec 31 is a whole day', w === '2026-12-02 to 2026-12-31', w);
  globalThis.fetch = inner;
}

// ═══ D · The day beside a search result is the studio's own (review F522) ═══
{
  const { handleCrmSearch } = await import(`${P}/routes/crm.ts`);
  const AG = U(21), NOTE = '2026-12-22T00:30:00Z';
  const seed = (zone) => db.reset({
    presence_agency_members: [{ id: U(22), agency_id: AG, email: 'owner@studio.example', role: 'owner', status: 'active', user_id: U(20) }],
    presence_agencies: [{ id: AG, name: 'Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
    presence_sites: [{ id: STUDIO, client_id: OWNER, status: 'live', edition: 'presence' }],
    presence_locations: [{ id: U(1, '9'), site_id: STUDIO, timezone: zone, created_at: '2026-01-01T00:00:00Z' }],
    presence_form_submissions: [
      { id: U(1, 'a'), site_id: STUDIO, name: 'Wren', email: 'wren@example.com', phone: '', message: 'Wren wants a menu page', spam: false, created_at: NOTE },
      { id: U(2, 'a'), site_id: STUDIO, name: 'Wren in July', email: 'wren2@example.com', phone: '', message: 'Hello', spam: false, created_at: '2026-07-16T00:30:00Z' },
      { id: U(3, 'a'), site_id: STUDIO, name: 'Wren late', email: 'wren3@example.com', phone: '', message: 'Hello', spam: false, created_at: '2026-12-22T05:30:00Z' },
    ],
    presence_estimates: [{ id: U(4, 'a'), site_id: STUDIO, deal_id: DEAL, title: 'Wren estimate', status: 'draft', created_at: NOTE, deleted_at: null }],
    presence_deal_tasks: [{ id: U(5, 'a'), site_id: STUDIO, deal_id: DEAL, title: 'Call Wren', due_date: '2026-12-22', status: 'open', created_at: NOTE, deleted_at: null }],
    presence_support_requests: [{ id: U(6, 'a'), site_id: STUDIO, subject: 'Wren asked', body: 'x', created_at: NOTE, deleted_at: null }],
    presence_support_messages: [{ id: U(7, 'a'), site_id: STUDIO, request_id: U(6, 'a'), body: 'To Wren, it is done', created_at: NOTE, deleted_at: null }],
    presence_projects: [{ id: PROJECT, site_id: STUDIO, name: 'Website', client_visible: true, deleted_at: null }],   // builder item 954: a message on a deleted project isn't found
    presence_project_messages: [{ id: U(8, 'a'), site_id: STUDIO, project_id: PROJECT, body: 'Wren sent photos', created_at: NOTE, deleted_at: null }],
    presence_deal_events: [{ id: U(9, 'a'), site_id: STUDIO, deal_id: DEAL, kind: 'note', detail: { activity_kind: 'call', body: 'Rang Wren', occurred_at: NOTE }, created_at: NOTE }],
    presence_person_events: [{ id: U(10, 'a'), site_id: STUDIO, contact_id: U(11, 'a'), client_id: null, kind: 'note', body: 'Wren likes texts', subject: null, via: null, occurred_at: NOTE, created_at: NOTE, deleted_at: null }],
    presence_contacts: [{ id: U(11, 'a'), site_id: STUDIO, name: 'Ana', email: 'ana@example.com', phone: '', company: '', notes: '', deleted_at: null, updated_at: NOTE }],
  });
  const owner = { kind: 'client', userId: U(20), email: 'owner@studio.example', jwt: 'jwt-owner', requestId: 't' };
  const find = async () => {
    const r = await at(DEC21, () => handleCrmSearch(new Request('https://x/crm/search?q=wren'), 'jwt-owner', { id: STUDIO, client_id: OWNER, status: 'live', edition: 'presence' }, owner, {}));
    const b = await r.json();
    return { status: r.status, partial: b.data?.partial, subs: Object.fromEntries((b.data?.results || []).map((x) => [x.label.replace(/[“”]/g, ''), x.sub])) };
  };

  seed(LA);
  const la = await find();
  const dated = Object.entries(la.subs).filter(([, sub]) => / · Dec 2\d$/.test(sub) && !/due /.test(sub));
  ok('D · what came in at 4:30 PM on Dec 21 in Burbank says Dec 21, wherever it was found', dated.length === 8 && dated.every(([, sub]) => sub.endsWith('Dec 21')), la.subs);
  ok('D · …and at 5:30 PM on July 15, in summer time, July 15', la.subs['Wren in July'] === 'Enquiry · Jul 15', la.subs);
  ok('D · a to-do’s due day has no hour, and stays the day it says', la.subs['Call Wren'] === 'To-do · due Dec 22', la.subs);
  seed(NY);
  const ny = await find();
  ok('D · in New York that was 7:30 in the evening of the 21st, and half past midnight is the 22nd', ny.subs.Wren === 'Enquiry · Dec 21' && ny.subs['Wren late'] === 'Enquiry · Dec 22', ny.subs);
  seed(LA); db.fail.add('presence_locations');
  const blind = await find();
  ok('D · its clock can’t be read: everything is found, with no day rather than a guessed one', blind.status === 200 && blind.subs.Wren === 'Enquiry' && blind.subs['Call Wren'] === 'To-do · due Dec 22', blind);
  db.fail.clear();
}

// ═══ E · “A busy day” is one of the site's own days, and names it (review F478) ═══
{
  const { runTrafficSpikes } = await import(`${P}/ops/traffic_spikes.ts`);
  const WEST = SITE, EASTERN = U(12);
  const views = (site, n, iso, stepMin = 1) => Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), site_id: site, kind: 'pageview', ts: new Date(Date.parse(iso) + i * stepMin * 60_000).toISOString() }));
  // ten page views at noon Pacific on each of the seven days before `day`
  const usual = (site, day) => Array.from({ length: 7 }, (_, i) => views(site, 10, new Date(Date.parse(day + 'T20:00:00Z') - (i + 1) * 86_400_000).toISOString())).flat();
  const seed = (visits, west = LA) => db.reset({
    presence_sites: [WEST, EASTERN].map((id, i) => ({ id, client_id: i ? EAST_CLIENT : CLIENT, status: 'live', edition: 'presence', custom_domain: i ? 'diner.example' : 'bakery.example', netlify_site_id: null, last_published_at: '2026-10-01T00:00:00Z' })),
    presence_locations: [{ id: U(1, '9'), site_id: WEST, timezone: west, created_at: '2026-01-01T00:00:00Z' }, { id: U(2, '9'), site_id: EASTERN, timezone: NY, created_at: '2026-01-01T00:00:00Z' }],
    presence_visits: visits, presence_plan_notices: [],
  });
  const run = async (iso) => { const r = await at(iso, () => runTrafficSpikes(200, iso)); return { r, told: db.tables.presence_plan_notices.map((n) => `${n.headline} (${n.period})`).sort().join(' | ') }; };
  const LATE_RUN = '2026-12-22T00:15:00.000Z';   // its one run: 4:15 PM on Dec 21 in Burbank

  // Dec 20 was busy all day, its evening too; today, Dec 21, is an ordinary day so far
  seed([...usual(WEST, '2026-12-20'), ...views(WEST, 20, '2026-12-20T18:00:00Z'), ...views(WEST, 25, '2026-12-21T02:00:00Z'), ...views(WEST, 6, '2026-12-21T18:00:00Z')]);
  let t = await run(LATE_RUN);
  ok('E · the day before is all of Dec 20 in Burbank, its evening with it, and nothing of today', t.told === 'A busy day: 45 page views on Dec 20 (day:2026-12-20)', t);
  ok('E · …said once, however often the hour comes round', (await run('2026-12-22T00:30:00.000Z')).told === t.told);

  // Dec 20 was ordinary and today is busy: today isn't over, so it is said tomorrow
  seed([...usual(WEST, '2026-12-20'), ...views(WEST, 10, '2026-12-20T20:00:00Z'), ...views(WEST, 48, '2026-12-21T16:00:00Z')]);
  t = await run(LATE_RUN);
  ok('E · a busy today is not said that same afternoon, as if it were over', t.told === '' && t.r.spikes === 0, t);
  t = await run('2026-12-23T00:15:00.000Z');
  ok('E · …it is said the day after', t.told === 'A busy day: 48 page views on Dec 21 (day:2026-12-21)', t);

  // New York in the same run: 11:30 PM on Dec 20 there is yesterday, half past midnight is today
  seed([...usual(EASTERN, '2026-12-20'), ...views(EASTERN, 29, '2026-12-21T04:30:00Z'), ...views(EASTERN, 29, '2026-12-21T05:30:00Z')]);
  t = await run(LATE_RUN);
  ok('E · each site by its own clock: New York’s day turns at midnight there', t.told === '' , t);
  seed([...usual(EASTERN, '2026-12-20'), ...views(EASTERN, 30, '2026-12-21T04:30:00Z'), ...views(EASTERN, 29, '2026-12-21T05:30:00Z')]);
  t = await run(LATE_RUN);
  ok('E · …thirty before it is three times a usual day, and is said', t.told === 'A busy day: 30 page views on Dec 20 (day:2026-12-20)', t);

  // Nov 1 2026, when the clocks go back, lasts 25 hours: from 7:00 on Nov 1 in London to 8:00 on Nov 2
  seed([...usual(WEST, '2026-11-01'), ...views(WEST, 15, '2026-11-01T07:00:00Z', 2), ...views(WEST, 15, '2026-11-02T07:30:00Z'), ...views(WEST, 15, '2026-11-02T08:00:00Z')]);
  t = await run('2026-11-03T00:15:00.000Z');
  ok('E · the day the clocks go back is counted from its first minute to its last', t.told === 'A busy day: 30 page views on Nov 1 (day:2026-11-01)', t);

  seed([...usual(WEST, '2026-12-20'), ...views(WEST, 45, '2026-12-20T18:00:00Z')]); db.fail.add('presence_locations');
  t = await run(LATE_RUN);
  ok('E · their clocks can’t be read: nothing is said, and the job says it fell short', t.told === '' && t.r.failures === 1, t);
  db.fail.clear();
}

// ═══ F · The day an account closes, in the email about it (review F478) ═══
{
  const { handleCommerce } = await import(`${P}/routes/commerce.ts`);
  const inner = globalThis.fetch;
  let mail = [];
  globalThis.fetch = async (url, init = {}) => {
    if (!String(url).startsWith('https://api.resend.com/')) return inner(url, init);
    mail.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: 'sent' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const close = async (iso, zone) => {
    mail = [];
    db.reset({
      presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }],
      presence_locations: [{ id: U(1, '9'), site_id: SITE, timezone: zone, created_at: '2026-01-01T00:00:00Z' }],
      clients: [{ id: CLIENT, name: 'Corner Bakery', email: 'bakery@example.com' }], presence_account_deletions: [], presence_plan_notices: [], presence_entitlements: [],
    });
    if (!zone) db.fail.add('presence_locations');
    const r = await at(iso, () => handleCommerce(new Request('https://x/commerce/delete-request', { method: 'POST', headers: { 'x-dds-user-jwt': 'jwt-owner' }, body: '{}' }), '/commerce/delete-request', 'POST', { kind: 'system' }, {}));
    db.fail.clear();
    const said = mail.map((m) => m.text.replace(/\s+/g, ' ')).join(' ');
    return { status: r.status, sent: mail.length, day: (/Deletion completes after 30 days[^.]*\./.exec(said) || [said])[0] };
  };
  let c = await close(DEC21, LA);
  ok('F · asked for at 4:30 PM on Dec 21 in Burbank: it closes on Jan 20, as Settings says', c.status === 200 && c.sent === 1 && c.day === 'Deletion completes after 30 days (on or after Jan 20, 2027).', c);
  c = await close('2026-12-22T04:30:00Z', NY);
  ok('F · …and for one in New York at 11:30 that evening', c.day === 'Deletion completes after 30 days (on or after Jan 20, 2027).', c);
  c = await close('2027-02-21T07:30:00Z', LA);
  ok('F · 30 days on from 11:30 PM on Feb 20, across the change to summer time, is half past midnight on Mar 23', c.day === 'Deletion completes after 30 days (on or after Mar 23, 2027).', c);
  c = await close(DEC21, '');
  ok('F · its clock can’t be read: the email still goes, with the 30 days and no guessed date', c.sent === 1 && c.day === 'Deletion completes after 30 days.', c);
  globalThis.fetch = inner;
}

// ═══ G · A retainer's days, in Ask a question and on Invoices ═══
{
  // set up at 5 PM on Dec 10 in Burbank, so it is charged at 5 PM on the 10th of each month: Jan 11, 1:00 in London
  const L = await import(`${P}/lib/portal_ask.ts`);
  const facts = (r, tzo) => L.factsText(L.factsFrom({ todayYmd: '2026-12-15', tzo, studio: '', off: [], projects: [], bundles: {}, billing: { invoices: [], retainers: [{ name: 'Monthly care', amount: 150, interval: 'month', status: 'active', ...r }] }, documents: null, reports: null })).split('\n').find((l) => /Monthly care/.test(l)) || '';
  const live = facts({ next_charge: '2027-01-11T01:00:00Z', since: '2026-12-11T01:00:00Z' }, 480);
  ok('G · Ask a question says the day the portal shows: the next charge is Jan 10', /next charge Jan 10, 2027/.test(live), live);
  const gone = facts({ status: 'canceled', canceled_at: DEC31 }, 480);
  ok('G · …one cancelled at 4:30 PM on Dec 31 was cancelled on Dec 31, 2026', /Dec 31, 2026/.test(gone) && !/Jan 1, 2027/.test(gone), gone);
  ok('G · …and in New York, 11:30 PM on Jan 10 is still Jan 10', /next charge Jan 10, 2027/.test(facts({ next_charge: '2027-01-11T04:30:00Z' }, 300)), facts({ next_charge: '2027-01-11T04:30:00Z' }, 300));

  const { readRepeating } = await import(`${P}/routes/invoices_list.ts`);
  const seed = (zone, end) => db.reset({
    presence_locations: zone ? [{ id: U(1, '9'), site_id: STUDIO, timezone: zone, created_at: '2026-01-01T00:00:00Z' }] : [],
    presence_recurring_invoices: [{ id: U(1, 'a'), site_id: STUDIO, deal_id: DEAL, title: 'Hosting', amount_cents: 4000, currency: 'usd', every: 'month', next_on: '2027-01-11', status: 'active', deleted_at: null, created_at: '2026-10-01T00:00:00Z' }],
    presence_deals: [{ id: DEAL, site_id: STUDIO, title: 'Bakery care', contact_id: null, converted_client_id: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z', retainer: { status: 'active', amount_cents: 15000, interval: 'month', current_period_end: end } }],
    presence_contacts: [], clients: [],
  });
  const next = async (zone, end) => { seed(zone, end); const list = await readRepeating({ id: STUDIO }); return (list || []).map((r) => `${r.kind} ${r.next_on}`).join(' | '); };
  ok('G · Invoices, Repeating: that retainer’s next charge is Jan 10, and a recurring invoice’s plain day stays', await next(LA, '2027-01-11T01:00:00+00:00') === 'recurring 2027-01-11 | retainer 2027-01-10', await next(LA, '2027-01-11T01:00:00+00:00'));
  ok('G · …5 PM in July, summer time, is still that day', await next(LA, '2027-07-11T00:00:00Z') === 'recurring 2027-01-11 | retainer 2027-07-10', await next(LA, '2027-07-11T00:00:00Z'));
  ok('G · …a studio in New York reads its own day', await next(NY, '2027-01-11T04:30:00Z') === 'recurring 2027-01-11 | retainer 2027-01-10' && await next(NY, '2027-01-11T05:30:00Z') === 'recurring 2027-01-11 | retainer 2027-01-11');
  seed(LA, '2027-01-11T01:00:00Z'); db.fail.add('presence_locations');
  const list = await readRepeating({ id: STUDIO });
  ok('G · …its clock can’t be read: Pacific, as everywhere, and never an empty list', (list || []).length === 2 && list[1].next_on === '2027-01-10', list);
  db.fail.clear();
}

// ═══ H · Stripe's deadline, in the proof for a disputed payment (review F71) ═══
{
  const { handleDisputeProof } = await import(`${P}/routes/dispute_proof.ts`);
  const proof = async (due, zone, broken = false) => {
    db.reset({
      presence_money_returns: [{ id: U(1, 'b'), site_id: STUDIO, invoice_id: null, deal_id: null, kind: 'dispute', applies_to: 'retainer', stripe_id: 'du_made_up', amount_cents: 15000, due_by: due, status: 'open' }],
      presence_locations: [{ id: U(1, '9'), site_id: STUDIO, timezone: zone, created_at: '2026-01-01T00:00:00Z' }], presence_sites: [{ id: STUDIO, client_id: OWNER }],
    });
    if (broken) db.fail.add('presence_locations');
    const r = await at(DEC21, () => handleDisputeProof(new Request('https://x'), { id: STUDIO, client_id: OWNER }, { kind: 'client', userId: OWNER }, U(1, 'b'), {}));
    db.fail.clear();
    return { status: r.status, line: (/Answer in Stripe by[^\r\n]*/.exec(await r.text()) || [''])[0] };
  };
  let d = await proof('2026-12-30T23:59:59Z', LA);
  ok('H · Stripe’s day ends at 3:59 PM in Burbank, and the READ-ME says so: it named the day alone', d.line === 'Answer in Stripe by Dec 30, 3:59 PM.', d);
  d = await proof('2027-01-01T07:59:59Z', LA);
  ok('H · …a deadline that is January in London is Dec 31 there', d.line === 'Answer in Stripe by Dec 31, 11:59 PM.', d);
  ok('H · …and it says the hour in New York', (await proof('2026-12-30T23:59:59Z', NY)).line === 'Answer in Stripe by Dec 30, 6:59 PM.');
  d = await proof('2026-12-30T23:59:59Z', 'US/Pacific-Gone').catch((e) => String(e));   // builder item 994
  ok('H · a saved time zone that no longer exists doesn’t keep the proof from being downloaded: it says Pacific time’s hour', d.status === 200 && d.line === 'Answer in Stripe by Dec 30, 3:59 PM.', d);
  const told = (await import(`${P}/lib/sales_ai.ts`)).factsText({ business: 'Marlow Kitchen', zone: 'America/Nowhere', services: [], person: null, deal: null, upcoming: [], thread: [{ at: '2026-12-22T00:30:00Z', who: 'Them', text: 'Hello' }], timeline: [] });
  ok('H · …and what the AI is told about a customer then says Pacific’s day, not London’s', /Dec 21\b/.test(told) && !/Dec 22\b/.test(told), told);
  d = await proof('2026-12-30T23:59:59Z', LA, true);
  ok('H · its clock can’t be read: nothing is downloaded, and it says to try again, never a guessed hour', d.status === 502 && d.line === '', d);
}

// ═══ I · The announcement bar stays up through its last day ═══
{
  const { renderSnapshot } = await import(`${P}/lib/render.ts`);
  const fixture = JSON.parse(await Deno.readTextFile(new URL(`${P}/templates/business-classic/1.0.0/fixture.json`, import.meta.url)));
  const bar = async (published, zone, until) => {
    const s = structuredClone(fixture);
    Object.assign(s, { template_slug: 'business-classic', template_version: '1.0.0', created_at: published });
    s.content.locations[0].timezone = zone;
    s.content.settings = { ...(s.content.settings || {}), announcement: { text: 'Closed this week', expires_at: until } };
    return (await renderSnapshot(s, { baseUrl: 'https://example.com', formEndpoint: 'https://fn.example.com/f' }))['index.html'].includes('Closed this week');
  };
  const LAST = '2026-12-24T23:59:59+00:00';   // "Until" Dec 24, as the editor saves it and the database gives it back
  ok('I · published at 4:30 PM on its last day in Burbank, the bar is still up', await bar('2026-12-25T00:30:00.000Z', LA, LAST));
  ok('I · …to the last minute of that day, and not after it', await bar('2026-12-25T07:59:00.000Z', LA, LAST) && !(await bar('2026-12-25T08:00:00.000Z', LA, LAST)));
  ok('I · …in New York too', await bar('2026-12-25T04:59:00.000Z', NY, LAST) && !(await bar('2026-12-25T05:00:00.000Z', NY, LAST)));
  ok('I · …and on the day the clocks go back', await bar('2026-11-02T07:59:00.000Z', LA, '2026-11-01T23:59:59+00:00') && !(await bar('2026-11-02T08:00:00.000Z', LA, '2026-11-01T23:59:59+00:00')));
  ok('I · with no last day it stays up', await bar('2027-06-01T00:00:00.000Z', LA, null));
}

// ═══ J · Ask a question: what this month's questions cost ═══
{
  const { handlePortalAskAgency } = await import(`${P}/agency/portal_ask.ts`);
  const asked = (n, iso) => ({ id: U(n, 'c'), studio_site_id: STUDIO, created_at: iso, cost_cents: 2, outcome: 'answered', sent_at: null });
  const month = async (iso, broken = false) => {
    db.reset({
      presence_locations: [{ id: U(1, '9'), site_id: STUDIO, timezone: LA, created_at: '2026-01-01T00:00:00Z' }], presence_sales_templates: [],
      presence_portal_asks: [asked(1, '2026-12-01T02:00:00Z'), asked(2, '2026-12-05T18:00:00Z'), asked(3, '2027-01-01T00:15:00Z')],   // 6 PM on Nov 30, Dec 5, and 4:15 PM on Dec 31
    });
    if (broken) db.fail.add('presence_locations');
    const r = await at(iso, () => handlePortalAskAgency(new Request('https://x/agency/portal/ask'), '/agency/portal/ask', 'GET', { role: 'owner' }, {}, new Date(iso).toISOString(), { ownSite: async () => ({ id: STUDIO }), clients: async () => [] }));
    db.fail.clear();
    return (await r.json()).data?.month ?? null;
  };
  let m = await month(DEC31);
  ok('J · at 4:30 PM on Dec 31 this month is still December: its two questions, 4 cents', m?.asked === 2 && m.cents === 4, m);
  m = await month('2027-01-01T08:05:00Z');
  ok('J · …and five minutes into January there are none', m?.asked === 0, m);
  ok('J · its clock can’t be read: no count is shown, never a zero', (await month(DEC31, true)) === null, await month(DEC31, true));
}

// ═══ K · A proposal that has run out is no longer “with them” ═══
{
  const N = await import(`${P}/lib/next_step.ts`), R = await import(`${P}/agency/routes.ts`), S = await import(`${P}/routes/sales.ts`);
  const prop = (ends) => ({ id: U(1, 'd'), deal_id: DEAL, site_id: STUDIO, status: 'sent', title: 'New website', line_items: [{ title: 'Website', qty: 1, unit_cents: 200000, amount_cents: 200000 }], expires_at: ends, first_viewed_at: null, decided_at: null, page: null, created_at: '2026-11-22T00:10:00Z', deleted_at: null });
  const GONE = '2026-12-22T00:10:00Z', LEFT = '2026-12-22T02:00:00Z';   // its thirty days ended at 4:10 PM on Dec 21; at 6 PM they end tonight
  const home = async (iso, today, ends) => {
    db.reset({
      presence_deals: [{ id: DEAL, site_id: STUDIO, title: 'Bakery site', stage: 'proposal', expected_value_cents: 200000, converted_client_id: null, created_project_id: null, contact_id: null, retainer: null, updated_at: '2026-11-22T00:10:00Z', created_at: '2026-11-01T00:00:00Z', deleted_at: null }],
      presence_proposals: [prop(ends)], presence_contracts: [], presence_invoices: [], presence_locations: [{ id: U(1, '9'), site_id: STUDIO, timezone: LA, created_at: '2026-01-01T00:00:00Z' }], presence_settings: [],
    });
    const jobs = await at(iso, () => R.readNextJobs(STUDIO, today, new Date(iso).toISOString()));
    const card = await at(iso, () => S.dealNextJob({ id: STUDIO }, { kind: 'client', userId: OWNER }, { id: DEAL, stage: 'proposal' }, { proposals: [prop(ends)], contracts: [], invoices: [], recurring: [], last_contacted_at: null, tz: LA }));
    return `Home: ${(jobs || []).map((j) => j.key).join(',') || 'nothing'} · deal: ${card?.key}`;
  };
  ok('K · its link stopped at 4:10 PM: at 4:30 Home and the deal both say it ran out', (await home(DEC21, '2026-12-21', GONE)) === 'Home: proposal:expired · deal: proposal:expired', await home(DEC21, '2026-12-21', GONE));
  ok('K · …and all the next day', (await home('2026-12-22T18:00:00Z', '2026-12-22', GONE)) === 'Home: proposal:expired · deal: proposal:expired', await home('2026-12-22T18:00:00Z', '2026-12-22', GONE));
  ok('K · one good until 6 PM is still with them', /^Home: nothing · deal: proposal:out/.test(await home(DEC21, '2026-12-21', LEFT)), await home(DEC21, '2026-12-21', LEFT));
  ok('K · with only a day to go by, one that ended before that day has run out', N.nextStep({ deal: { id: DEAL, stage: 'proposal' }, proposals: [prop('2026-12-20T18:00:00Z')], contracts: [], invoices: [], today: '2026-12-21' }).key === 'proposal:expired');
}

// ═══ L · Plan my week: the day an estimate runs out ═══
{
  const { handleClientTools } = await import(`${P}/agency/client_tools.ts`);
  const { estimateExpiresAt } = await import(`${P}/lib/estimates.ts`);
  // sent at 10 AM on Nov 20, 21, 23, 27 and 28 in Burbank, so good through Dec 20, 21, 23, 27 and 28
  const est = (n, day, zone = LA) => ({ id: U(n, 'e'), site_id: STUDIO, deal_id: DEAL, title: '', subtotal_cents: n * 10000, status: 'sent', deleted_at: null, created_at: `${day}T18:00:00Z`, expires_at: estimateExpiresAt(Date.parse(`${day}T18:00:00Z`), zone) });
  const week = async (iso, today, list, zone = LA) => {
    db.reset({ presence_estimates: list, presence_recurring_invoices: [], presence_locations: [{ id: U(1, '9'), site_id: STUDIO, timezone: zone, created_at: '2026-01-01T00:00:00Z' }],
      presence_deals: [{ id: DEAL, site_id: STUDIO, title: 'Bakery site', converted_client_id: null, converted_site_id: null, deleted_at: null, stage: 'proposal' }], presence_invoices: [], presence_tasks: [], presence_deal_tasks: [], presence_projects: [], presence_contacts: [] });
    const r = await at(iso, () => handleClientTools(new Request(`https://x/agency/week?today=${today}`), '/agency/week', 'GET', { agency_id: U(1, 'f'), member_id: U(2, 'f'), role: 'owner', email: 'owner@studio.example' }, { kind: 'client', userId: OWNER, email: 'owner@studio.example' }, {}, { ownSite: async () => ({ id: STUDIO, client_id: null }), needs: async () => ({ rows: [], rest: [], snoozed: [] }), gather: async () => ({ links: [], clientNames: {} }) }));
    const d = (await r.json()).data;
    return (d?.clients || []).flatMap((c) => c.items).filter((i) => i.key.startsWith('estimate:')).map((i) => `${/\$\d+/.exec(i.what)[0]} ${i.day}`).sort().join(' | ');
  };
  const five = [est(1, '2026-11-20'), est(2, '2026-11-21'), est(3, '2026-11-23'), est(4, '2026-11-27'), est(5, '2026-11-28')];
  const said = await week(DEC21, '2026-12-21', five);
  ok('L · each estimate is on its own last day, as its page says it: it was always the day after', said === '$200 2026-12-21 | $300 2026-12-23 | $400 2026-12-27', said);
  ok('L · …the same in the morning: the one that ran out last night is gone, and the week’s last day is in', (await week('2026-12-21T17:00:00Z', '2026-12-21', five)) === '$200 2026-12-21 | $300 2026-12-23 | $400 2026-12-27', await week('2026-12-21T17:00:00Z', '2026-12-21', five));
  const ny = await week('2026-12-21T17:00:00Z', '2026-12-21', [est(3, '2026-11-23', NY)], NY);
  ok('L · …and for a studio in New York', ny === '$300 2026-12-23', ny);
}

// ═══ M · A limit that says “today … tomorrow” turns at the business's own midnight ═══
{
  const under = globalThis.fetch;
  let hits = new Map(), mailGoes = true;
  const say = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), q = new URL(u);
    if (u.includes('/rpc/rate_hit')) {   // the limiter's own table, with one of each allowance left: the first press is the last allowed
      const b = JSON.parse(String(init.body)), key = `${b.p_bucket}|${b.p_window}`;
      hits.set(key, (hits.get(key) ?? b.p_max - 1) + 1);
      return say(hits.get(key) <= b.p_max);
    }
    if (u.includes('/rest/v1/rate_limit_state') && init.method === 'DELETE') { hits.delete(`${q.searchParams.get('bucket_key').slice(3)}|${q.searchParams.get('window_start').slice(3)}`); return say([]); }
    if (u.startsWith('https://api.resend.com/emails')) return mailGoes ? say({ id: 'e1' }) : say({ message: 'no' }, 500);
    return /\/(rest|auth)\/v1\//.test(u) ? under(url, init) : say({ places: [] });   // Google and the client's own website, with nothing to say
  };
  Deno.env.set('PLACES_KEY', 'made-up');
  const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'agency', custom_domain: 'bakery.example', netlify_site_id: null, last_published_at: '2026-10-01T00:00:00Z' };
  const studio = { kind: 'client', userId: OWNER, email: 'owner@studio.example', scope: { site_id: SITE, name: 'Corner Bakery' } };
  const post = (b) => new Request('https://x/', { method: 'POST', body: JSON.stringify(b) });
  const [{ handleProspectDiscover }, { handleVisibilityCheck }, { handleMapsFind, handleMapsNames }, { handleProspectPack }, { handleConnectionAsk }] = await Promise.all(['prospects', 'visibility', 'rank_grid', 'pitch_pack', 'connections'].map((f) => import(`${P}/routes/${f}.ts`)));
  let shop = 0;
  const press = {
    'finding prospects': () => handleProspectDiscover(post({ trade: 'plumbers', town: 'Burbank' }), site, studio, {}),
    'checking a site': () => handleVisibilityCheck(site, {}),
    'finding a business on the map': () => handleMapsFind(post({ query: 'Corner Bakery, Burbank' }), site, studio, {}),
    'naming the places on it': () => handleMapsNames(new Request('https://x/?ids=ChIJmadeupplace00000000001'), site, studio, {}),
    'making a pitch pack': () => handleProspectPack(post({}), site, studio, U(++shop, '5'), {}),
    'making one again': () => handleProspectPack(post({ rebuild: true }), site, studio, U(9, '5'), {}),
    'asking a client to connect Google': () => handleConnectionAsk(post({}), site, studio, {}),
  };
  const seed = (zone) => {
    hits = new Map(); shop = 0; mailGoes = true;
    const prospect = (n) => ({ id: U(n, '5'), site_id: SITE, business_name: `Shop ${n}`, phone: '', website: '', address: 'Burbank, CA', industry: 'Florist', site_health: 'no_website', score: 5, status: 'New', source: 'manual', notes: '', deal_id: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' });
    db.reset({
      presence_sites: [site], clients: [{ id: CLIENT, name: 'Dana Baker', email: 'dana@bakery.example' }],
      presence_locations: [{ id: U(1, '9'), site_id: SITE, timezone: zone, created_at: '2026-01-01T00:00:00Z' }],
      presence_prospects: [1, 2, 3, 9].map(prospect),
      presence_pitch_packs: [{ id: U(9, '4'), site_id: SITE, prospect_id: U(9, '5'), token: 'made-up', status: 'ready', pieces: {}, built_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }],
      presence_entitlements: [], presence_connections: [], presence_connection_events: [], presence_plan_notices: [], presence_service_links: [], email_suppressions: [], tool_usage: [], presence_identity: [], presence_settings: [], presence_contacts: [],
    });
  };
  const said = async (fn, iso) => {
    if (fn === press['making one again']) Object.assign(db.tables.presence_pitch_packs[0], { status: 'ready' });
    const r = await at(iso, fn), b = await r.json();
    return r.status === 429 ? (/today/.test(b.message || '') ? 'no more today' : `429 ${b.message}`) : r.status >= 500 && !['failed', 'resting'].includes(b.error) ? `${r.status} ${b.error}` : 'goes';
  };
  const days = async (zone, name, times) => { seed(zone); const out = []; for (const t of times) out.push(await said(press[name], t)); return out.join(', '); };
  const TWO = '2026-12-21T22:00:00Z';   // 2 PM on Dec 21 in Burbank
  for (const name of Object.keys(press)) {
    let d = await days(LA, name, [TWO, DEC21, '2026-12-22T08:05:00Z']);
    ok(`M · ${name}: the day's last at 2 PM in Burbank, none at 4:30, and again five past midnight`, d === 'goes, no more today, goes', d);
    d = await days(LA, name, [DEC21, '2026-12-22T17:00:00Z']);
    ok(`M · …and the day's last at 4:30 PM: “tomorrow” is true at 9 the next morning`, d === 'goes, goes', d);
  }
  let d = await days(NY, 'finding prospects', ['2026-12-31T23:00:00Z', '2027-01-01T04:30:00Z', '2027-01-01T05:05:00Z']);
  ok('M · in New York: 6 PM on Dec 31, none at 11:30, and again five minutes into January', d === 'goes, no more today, goes', d);
  d = await days(LA, 'finding prospects', ['2026-11-01T07:30:00Z', '2026-11-02T07:30:00Z', '2026-11-02T08:05:00Z']);
  ok('M · the day the clocks go back is one day, its 25 hours', d === 'goes, no more today, goes', d);

  seed(LA); mailGoes = false;
  const ask = async (iso) => { const r = await at(iso, press['asking a client to connect Google']); return (await r.json()).data?.emailed; };
  const none = await ask(DEC21); mailGoes = true;
  ok('M · an ask whose email didn’t go is given back: the next press sends it', none === false && (await ask('2026-12-22T01:35:00Z')) === true, none);

  seed(LA); db.fail.add('presence_locations');
  d = [await said(press['finding prospects'], TWO), await said(press['finding prospects'], '2026-12-21T22:05:00Z')].join(', ');
  db.fail.clear();
  ok('M · its clock can’t be read: the limit still holds', d === 'goes, no more today', d);
  globalThis.fetch = under; Deno.env.delete('PLACES_KEY');
}

// ═══ N · The dates on the website itself: the privacy page's, and each review's ═══
{
  const { renderSnapshot, getTemplate } = await import(`${P}/lib/render.ts`);
  const { serializeDraft, draftSectionHtml } = await import(`${P}/lib/serializer.ts`);
  const { handleGoogleReviewsPublic } = await import(`${P}/routes/google_reviews.ts`);
  const T = ['business-classic', '1.0.0'], { manifest } = getTemplate(...T);
  const fixture = JSON.parse(await Deno.readTextFile(new URL(`${P}/templates/${T.join('/')}/fixture.json`, import.meta.url)));
  const privacy = async (published, zone) => {
    const s = structuredClone(fixture);
    Object.assign(s, { template_slug: T[0], template_version: T[1], created_at: published });
    s.content.locations[0].timezone = zone;
    return (/Effective (\S+?)</.exec((await renderSnapshot(s, { baseUrl: 'https://example.com' }))['privacy/index.html']) || [])[1];
  };
  let d = [await privacy('2026-12-22T00:30:00.000Z', LA), await privacy('2027-01-01T00:30:00.000Z', LA), await privacy('2027-01-01T04:30:00.000Z', NY), await privacy('2026-11-02T07:59:00.000Z', LA)].join(' ');
  ok('N · a privacy page published at 4:30 PM on Dec 21 in Burbank is dated that day, not the next', d === '2026-12-21 2026-12-31 2026-12-31 2026-11-01', d);

  const wall = [{ id: 'rw1', type: 'reviews_wall', title: 'Reviews', max: 12, google: true }];
  const seed = (zone) => db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', offline_at: null }], presence_identity: [{ id: U(1, 'a'), site_id: SITE, business_name: 'Corner Bakery' }],
    presence_locations: [{ id: U(1, '9'), site_id: SITE, timezone: zone, created_at: '2026-01-01T00:00:00Z' }], presence_settings: [{ site_id: SITE, blocks: wall }],
    presence_reviews: [{ id: U(2, 'a'), site_id: SITE, reviewer_name: 'Pat', rating: 5, body: 'The best sourdough in town.', status: 'approved', approved_at: DEC31, created_at: '2026-12-30T18:00:00Z' }],
    presence_google_reviews: [{ id: U(3, 'a'), site_id: SITE, reviewer: 'Lee', anonymous: false, rating: 5, comment: 'Lovely.', reply: null, written_at: DEC21, read_at: DEC31 }],
    presence_agency_clients: [], presence_connected_data: [],
  });
  const days = async (zone) => {
    seed(zone);
    const { snapshot } = await serializeDraft(SITE, manifest, { templateSlug: T[0], templateVersion: T[1], now: '2027-01-02T20:00:00.000Z' });
    const drawn = (await draftSectionHtml(SITE, manifest, wall, 0, '2027-01-02T20:00:00.000Z')).html;
    const google = (await (await at('2027-01-02T20:00:00Z', () => handleGoogleReviewsPublic(new Request('https://x/'), SITE))).json()).data?.reviews?.[0]?.date;
    return { published: JSON.stringify(snapshot).match(/"date":"(2026-12-3\d|2027-01-\d\d)"/)?.[1], canvas: /rw-date" datetime="([^"]+)"/.exec(drawn)?.[1], google };
  };
  d = await days(LA);
  ok('N · a review approved at 4:30 PM on Dec 31 in Burbank is dated Dec 31 on the site, not January', d.published === '2026-12-31', d);
  ok('N · …and in the editor', d.canvas === '2026-12-31', d);
  ok('N · a Google review written at 4:30 PM on Dec 21 there is dated Dec 21', d.google === '2026-12-21', d);
  d = await days('Asia/Tokyo');
  ok('N · …each by the business’s own clock: in Tokyo both are the next day', d.published === '2027-01-01' && d.canvas === '2027-01-01' && d.google === '2026-12-22', d);
  seed(LA); db.fail.add('presence_locations');
  const down = await at('2027-01-02T20:00:00Z', () => handleGoogleReviewsPublic(new Request('https://x/'), SITE)), downSays = await down.json();
  db.fail.clear();
  ok('N · its clock can’t be read: visitors still see the reviews', down.status === 200 && downSays.data?.reviews?.length === 1, downSays);
}

// ═══ O · a day kept on the business's clock isn't read by a window counted on London's (the shape of review F494) ═══
{
  const { loadReportData, monthWindow } = await import(`${P}/ops/monthly_report.ts`);
  const kept = (day, critical) => ({ site_id: SITE, day, critical, warning: 0, fingerprints: [], score: 90, checked_at: `${day}T09:00:00Z` });
  const report = async (zone, month, rows) => {
    db.reset({ presence_health_days: rows });
    return (await at('2027-01-05T18:00:00Z', () => loadReportData({ id: SITE, client_id: CLIENT }, monthWindow(month, zone), zone))).health?.n;
  };
  const december = [kept('2026-12-01', 7), kept('2026-12-30', 3), kept('2026-12-31', 1), kept('2027-01-01', 9)];
  ok('O · December’s report takes Dec 31’s check, not the next day’s, in Burbank', await report(LA, '2026-12', december) === 1, await report(LA, '2026-12', december));
  // December ends at 1 PM in London on the 31st for a client in Sydney: the window stopped at the 30th
  ok('O · …and in Sydney, where the month is over while it is still Dec 31 in London', await report('Australia/Sydney', '2026-12', december) === 1, await report('Australia/Sydney', '2026-12', december));
  const october = [kept('2026-10-30', 4), kept('2026-10-31', 2), kept('2026-11-01', 8)];
  ok('O · …and for a month whose last night the clocks go back after, in Berlin and in Burbank', await report('Europe/Berlin', '2026-10', october) === 2 && await report(LA, '2026-10', october) === 2, [await report('Europe/Berlin', '2026-10', october), await report(LA, '2026-10', october)]);
}

console.log(`\n════ DAYS AND MONTHS WHERE THE BUSINESS IS (builder item 735): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
