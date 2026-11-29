// ── Who hears about a site's bookings and enquiries, and how much (builder items 515, 516, 449) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/owner_alerts_515_516_449_test.mjs
//
// The Nov 29 live test: a booking on a client's site with no email anywhere landed, and no email
// went to anyone; the studio saw it only as news in its bell, and Home said "Nothing, all quiet".
// The review: a flooded form could send 7,200 owner alerts a day. On the repo's pretend database:
// PART A — item 515, the one rule: Business details, then the customer's email (any of its four
//          places), then the studio that looks after the site, then (only the platform's own
//          site) the platform; and the words the site says while no email is set.
// PART B — …every site alert follows it: a booking, a booking moved, an enquiry, a review reach
//          the studio when the business has no email, and say why, opening that client.
// PART C — item 449, the ceiling: 20 alerts an hour for one site go one by one, the rest wait
//          for one summary when the hour is over, sent once.
// PART D — item 516: a booking waiting for a yes is a Needs you row, and is reminded once, the
//          morning after it came in, on the site's clock.
// PART E — item 515's warning: on the site's notices and in the publish check's list.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.delete('AGENCY_SITE_ID');

const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const fake = globalThis.fetch;
const mail = [];
let limiter = () => true;   // rate_hit's answer
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), m = (init.method || 'GET').toUpperCase();
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response(JSON.stringify(limiter(JSON.parse(String(init.body || '{}')))), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/emails')) { mail.push(JSON.parse(String(init.body))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (m === 'HEAD') {   // svcCount: the rows a GET would give, as Content-Range
    const r = await fake(u, { ...init, method: 'GET' });
    const n = (await r.json().catch(() => [])).length || 0;
    return new Response(null, { status: 200, headers: { 'content-range': n ? `0-${n - 1}/${n}` : '*/0' } });
  }
  return fake(url, init);
};
const SB = await import('../../supabase/functions/presence/lib/service_bridge.ts');
const OA = await import('../../supabase/functions/presence/lib/owner_alerts.ts');
const BK = await import('../../supabase/functions/presence/routes/booking.ts');
const CM = await import('../../supabase/functions/presence/routes/commercial.ts');
const RV = await import('../../supabase/functions/presence/routes/reviews.ts');
const NY = await import('../../supabase/functions/presence/agency/needs_you.ts');
const WS = await import('../../supabase/functions/presence/routes/workspace.ts');
const LC = await import('../../supabase/functions/presence/commerce/lifecycle.ts');

const SITE = '11111111-1111-4111-8111-111111111111', CUST = '22222222-2222-4222-8222-222222222222';
const STUDIO = '33333333-3333-4333-8333-333333333333', STUDIO_OWNER = '44444444-4444-4444-8444-444444444444';
const PROJ = '55555555-5555-4555-8555-555555555555';
const appt = (n, over = {}) => ({ id: `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`, site_id: SITE, type_name: 'Home plumbing visit', slot_start_local: '2026-12-02T10:00', slot_start: '2026-12-02T18:00:00Z', customer_name: 'Live Test', customer_phone: '555-0100', status: 'pending', timezone: 'America/Los_Angeles', created_at: '2026-11-29T18:44:00Z', ...over });
// a client's site with no email anywhere, looked after by a studio (the live test's plumber)
const world = (over = {}) => ({
  presence_sites: [{ id: SITE, client_id: CUST, status: 'live', edition: 'presence' }, { id: STUDIO, client_id: STUDIO_OWNER, status: 'live', edition: 'presence' }],
  presence_identity: [{ site_id: SITE, business_name: 'Review Test Plumber', email: '' }, { site_id: STUDIO, business_name: 'Davis Studio', email: 'studio@studio.test' }],
  clients: [{ id: CUST, name: 'Review Test Plumber', email: null, contact_email: null, contact_id: null }, { id: STUDIO_OWNER, name: 'Davis Studio', email: 'owner@studio.test' }],
  presence_contacts: [], contacts: [],
  presence_service_links: [{ project_id: PROJ, agency_site_id: STUDIO, customer_site_id: SITE, customer_client_id: CUST, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
  presence_agency_clients: [], presence_plan_notices: [], presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
  presence_appointments: [], presence_form_submissions: [], presence_settings: [], presence_brand_kits: [],
  ...over,
});

// ═══ PART A — the one rule ═══
{
  db.reset(world({ presence_identity: [{ site_id: SITE, business_name: 'Review Test Plumber', email: 'owner@plumber.test' }] }));
  let r = await SB.siteAlertRecipient(SITE);
  ok('A1: Business details\' email comes first', r.to === 'owner@plumber.test' && r.via === 'business' && r.ownerClientId === CUST);
  db.reset(world({ clients: [{ id: CUST, name: 'Review Test Plumber', email: 'pat@plumber.test' }] }));
  r = await SB.siteAlertRecipient(SITE);
  ok('A2: none there: the customer\'s own email', r.to === 'pat@plumber.test' && r.via === 'customer');
  db.reset(world({ presence_contacts: [{ id: 'p1', site_id: STUDIO, client_id: CUST, name: 'Pat', email: 'pat.person@plumber.test', deleted_at: null, created_at: '2026-11-01T00:00:00Z' }] }));
  r = await SB.siteAlertRecipient(SITE);
  ok('A3: …wherever the customer\'s email is kept (here the person on their record)', r.to === 'pat.person@plumber.test' && r.via === 'customer');
  db.reset(world());
  r = await SB.siteAlertRecipient(SITE);
  ok('A4: no email at all: the studio that looks after the site hears, at its own address', r.to === 'studio@studio.test' && r.via === 'studio' && r.studioSiteId === STUDIO && r.businessName === 'Review Test Plumber');
  // a site on the studio's list with no service link, whose studio owner has no seat to find the studio's site by
  db.reset(world({ presence_service_links: [], presence_agency_clients: [{ agency_id: 'ag-1', site_id: SITE, status: 'active' }],
    presence_agency_members: [{ agency_id: 'ag-1', user_id: null, email: 'studio-owner@studio.test', role: 'owner', status: 'active', created_at: '2026-01-01T00:00:00Z' }], presence_site_members: [] }));
  r = await SB.siteAlertRecipient(SITE);
  ok('A4b: …and when the studio\'s own site can\'t be found, the studio\'s owner on its team hears', r.to === 'studio-owner@studio.test' && r.via === 'studio');
  db.reset(world({ presence_service_links: [] }));
  r = await SB.siteAlertRecipient(SITE);
  ok('A5: no studio either: nobody, said plainly', r.to === '' && r.via === 'none');
  Deno.env.set('AGENCY_SITE_ID', SITE); Deno.env.set('OPS_ALERT_EMAIL', 'ops@platform.test');
  r = await SB.siteAlertRecipient(SITE);
  ok('A6: the platform\'s own site falls back to the platform\'s address, and only that site', r.to === 'ops@platform.test' && r.via === 'platform');
  Deno.env.delete('AGENCY_SITE_ID'); Deno.env.delete('OPS_ALERT_EMAIL');
  ok('A7: the words while no email is set: nobody, or only the studio; nothing once the business hears', SB.siteAlertWarning('none') === 'Nobody will hear about enquiries or bookings: add an email in Business details.' && /go only to the studio: add one in Business details\./.test(SB.siteAlertWarning('studio')) && SB.siteAlertWarning('business') === '' && SB.siteAlertWarning('customer') === '');
}

// ═══ PART B — every site alert follows it ═══
{
  db.reset(world());
  mail.length = 0;
  await BK.notifyOwnerOfBooking(SITE, appt(1), 'pending');
  const b = mail[0];
  ok('B1: the live test\'s booking now reaches the studio', mail.length === 1 && b.to === 'studio@studio.test');
  ok('B2: …naming the business in the subject and saying why it came to them', /^New booking — Home plumbing visit on Review Test Plumber’s website$/.test(b.subject) && /This came to you because no email is set for Review Test Plumber\./.test(b.html), b && b.subject);
  ok('B3: …and its button opens that client\'s bookings', new RegExp(`presence\\.html\\?client=${SITE}#bookings`).test(b.html));
  ok('B4: the booking is still on the bell, for the site', db.tables.presence_plan_notices.some((n) => n.kind === 'new_booking' && n.period === `appt:${appt(1).id}`));
  mail.length = 0;
  await CM.notifyOwnerOfLead(SITE, { id: 'bbbbbbbb-0000-4000-8000-000000000001', form_kind: 'contact', name: 'Live Test', email: 'visitor@example.test', phone: '', message: 'Hello' });
  ok('B5: an enquiry reaches the studio too, opening it inside that client', mail.length === 1 && mail[0].to === 'studio@studio.test' && mail[0].subject === 'New contact from Review Test Plumber’s website' && /inbox\.html\?client=11111111-1111-4111-8111-111111111111#enquiries\?sel=lead:bbbbbbbb/.test(mail[0].html), mail[0] && mail[0].subject);
  mail.length = 0;
  await BK.notifyOwnerOfChange(SITE, { ...appt(2), status: 'pending', updated_at: '2026-11-30T00:00:00Z' }, '2026-12-01T09:00');
  ok('B6: a booking moved reaches the studio, saying whose', mail.length === 1 && mail[0].to === 'studio@studio.test' && /^Review Test Plumber: Booking moved/.test(mail[0].subject));
  mail.length = 0;
  await RV.notifyOwnerOfReview(SITE, { id: 'r1', reviewer_name: 'Sam', rating: 5, body: 'Great' });
  ok('B7: a review reaches the studio, naming the site', mail.length === 1 && mail[0].to === 'studio@studio.test' && /New review from Sam on Review Test Plumber’s website/.test(mail[0].subject));
  db.reset(world({ presence_identity: [{ site_id: SITE, business_name: 'Review Test Plumber', email: 'owner@plumber.test' }] }));
  mail.length = 0;
  await BK.notifyOwnerOfBooking(SITE, appt(3), 'pending');
  ok('B8: a business with its own email hears as before: its subject, no "came to you" line, its own bookings', mail.length === 1 && mail[0].to === 'owner@plumber.test' && mail[0].subject === 'New booking — Home plumbing visit' && !/came to you/.test(mail[0].html) && /presence\.html#bookings/.test(mail[0].html));
}

// ═══ PART C — item 449, the ceiling ═══
{
  const restore = pinClock('2026-11-29T15:10:00Z');
  db.reset(world({ presence_identity: [{ site_id: SITE, business_name: 'Review Test Plumber', email: 'owner@plumber.test' }] }));
  mail.length = 0;
  let hits = 0;
  limiter = () => (++hits <= OA.OWNER_ALERTS_PER_HOUR);
  for (let n = 1; n <= 25; n++) {
    const id = `cccccccc-0000-4000-8000-${String(n).padStart(12, '0')}`;
    db.tables.presence_form_submissions.push({ id, site_id: SITE, form_kind: 'contact', name: `Person ${n}`, spam: false, status: 'new', created_at: `2026-11-29T15:${String(10 + Math.floor(n / 3)).padStart(2, '0')}:00Z` });
    await CM.notifyOwnerOfLead(SITE, { id, form_kind: 'contact', name: `Person ${n}`, email: `p${n}@example.test`, phone: '', message: 'Hi' });
  }
  const flood = db.tables.presence_plan_notices.filter((n) => String(n.period).startsWith('flood:'));
  ok('C1: 25 enquiries in an hour: the first 20 emailed one by one, the rest held', mail.length === 20 && hits === 25, `${mail.length} emails`);
  ok('C2: …one silent row says a summary is owed for that hour', flood.length === 1 && flood[0].period === OA.floodPeriod(SITE, Date.parse('2026-11-29T15:10:00Z')) && flood[0].status === 'dismissed');
  ok('C3: the ceiling uses the same window as every other limit, an hour', OA.alertHour(Date.parse('2026-11-29T15:59:59Z')) === '2026-11-29T15:00:00.000Z' && OA.readFloodPeriod(flood[0].period)?.siteId === SITE);
  for (const r of db.tables.presence_plan_notices) r.created_at = '2026-11-29T15:10:00Z';   // the database's now() (the pretend one stamps its own fixed day)
  mail.length = 0;
  let s = await LC.runLeadFollowups(0);
  ok('C4: no summary while the hour is still going', mail.filter((m) => /came in between/.test(m.subject)).length === 0 && s !== null);
  pinClock('2026-11-29T16:05:00Z');
  await OA.runOwnerAlertSummaries();
  const sum = mail.filter((m) => /came in between/.test(m.subject));
  ok('C5: once the hour is over: ONE summary, with the count and the hour on the site\'s clock', sum.length === 1 && sum[0].subject === '25 new enquiries came in between 7 am and 8 am' && sum[0].to === 'owner@plumber.test' && /The first 20 each had an email of their own/.test(sum[0].html), sum[0] && sum[0].subject);
  await OA.runOwnerAlertSummaries();
  ok('C6: …and never twice', mail.filter((m) => /came in between/.test(m.subject)).length === 1);
  limiter = () => { throw new Error('limiter down'); };
  ok('C7: a broken limiter never costs the owner an alert (fail-open)', await OA.ownerAlertGate(SITE, CUST) === true);
  limiter = () => true;
  restore();
}

// ═══ PART D — item 516, a booking waiting for a yes ═══
{
  const nowIso = '2026-11-30T17:30:00Z';   // 9:30 am Nov 30 in Burbank, the morning after
  const CS = await import('../../supabase/functions/presence/lib/client_site_needs.ts');
  ok('D0: the one rule (lib/client_site_needs.ts): waiting for a yes and still to come; confirmed, declined or past, no', CS.bookingWaitsForYes(appt(1), Date.parse(nowIso)) && !CS.bookingWaitsForYes({ ...appt(1), status: 'confirmed' }, Date.parse(nowIso)) && !CS.bookingWaitsForYes({ ...appt(1), status: 'canceled' }, Date.parse(nowIso)) && !CS.bookingWaitsForYes(appt(1), Date.parse('2026-12-02T19:00:00Z')) && !CS.bookingWaitsForYes({ ...appt(1), slot_start: 'soon' }, Date.parse(nowIso)));
  ok('D0b: Needs you applies the rule itself, whatever it is handed', !NY.buildNeedsYou({ nowIso, links: [{ site_id: SITE, status: 'active' }], clientNames: {}, bookings: [{ ...appt(1), status: 'confirmed' }, { ...appt(2), slot_start: '2026-11-29T18:00:00Z' }] }).some((r) => r.kind === 'booking'));
  db.reset(world({ presence_appointments: [appt(1), { ...appt(5), status: 'confirmed' }, { ...appt(6), slot_start: '2026-11-29T00:00:00Z' }, { ...appt(7), site_id: STUDIO }] }));
  const read = await CS.readWaitingBookings([SITE], nowIso);
  ok('D0c: the one read gives the waiting bookings of the sites asked about, and nothing else', read.ok && read.rows.length === 1 && read.rows[0].id === appt(1).id);
  const rows = NY.buildNeedsYou({ nowIso, today: '2026-11-30', links: [{ site_id: SITE, status: 'active' }], clientNames: { [SITE]: 'Review Test Plumber' },
    bookings: [appt(1), { ...appt(2), site_id: '99999999-9999-4999-8999-999999999999' }] });
  const row = rows.find((r) => r.kind === 'booking');
  ok('D1: a booking waiting for a yes is a Needs you row, naming the customer\'s business and who asked', !!row && row.key === `booking:${appt(1).id}` && row.name === 'Review Test Plumber' && row.what === 'Live Test asked for Home plumbing visit: waiting for a yes', JSON.stringify(row));
  ok('D2: …with its time, one verb, and the client\'s bookings behind it', row && row.when === 'For Wed, Dec 2 at 10:00 AM · asked yesterday' && row.verb === 'Confirm' && row.href === `/presence.html?client=${SITE}#bookings`, row && row.when);
  ok('D3: …so Home\'s row for that customer says it (Next) and the Customers filter can follow', NY.needsYouPayload({ nowIso, today: '2026-11-30', links: [{ site_id: SITE, status: 'active' }], clientNames: { [SITE]: 'Review Test Plumber' }, bookings: [appt(1)] }).next_by_site[SITE]?.kind === 'booking');
  ok('D4: not a site the studio doesn\'t look after, nor one it turned off', rows.filter((r) => r.kind === 'booking').length === 1 && !NY.buildNeedsYou({ nowIso, links: [{ site_id: SITE, status: 'active' }], clientNames: {}, bookings: [appt(1)], quiet: [SITE] }).some((r) => r.kind === 'booking'));
  ok('D5: the morning after, from 9 on the site\'s clock: due; the same day, or before 9: not yet; its time gone: never', OA.bookingWaitingDue(appt(1), 'America/Los_Angeles', Date.parse(nowIso)) === true && OA.bookingWaitingDue(appt(1), 'America/Los_Angeles', Date.parse('2026-11-29T23:00:00Z')) === false && OA.bookingWaitingDue(appt(1), 'America/Los_Angeles', Date.parse('2026-11-30T15:30:00Z')) === false && OA.bookingWaitingDue(appt(1), 'America/Los_Angeles', Date.parse('2026-12-02T19:00:00Z')) === false && OA.bookingWaitingDue({ ...appt(1), status: 'confirmed' }, 'America/Los_Angeles', Date.parse(nowIso)) === false);
  const restore = pinClock(nowIso);
  db.reset(world({ presence_appointments: [appt(1), appt(4, { created_at: '2026-11-30T16:00:00Z' })] }));
  mail.length = 0;
  const r1 = await LC.runBookingFollowups(50);
  const r2 = await OA.runBookingWaitingNudges(50);
  const waitMail = mail.filter((m) => /still waiting for your yes/.test(m.subject));
  ok('D6: the booking from yesterday is reminded once, the one from this morning isn\'t yet', r1.waiting === 1 && r2.nudged === 0 && waitMail.length === 1, JSON.stringify([r1, r2]));
  ok('D7: …by the one rule (here the studio, naming the business), saying who asked for what and when, with Confirm or decline', waitMail[0] && waitMail[0].to === 'studio@studio.test' && /^Review Test Plumber: A booking is still waiting for your yes: Home plumbing visit$/.test(waitMail[0].subject) && /Live Test asked for Home plumbing visit on Wednesday, Dec 2 at 10:00 AM/.test(waitMail[0].html) && /Confirm or decline/.test(waitMail[0].html));
  ok('D8: …once: a silent row per booking is the gate', db.tables.presence_plan_notices.filter((n) => n.period === `waiting:${appt(1).id}`).length === 1);
  restore();
}

// ═══ PART E — item 515's warning ═══
{
  const OPERATOR = { kind: 'operator', userId: 'op-1', email: 'ops@example.com' };
  const siteRow = { id: SITE, client_id: CUST, status: 'live', edition: 'presence' };
  db.reset(world({ presence_service_links: [] }));
  const feed = async () => (await (await WS.handlePortalFeed('', siteRow, OPERATOR, {})).json()).data;
  let d = await feed();
  let n = (d?.notices || []).find((x) => x.kind === 'no_alert_email');
  ok('E1: no email anywhere: the site\'s notices say nobody will hear, with a way to Business details', !!n && n.headline === 'Nobody will hear about enquiries or bookings' && n.href === '/presence.html#business' && n.dismissible === false, JSON.stringify(n));
  db.reset(world());
  d = await feed();
  n = (d?.notices || []).find((x) => x.kind === 'no_alert_email');
  ok('E2: only the studio hears: it says that', !!n && /go only to the studio/.test(n.headline));
  db.reset(world({ presence_identity: [{ site_id: SITE, business_name: 'Review Test Plumber', email: 'owner@plumber.test' }] }));
  d = await feed();
  ok('E3: an email set: no such notice', !(d?.notices || []).some((x) => x.kind === 'no_alert_email'));
  ok('E4: at studio level the studio\'s own site\'s says so on its Website page, not in the sales Inbox (and Home leaves it to the Website page)', WS.STUDIO_WEBSITE_NOTICE_KINDS.has('no_alert_email') && NY.NEEDS_WEBSITE_KINDS.has('no_alert_email'));
  // the publish check's list: the business-classic template, drafted, with no email anywhere
  const fixture = JSON.parse(Deno.readTextFileSync(new URL('../../supabase/functions/presence/templates/business-classic/1.0.0/fixture.json', import.meta.url)));
  const { handleChanges } = await import('../../supabase/functions/presence/routes/room.ts');
  const tsite = { id: SITE, client_id: CUST, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', netlify_site_id: null, custom_domain: null, last_published_at: null };
  db.reset(world({ presence_service_links: [], presence_settings: [{ site_id: SITE, pages: fixture.content.settings?.pages || [], nav: fixture.content.settings?.nav || [] }], presence_identity: [{ site_id: SITE, ...fixture.content.identity, email: '' }] }));
  const ch = await (await handleChanges(tsite, {})).json().catch(() => null);
  const w = (ch?.data?.warning_list || []).find((x) => x.field === 'identity.email');
  ok('E5: the publish check\'s list carries it as a warning (it never stops a publish)', !!w && w.message === 'Nobody will hear about enquiries or bookings: add an email in Business details.' && !(ch?.data?.blocker_list || []).some((x) => x.field === 'identity.email'), JSON.stringify(ch?.data?.warning_list));
  db.tables.presence_identity[0].email = 'owner@plumber.test';
  const ch2 = await (await handleChanges(tsite, {})).json().catch(() => null);
  ok('E6: …and is gone once an email is set', !(ch2?.data?.warning_list || []).some((x) => x.field === 'identity.email'));
}

const failed = results.filter((p) => !p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
