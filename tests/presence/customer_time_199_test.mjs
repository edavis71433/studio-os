// ── Log time on a customer (sales item 199, the light version) ───────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/customer_time_199_test.mjs
// Drives the real routes on the in-memory PostgREST: minutes, a day and a note; the month's total;
// who may see and change an entry; the business's own day; a failed read says so; the report line
// only after the tick, and only the total; Erase this person, Download and the full export know it.
// Every name is made up.
Deno.env.set('SITE_URL', 'https://app.test');
Deno.env.set('RESEND_KEY', 'test-resend-key');   // read as the mail code loads
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// Sunday Dec 20 2026, 9 pm Pacific: already Monday the 21st in UTC
pinClock('2026-12-21T05:00:00Z', { ticking: true });

const id = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const STUDIO = id(1), STUDIO_CLIENT = id(2), AG = id(3), OTHER = id(4), OTHER_AG = id(5);
const OWNER = id(11), MATE = id(12), MATE2 = id(13), CLIENT_USER = id(14), RIVAL = id(15);
const C1 = id(21), WS1 = id(22), C2 = id(23), C3 = id(24);
const E1 = id(31), E2 = id(32), E3 = id(33);
const P1 = id(41), P2 = id(42);
const users = { 'jwt-owner': { id: OWNER, email: 'owner@studio.test' }, 'jwt-mate': { id: MATE, email: 'mate@studio.test' }, 'jwt-mate2': { id: MATE2, email: 'second@studio.test' }, 'jwt-client': { id: CLIENT_USER, email: 'rosa@oak.test' }, 'jwt-rival': { id: RIVAL, email: 'rival@else.test' } };
const db = installFakePostgrest({ users, ownSite: { 'jwt-owner': STUDIO, 'jwt-client': WS1, 'jwt-rival': OTHER } });
const T = (t) => db.tables[t] || [];
const seat = (n, agency, user, role, email, name = '') => ({ id: id(n), agency_id: agency, user_id: user, role, email, display_name: name, status: 'active', created_at: '2026-01-01T00:00:00Z' });
const entry = (eid, over = {}) => ({ id: eid, site_id: STUDIO, customer_client_id: C1, minutes: 60, day: '2026-12-02', note: '', made_by: MATE, created_at: '2026-12-02T18:00:00Z', updated_at: '2026-12-02T18:00:00Z', ...over });
const world = (time = []) => ({
  presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT }, { id: WS1, client_id: C1 }, { id: OTHER, client_id: id(6) }],
  presence_agencies: [{ id: AG, status: 'active', home_site_id: STUDIO, name: 'Studio' }, { id: OTHER_AG, status: 'active', home_site_id: OTHER, name: 'Else' }],
  presence_agency_members: [seat(51, AG, OWNER, 'owner', 'owner@studio.test'), seat(52, AG, MATE, 'account_manager', 'mate@studio.test', 'Sam Field'), seat(53, AG, MATE2, 'account_manager', 'second@studio.test'), seat(54, OTHER_AG, RIVAL, 'owner', 'rival@else.test')],
  presence_agency_clients: [{ id: id(7), agency_id: AG, site_id: WS1 }],
  clients: [{ id: C1, name: 'Oak Street Bakery' }, { id: C2, name: 'Pine Cafe' }, { id: C3, name: 'Not theirs' }],
  presence_service_links: [{ id: id(61), agency_site_id: STUDIO, customer_client_id: C1, customer_site_id: WS1, status: 'active', created_at: '2026-01-01T00:00:00Z' }, { id: id(62), agency_site_id: OTHER, customer_client_id: C3, customer_site_id: null, status: 'active', created_at: '2026-01-01T00:00:00Z' }],
  presence_deals: [{ id: id(63), site_id: STUDIO, converted_client_id: C2, converted_site_id: null, deleted_at: null }],
  presence_locations: [{ id: id(64), site_id: STUDIO, timezone: 'America/Los_Angeles', created_at: '2026-01-01T00:00:00Z' }],
  presence_contacts: [{ id: P1, site_id: STUDIO, client_id: C1, name: 'Rosa Diaz', email: 'rosa@oak.test', deleted_at: null, created_at: '2026-01-01T00:00:00Z' }],
  presence_drafts: [], presence_customer_time: time,
});
const R = await import('../../supabase/functions/presence/routes/customer_time.ts');
const L = await import('../../supabase/functions/presence/lib/customer_time.ts');
const M = await import('../../supabase/functions/presence/ops/monthly_report.ts');
const A = await import('../../supabase/functions/presence/agency/auth.ts');
const E = await import('../../supabase/functions/presence/routes/erase_person.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); if (!p) console.log(`FAIL  ${n}${note ? ' : ' + note : ''}`); };
const studioSite = { id: STUDIO, client_id: STUDIO_CLIENT };
const who = (jwt) => ({ kind: 'client', userId: users[jwt].id, email: users[jwt].email, jwt, role: 'client', tenantId: null, requestId: 'r' });
async function call(jwt, method, path, body, site = studioSite) {
  A.forgetAgencyMembers();
  const url = new URL('https://x.test' + path);
  const quiet = console.error; console.error = () => {};
  try {
    const r = await R.handleCustomerTime(new Request(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), url.pathname, site, who(jwt), {});
    return { status: r.status, body: await r.json() };
  } finally { console.error = quiet; }
}
const list = (jwt, q = '', c = C1) => call(jwt, 'GET', `/sales/time?client_id=${c}${q}`);

// ── the words and the checks ──
ok('minutes read as hours and minutes', L.timeWords(200) === '3 hours 20 minutes' && L.timeWords(61) === '1 hour 1 minute' && L.timeWords(120) === '2 hours' && L.timeWords(1) === '1 minute' && L.timeWords(0) === '0 minutes');
ok('a month runs to the first of the next, over the year end too', L.monthSpan('2026-12').to === '2027-01-01' && L.monthSpan('2026-01').to === '2026-02-01' && L.monthSpan('2026-13') === null);
ok('minutes: whole, 1 or more, a day at most', [0, -5, 1.5, '', 'ten', null, 1441, true, [30]].every((minutes) => !L.checkTime({ minutes, day: '2026-12-01' }, '2026-12-20').ok) && L.checkTime({ minutes: '45', day: '2026-12-01' }, '2026-12-20').value.minutes === 45);
ok('a day that isn’t one, or hasn’t come, is refused', !L.checkTime({ minutes: 5, day: '2026-02-30' }, '2026-12-20').ok && !L.checkTime({ minutes: 5, day: '2026-12-21' }, '2026-12-20').ok);

// ── logging, the total, the business's own day ──
db.reset(world([entry(E1, { minutes: 90, note: 'Menu photos' }), entry(E2, { minutes: 30, day: '2026-11-30' })]));
let r = await call('jwt-mate', 'POST', '/sales/time', { client_id: C1, minutes: 25, note: ' Fixed the hours ' });
const made = T('presence_customer_time')[2] || {};
ok('a teammate logs time: 201, on the studio’s site, under their own id', r.status === 201 && made.site_id === STUDIO && made.customer_client_id === C1 && made.made_by === MATE && made.minutes === 25 && made.note === 'Fixed the hours', JSON.stringify(r));
ok('with no day given it is the business’s own day, not the UTC one', made.day === '2026-12-20', made.day);
r = await call('jwt-mate', 'POST', '/sales/time', { client_id: C1, minutes: 25, day: '2026-12-21' });
ok('…and tomorrow there is refused, though UTC is already on it', r.status === 400 && T('presence_customer_time').length === 3);
r = await list('jwt-mate');
ok('the month’s total counts that month only', r.status === 200 && r.body.data.month === '2026-12' && r.body.data.total_minutes === 115 && r.body.data.total_words === '1 hour 55 minutes' && r.body.data.entries.length === 2, JSON.stringify(r.body));
r = await list('jwt-mate', '&month=2026-11');
ok('another month opens on its own', r.body.data.total_minutes === 30);
r = await list('jwt-mate2');
ok('a teammate sees who logged each, and can’t change it', r.body.data.entries.every((e) => e.by === 'Sam Field' && e.can_change === false));
r = await list('jwt-owner');
ok('the owner can change every entry', r.body.data.entries.every((e) => e.can_change === true));
r = await list('jwt-mate', '', C2);
ok('a customer known only by a won deal opens too, with nothing logged and no report', r.status === 200 && r.body.data.total_minutes === 0 && r.body.data.has_report === false);

// ── who may not ──
r = await call('jwt-client', 'GET', `/sales/time?client_id=${C1}`, null, { id: WS1, client_id: C1 });
ok('a client can never read an entry, from their own site', r.status === 403 && !JSON.stringify(r.body).includes('Menu'));
r = await list('jwt-client');
ok('…nor by reaching the studio’s site', r.status === 403);
r = await call('jwt-rival', 'GET', `/sales/time?client_id=${C1}`, null, { id: OTHER, client_id: id(6) });
ok('another studio can’t open this customer', r.status === 404);
r = await call('jwt-rival', 'PATCH', `/sales/time/${E1}`, { minutes: 1 }, { id: OTHER, client_id: id(6) });
ok('…nor touch an entry by its id', r.status === 404 && T('presence_customer_time')[0].minutes === 90);
r = await call('jwt-mate', 'POST', '/sales/time', { client_id: C3, minutes: 5 });
ok('a customer that isn’t the studio’s takes no time', r.status === 404 && T('presence_customer_time').length === 3);

// review of this branch, 1: a Staff seat on this studio's own site, held by someone who isn't on its team but owns
// another studio (a bookkeeper): their seat opens the site, their own studio's team role must not open the time here
for (const [method, path, body] of [['GET', `/sales/time?client_id=${C1}`], ['POST', '/sales/time', { client_id: C1, minutes: 5 }], ['PATCH', `/sales/time/${E1}`, { minutes: 1 }], ['DELETE', `/sales/time/${E1}`], ['PUT', '/sales/time/report', { client_id: C1, show: true }]]) {
  r = await call('jwt-rival', method, path, body);
  ok(`someone on another studio's team, with a seat on this site, is refused: ${method}`, r.status === 403 && !JSON.stringify(r.body).includes('Menu') && T('presence_customer_time').length === 3 && T('presence_customer_time')[0].minutes === 90, JSON.stringify(r));
}
db.fail.add('presence_agency_members'); r = await list('jwt-mate'); db.fail.delete('presence_agency_members');
ok('a team that couldn’t be read says so, never that they aren’t on it', r.status === 502, JSON.stringify(r));

// ── changing and removing ──
r = await call('jwt-mate2', 'PATCH', `/sales/time/${E1}`, { minutes: 5 });
ok('someone else’s entry can’t be changed', r.status === 403 && T('presence_customer_time')[0].minutes === 90);
r = await call('jwt-mate2', 'DELETE', `/sales/time/${E1}`);
ok('…or removed', r.status === 403 && T('presence_customer_time').length === 3);
r = await call('jwt-mate', 'PATCH', `/sales/time/${E1}`, { minutes: 80, made_by: OWNER, site_id: OTHER });
ok('its maker changes it, and only its minutes, day and note', r.status === 200 && T('presence_customer_time')[0].minutes === 80 && T('presence_customer_time')[0].made_by === MATE && T('presence_customer_time')[0].site_id === STUDIO && T('presence_customer_time')[0].note === 'Menu photos');
r = await call('jwt-owner', 'DELETE', `/sales/time/${E1}`);
ok('the owner removes it', r.status === 200 && !T('presence_customer_time').some((x) => x.id === E1));

// ── a read that failed ──
for (const t of ['presence_customer_time', 'presence_service_links', 'presence_locations']) {
  db.reset(world([entry(E1)])); db.fail.add(t); r = await list('jwt-owner'); db.fail.delete(t);
  ok(`a failed read of ${t} says it couldn’t load, never that there is none`, r.status === 502 && /Couldn’t load/.test(r.body.message), JSON.stringify(r));
}

// ── the report ──
db.reset(world([entry(E1, { minutes: 200, note: 'Private: slow payer' }), entry(E2, { minutes: 5, customer_client_id: C2 })]));
ok('the tick is off until someone ticks it', M.normalizeReportSetting({}).show_time === false && (await list('jwt-owner')).body.data.show_in_report === false);
r = await call('jwt-owner', 'PUT', '/sales/time/report', { client_id: C1, show: true });
ok('ticking it keeps it on their report’s setting', r.status === 200 && (await M.readReportSetting(WS1)).show_time === true && (await list('jwt-owner')).body.data.show_in_report === true, JSON.stringify(r));
ok('…and does not switch their report on', (await M.readReportSetting(WS1)).enabled === false);
r = await call('jwt-owner', 'PUT', '/sales/time/report', { client_id: C2, show: true });
ok('a customer with no website has no report to show it in, and is told so', r.status === 409);
r = await call('jwt-client', 'PUT', '/sales/time/report', { client_id: C1, show: false });
ok('a client can’t change the tick', r.status === 403 && (await M.readReportSetting(WS1)).show_time === true);
const line = await L.timeLineForReport(STUDIO, C1, '2026-12');
ok('the line is the total alone: never a note', line === 'Time we spent for you this month: 3 hours 20 minutes.');
ok('a month with nothing logged sends no line', (await L.timeLineForReport(STUDIO, C1, '2026-10')) === '');
db.fail.add('presence_customer_time');
ok('a failed read says so in the report too', /couldn’t read/.test(await L.timeLineForReport(STUDIO, C1, '2026-12')));
db.fail.delete('presence_customer_time');

// the email itself: nothing until the tick, then the total and never the note
const mails = []; const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (new URL(String(url)).hostname === 'api.resend.com') { mails.push(JSON.parse(String(init.body || '{}'))); return new Response(JSON.stringify({ id: 'mail' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return inner(url, init);
};
const win = { month: '2026-12', startIso: '2026-12-01T08:00:00Z', endIso: '2027-01-01T08:00:00Z', label: 'December 2026' };
const send = async (show_time) => { mails.length = 0; await M.sendReport({ id: WS1, client_id: C1, edition: 'studio_os' }, win, M.normalizeReportSetting({ enabled: true, pdf: false, show_time }), 'rosa@oak.test', { preview: true }); return String(mails[0]?.html || ''); };
const offMail = await send(false), onMail = await send(true);
ok('the report goes without a word about time until it is ticked', offMail.length > 200 && !/Time we spent/.test(offMail), offMail.slice(0, 200));
ok('…and once ticked it gives the total, never the note', /Time we spent for you this month: 3 hours 20 minutes\./.test(onMail) && !/slow payer/.test(onMail), onMail.length + '');
// review of this branch, 10: the client's studio couldn't be found, so the ticked line can't be written: the preview says so
const sendAs = async (opts) => { mails.length = 0; await M.sendReport({ id: WS1, client_id: C1, edition: 'studio_os' }, win, M.normalizeReportSetting({ enabled: true, pdf: false, show_time: true }), 'rosa@oak.test', opts); return String(mails[0]?.html || ''); };
db.fail.add('presence_service_links'); db.fail.add('presence_agency_clients');
const lost = await sendAs({ preview: true }), lostCopy = await sendAs({ copy: true }), lostReal = await sendAs({});
db.fail.delete('presence_service_links'); db.fail.delete('presence_agency_clients');
ok('a studio that couldn’t be found: the preview and the studio’s copy say the time is left out', /The time you spent is left out/.test(lost) && /The time you spent is left out/.test(lostCopy), String(lost.length));
ok('…and the client’s own report says nothing of it', lostReal.length > 200 && !/time you spent|Time we spent/.test(lostReal));
globalThis.fetch = inner;

// ── Erase this person, Download what we keep ──
// a note goes on its own only when it is surely about them: they are the customer's one person, or it has their full
// name on that customer's time, or their email address. One that may be about them is offered to tick.
const E4 = id(34), E5 = id(35), E6 = id(36), E7 = id(37);
const offered = (p) => (p?.maybe?.time || []).map((x) => x.id).sort().join();
const person = (n, name, email, client) => ({ id: n, site_id: STUDIO, client_id: client, name, email, deleted_at: null, created_at: '2026-01-02T00:00:00Z' });
const note = (x) => T('presence_customer_time').find((r) => r.id === x)?.note;
db.reset(world([entry(E1, { note: 'Call about the menu' }), entry(E2, { customer_client_id: C2, note: 'Rosa Diaz mentioned here' }), entry(E3, { customer_client_id: C2, note: 'Menu photos' })]));
let p = await E.erasePlan(STUDIO, P1);
ok('Erase this person finds the notes on their business’s time', p && p.time_notes.join() === E1, JSON.stringify(p && p.time_notes));
ok('…and offers the one on another customer’s time that names them', offered(p) === E2 && p.maybe.time[0].note === 'Rosa Diaz mentioned here' && p.maybe.time[0].customer === 'Pine Cafe', JSON.stringify(p && p.maybe));
ok('…says so in the dialog', E.planWords(p).goes.some((x) => /1 note on time logged/.test(x)) && E.planWords(p).kept.some((x) => /1 note on time logged may be about them/.test(x)), JSON.stringify(E.planWords(p)));
ok('…and never says everything written about them goes', !/everything written about them/i.test(JSON.stringify(E.planWords(p))));
let done = await E.carryOut(STUDIO, P1, p);
ok('…clears the words and keeps the minutes; one left unticked stays', done.ok && done.counts.time_notes === 1 && note(E1) === '' && T('presence_customer_time').find((x) => x.id === E1).minutes === 60 && note(E2) === 'Rosa Diaz mentioned here', JSON.stringify(done));

// the reviewer's cases: letters inside another word, a surname alone, a two-letter first name
let w = world([entry(E1, { note: 'Dana asked for a new estimate' }), entry(E3, { note: 'Tim wants a new logo' }), entry(E4, { note: 'Tim Oak signed the estimate' })]);
w.presence_contacts.push(person(P2, 'Tim Oak', 'tim@oak.test', C1));
db.reset(w); p = await E.erasePlan(STUDIO, P2);
ok('“tim” is not found inside “estimate”: Dana’s note is neither taken nor offered', p && p.time_notes.join() === E4 && offered(p) === E3, JSON.stringify(p && [p.time_notes, p.maybe.time]));
w = world([entry(E1, { note: 'Call with Mrs. Diaz about her divorce' }), entry(E3, { note: 'Rosa’s new photos' }), entry(E4, { customer_client_id: C2, note: 'DIAZ sent them our way' }), entry(E5, { note: 'Ben wants a new logo' }), entry(E6, { customer_client_id: C2, note: 'Write to rosa@oak.test.' }), entry(E7, { note: 'Ask about prosaic wording' })]);
w.presence_contacts.push(person(P2, 'Ben Oak', 'ben@oak.test', C1));
db.reset(w); p = await E.erasePlan(STUDIO, P1);
ok('a surname alone is found, on any customer, and offered; an email address is sure', p && p.time_notes.join() === E6 && offered(p) === [E1, E3, E4].sort().join(), JSON.stringify(p && [p.time_notes, p.maybe.time]));
done = await E.carryOut(STUDIO, P1, p, false, { testimonials: [], google: [], time: [E1, E5] });
ok('…a ticked one goes, one that was never offered doesn’t', done.ok && done.counts.time_notes === 2 && note(E1) === '' && note(E6) === '' && note(E3) === 'Rosa’s new photos' && note(E5) === 'Ben wants a new logo', JSON.stringify(done));
w = world([entry(E1, { note: 'Jo to send the logo' }), entry(E3, { note: 'A job to finish' }), entry(E4, { note: 'José Álvarez, by phone' })]);
w.presence_contacts = [person(P1, 'Jo Alvarez', 'jo@oak.test', C1), person(P2, 'Ben Oak', 'ben@oak.test', C1)];
db.reset(w); p = await E.erasePlan(STUDIO, P1);
ok('a two-letter first name is searched, as a word; accents don’t hide a name', p && !p.time_notes.length && offered(p) === [E1, E4].join(), JSON.stringify(p && [p.time_notes, p.maybe.time]));
w = world([entry(E1, { note: 'Menu photos' })]);
w.presence_contacts = [person(P1, 'Rosa Diaz', 'rosa@oak.test', C1)];
w.presence_deals.push({ id: id(65), site_id: STUDIO, contact_id: P2, converted_client_id: C1, converted_site_id: null, deleted_at: null });
db.reset(w); p = await E.erasePlan(STUDIO, P1);
ok('a customer’s other person known only by their deal still counts as another person', p && !p.time_notes.length, JSON.stringify(p && p.time_notes));
ok('a name’s words: no titles, no “Jr.”, no “de la”', L.nameWords('Dr. María de la Cruz-Peña Jr.').join() === 'maria,cruz,pena' && L.nameWords('Bo').join() === 'bo' && L.nameWords('J. Smith').join() === 'smith', L.nameWords('Dr. María de la Cruz-Peña Jr.').join());
// Download what we keep: only the notes that are surely theirs, and how many were left out, for the page to say
w = world([entry(E1, { note: 'Dana asked for a new estimate' }), entry(E3, { note: 'Tim wants a new logo' }), entry(E4, { note: 'Tim Oak signed it' })]);
w.presence_contacts.push(person(P2, 'Tim Oak', 'tim@oak.test', C1));
db.reset(w);
const zipR = await E.handlePeopleCopy(new Request(`https://x.test/people/data?contact=${P2}`), 'GET', studioSite, { ...who('jwt-owner'), kind: 'staff' }, {});
const zipT = new TextDecoder().decode(await zipR.arrayBuffer());
ok('the download has the note that is theirs, not Dana’s, and says one was left out', zipR.status === 200 && zipT.includes('Tim Oak signed it') && !zipT.includes('Dana asked') && !zipT.includes('wants a new logo') && zipR.headers.get('X-DDS-Maybe-Notes') === '1' && /X-DDS-Maybe-Notes/.test(zipR.headers.get('Access-Control-Expose-Headers') || ''), `${zipR.status} ${zipR.headers.get('X-DDS-Maybe-Notes')}`);
// ═══ the second read of this branch (Dec 21) ═══
const ALL = ['presence_contacts', 'presence_deals', 'clients', 'presence_sites', 'presence_site_members', 'presence_service_links', 'presence_site_transfers'];
const asked = (body, principal, url = '/people/find') => E[url === '/people/data' ? 'handlePeopleCopy' : url === '/people/erase' ? 'handlePeopleErase' : 'handlePeopleFind'](...(url === '/people/find' ? [new Request('https://x.test' + url, { method: 'POST', body: JSON.stringify(body) })] : [new Request('https://x.test' + url, { method: 'POST', body: JSON.stringify(body) }), 'POST']), studioSite, principal, {});
const find = async (body, principal = who('jwt-owner')) => { A.forgetAgencyMembers(); const x = await asked(body, principal); return { status: x.status, ...(await x.json()).data }; };
const zipOf = async (body, principal) => { A.forgetAgencyMembers(); const x = await asked(body, principal, '/people/data'); return { status: x.status, text: new TextDecoder().decode(await x.arrayBuffer()), h: x.headers }; };
const LATE = 'Rosa is a late payer, do not extend credit';
// 2: whoever /sales/time refuses gets a count, never the words
const outside = { 'a bookkeeper with a Staff seat here': { ...who('jwt-rival'), member: { role: 'business_staff' } }, 'a co-owner who isn’t on the team': { ...who('jwt-rival'), member: { role: 'business_owner' } }, 'a bigger studio working inside this one': { ...who('jwt-rival'), scope: { site_id: STUDIO, name: 'Studio' } } };
for (const [name, principal] of Object.entries(outside)) {
  const w2 = world([entry(E1, { note: LATE }), entry(E2, { customer_client_id: C2, note: 'Rosa Diaz mentioned here' })]);
  db.reset(w2);
  A.forgetAgencyMembers();
  const refused = await R.handleCustomerTime(new Request(`https://x.test/sales/time?client_id=${C1}`), '/sales/time', studioSite, principal, {});
  const d = await find({ email: 'rosa@oak.test' }, principal), said = JSON.stringify(d);
  ok(`review 2, 2: ${name} is refused by /sales/time, and Erase’s look gives a count and none of the words`, refused.status === 403 && d.status === 200 && !/late payer|mentioned here/.test(said) && /1 note on time logged about them/.test(said) && /1 note on time logged may be about them/.test(said) && /studio’s team/.test(said), `${refused.status} ${said}`);
  if (principal.member?.role !== 'business_staff') {
    const z = await zipOf({ email: 'rosa@oak.test' }, principal);
    ok(`…nor does Download what we keep, and the file says how many were left out (${name})`, z.status === 200 && !/late payer|mentioned here/.test(z.text) && /2 notes on time logged are about them, or may be, and are left out/.test(z.text) && z.h.get('X-DDS-Left-Notes') === '2', `${z.status} ${z.h.get('X-DDS-Left-Notes')} ${z.text.match(/[^\r\n]*time logged[^\r\n]*/)?.[0]}`);
    A.forgetAgencyMembers();
    const e = await asked({ email: 'rosa@oak.test', confirm: 'rosa@oak.test', also: [`n:${E2}`] }, principal, '/people/erase');
    ok(`…their erase takes the sure one, never one they weren’t shown (${name})`, e.status === 200 && note(E1) === '' && note(E2) === 'Rosa Diaz mentioned here', `${e.status} ${note(E1)} ${note(E2)}`);
  }
}
db.reset(world([entry(E1, { note: LATE })]));
let d2 = await find({ email: 'rosa@oak.test' }, who('jwt-mate'));
ok('someone on the team reads the words of every note that goes, with its day and customer', JSON.stringify(d2.going_notes) === JSON.stringify([{ id: E1, day: '2026-12-02', customer: 'Oak Street Bakery', note: LATE }]), JSON.stringify(d2.going_notes));
db.fail.add('presence_agency_members'); d2 = await find({ email: 'rosa@oak.test' }, who('jwt-mate')); db.fail.delete('presence_agency_members');
ok('…a team that couldn’t be read shows the count alone', d2.status === 200 && !/late payer/.test(JSON.stringify(d2)), JSON.stringify(d2));
// 3: only what is surely theirs goes by itself
const plan2 = async (over, key = { contactId: P1 }) => { const x = world(over.time); Object.assign(x, over.rows || {}); db.reset(x); return await E.erasePlanFor(STUDIO, key); };
const two = (del1, del2) => [{ ...person(P1, 'Rosa Diaz', 'rosa@oak.test', C1), deleted_at: del1 }, { ...person(P2, 'Ben Oak', 'ben@oak.test', C1), deleted_at: del2 }];
const pair = [entry(E1, { note: 'Ben Oak is unhappy with Rosa' }), entry(E3, { note: 'Menu photos' })];
for (const [name, dels] of [['both deleted with their customer', ['2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z']], ['only the other one deleted', [null, '2026-12-10T00:00:00Z']]]) {
  p = await plan2({ time: pair, rows: { presence_contacts: two(...dels) } });
  ok(`review 2, 3: two people on a customer, ${name}: the note about the other is offered, not taken`, p && !p.time_notes.length && offered(p) === E1, JSON.stringify(p && [p.time_notes, p.maybe.time]));
}
p = await plan2({ time: pair, rows: { presence_contacts: [person(P1, 'Rosa Diaz', 'rosa@oak.test', C1)], presence_deals: [{ id: id(65), site_id: STUDIO, contact_id: P2, converted_client_id: C1, converted_site_id: null, deleted_at: '2026-12-10T00:00:00Z' }] } });
ok('…nor when the other is known only by a deleted deal', p && !p.time_notes.length && offered(p) === E1, JSON.stringify(p && p.time_notes));
const TOM = 'tom@oak.test', owes = [entry(E1, { note: 'Tom says Rosa left owing him money' }), entry(E3, { note: 'Menu photos' })];
const withTom = {
  'the customer’s sign-in is Tom': { clients: [{ id: C1, name: 'Oak Street Bakery', email: TOM, contact_id: id(71) }, { id: C2, name: 'Pine Cafe' }], contacts: [{ id: id(71), name: 'Tom Reed', email: TOM }] },
  'Tom has a seat on their site': { presence_site_members: [{ id: id(72), site_id: WS1, email: 'Tom@Oak.test', role: 'business_staff', status: 'active' }] },
};
for (const [name, rowsOver] of Object.entries(withTom)) {
  p = await plan2({ time: owes, rows: rowsOver });
  ok(`review 2, 3: ${name}: Rosa isn’t the only one there, so the note is offered, not taken`, p && !p.time_notes.length && offered(p) === E1, JSON.stringify(p && p.time_notes));
  db.reset({ ...world(owes), ...rowsOver });
  const t = await find({ email: TOM });
  ok(`…and Tom, looked up by his own address, is shown what may be about him, never "nothing is kept" (${name})`, t.status === 200 && t.nothing === false && t.maybe.time.some((x) => x.id === E1) && !t.goes.length, JSON.stringify(t));
  A.forgetAgencyMembers();
  const none = await asked({ email: TOM, confirm: TOM }, who('jwt-owner'), '/people/erase');
  ok('…nothing ticked, nothing erased, and it says so', none.status === 400 && /Tick/.test((await none.json()).message) && note(E1) !== '', String(none.status));
  A.forgetAgencyMembers();
  const got = await asked({ email: TOM, confirm: TOM, also: [`n:${E1}`] }, who('jwt-owner'), '/people/erase');
  ok('…ticked, that one goes', got.status === 200 && note(E1) === '' && note(E3) === 'Menu photos', String(got.status));
}
p = await plan2({ time: owes, rows: { presence_site_transfers: [{ id: id(73), site_id: WS1, client_id: C1, from_email: 'rosa@oak.test', to_email: TOM, status: 'done', created_at: '2026-06-01T00:00:00Z' }] } });
ok('…a hand-over on record is a second person too', p && !p.time_notes.length, JSON.stringify(p && p.time_notes));
for (const [name, other] of [['a father and a son', 'Tim Oak Jr.'], ['two people with one name', 'Tim Oak']]) {
  p = await plan2({ time: [entry(E1, { note: 'Tim Oak Jr. is fighting his father over the shop' }), entry(E3, { note: 'Tim Oak signed it' }), entry(E4, { note: 'Write to tim@oak.test' })], rows: { presence_contacts: [person(P1, 'Tim Oak', 'tim@oak.test', C1), person(P2, other, 'junior@oak.test', C1)] } });
  ok(`review 2, 3: ${name} on one customer: a note with the name is offered, never taken; their own address is sure`, p && p.time_notes.join() === E4 && offered(p) === [E1, E3].join(), JSON.stringify(p && [p.time_notes, p.maybe.time]));
}
p = await plan2({ time: [entry(E1, { note: 'Rosa Diaz Sr. called' })] });
ok('…a note on the “Sr.” of somebody we only know without one is offered, even on their own customer', p && !p.time_notes.length && offered(p) === E1, JSON.stringify(p && p.time_notes));
// ═══ the third read (Dec 22) ═══
// 1: a name inside a longer one is somebody else's
{
  const SI = id(76), signIn = (name, email, client = 'Oak Street Bakery') => ({ clients: [{ id: C1, name: client, email, contact_id: name ? SI : null }, { id: C2, name: 'Pine Cafe' }], contacts: name ? [{ id: SI, name, email }] : [] });
  const table = [
    ['Rosa Diaz', 'Ana Rosa Diaz', 'Ana Rosa Diaz is ill'], ['Maria Smith', 'Maria Smith-Jones', 'Maria Smith-Jones owes two months'],
    ['Juan Garcia', 'Juan Garcia Moreno', 'Juan Garcia Moreno was let go'], ['Ann Lee', 'Mary-Ann Lee', 'Mary-Ann Lee is pregnant'],
    ['Ann Lee', null, 'Mary-Ann Lee is pregnant'], ['Maria Lopez', 'Juan Lopez', 'Juan Lopez, Maria Cruz are both behind on rent'],
    ['Rosa Diaz', 'Ana Moreno', 'Ana Rosa Diaz is ill'], ['Rosa Diaz', 'Ben Moreno', 'Rosa Diaz Moreno’s card failed'],
  ];
  for (const [mine, other, words] of table) {
    p = await plan2({ time: [entry(E1, { note: words })], rows: { presence_contacts: [person(P1, mine, 'mine@oak.test', C1), ...(other ? [person(P2, other, 'other@oak.test', C1)] : [])] } });
    ok(`third read, 1: ${mine} doesn’t take “${words}” (${other || 'nobody else on record'})`, p && !p.time_notes.length && offered(p) === E1, JSON.stringify(p && [p.time_notes, p.maybe.time]));
  }
  for (const [what, rowsOver, mine, words] of [['known only by a sign-in', signIn('Maria Lopez', 'ml@else.test'), 'Maria Lopez', 'Maria Lopez says the owner is hiding money'], ['the customer itself, signing in elsewhere', signIn('', 'tim@else.test', 'Tim Oak'), 'Tim Oak', 'Tim Oak is behind on his taxes']]) {
    p = await plan2({ time: [entry(E1, { note: words })], rows: { ...rowsOver, presence_contacts: [person(P1, mine, 'mine@oak.test', C1)] } });
    ok(`…nor one that may be about somebody of the same name, ${what}`, p && !p.time_notes.length && offered(p) === E1, JSON.stringify(p && p.time_notes));
  }
  for (const words of ['Rosa Diaz is ill', '-Rosa Diaz: call back', 'Called Rosa Diaz’s cell', 'Diaz, Rosa called', 'Ben Oak met Rosa Diaz, Ben Oak paid', 'Rosa Diaz - late again', 'Ana Rosa Diaz is ill. Rosa Diaz signed for her']) {
    p = await plan2({ time: [entry(E1, { note: words })], rows: { presence_contacts: [person(P1, 'Rosa Diaz', 'mine@oak.test', C1), person(P2, 'Ben Oak', 'ben@oak.test', C1)] } });
    ok(`…a name that stands alone still goes by itself: “${words}”`, p && p.time_notes.join() === E1, JSON.stringify(p && p.maybe.time));
  }
}
// 3: a shared office address is only one of their other addresses: it leads to nobody else's notes
{
  const office = (over = {}) => ({ time: [entry(E1, { note: 'Menu photos for Rosa' }), entry(E2, { customer_client_id: C2, note: 'The owner is late again' }), entry(E3, { customer_client_id: C2, note: 'Rosa Diaz dropped off keys' })],
    rows: { clients: [{ id: C1, name: 'Oak Street Bakery' }, { id: C2, name: 'Elm Dental', email: 'office@elm.test' }], presence_person_emails: [{ id: id(77), site_id: STUDIO, contact_id: P1, email: 'office@elm.test', created_at: '2026-01-02T00:00:00Z' }], ...over } });
  p = await plan2(office());
  ok('third read, 3: a customer who signs in with one of her other addresses isn’t hers: its notes stay, one with her full name is offered', p && p.time_notes.join() === E1 && offered(p) === E3, JSON.stringify(p && [p.time_notes, p.maybe.time]));
}
// 5: somebody who left the customer, still in the studio's people
p = await plan2({ time: [entry(E1, { note: 'Ben Oak is unhappy with the menu' }), entry(E3, { note: 'Menu photos' })], rows: { presence_contacts: [person(P1, 'Rosa Diaz', 'rosa@oak.test', C1), person(P2, 'Ben Oak', 'ben@oak.test', null)] } });
ok('third read, 5: a note with the full name of somebody who left the customer is offered, not taken; the rest go', p && p.time_notes.join() === E3 && offered(p) === E1, JSON.stringify(p && [p.time_notes, p.maybe.time]));
for (const t of ALL) {
  db.reset(world([entry(E1, { note: LATE })])); db.fail.add(t);
  ok(`a failed read of ${t} guesses nothing`, (await E.erasePlan(STUDIO, P1)) === null);
}
db.fail.clear();
// the smaller ones
p = await plan2({ time: [entry(E1, { note: 'Van wants the gallery first' }), entry(E3, { note: 'Di called' })], rows: { presence_contacts: [person(P1, 'Van Nguyen', 'van@oak.test', C1), person(P2, 'Ben Oak', 'ben@oak.test', C1)] } });
ok('a first name that is also a joining word is found: Van', offered(p) === E1 && L.nameWords('Van Nguyen').join() === 'van,nguyen' && L.nameWords('Del Shannon').join() === 'del,shannon' && L.nameWords('Ludwig van Beethoven').join() === 'ludwig,beethoven', JSON.stringify(p && p.maybe.time));
p = await plan2({ time: [entry(E1, { customer_client_id: C2, note: 'Call (818) 555-0142 after 5' }), entry(E3, { customer_client_id: C2, note: 'Order 8185550142999' }), entry(E4, { customer_client_id: C2, note: '+1 818.555.0142' })], rows: { presence_contacts: [{ ...person(P1, 'Rosa Diaz', 'rosa@oak.test', C1), phone: '818-555-0142' }] } });
ok('a note with only their phone number is offered', offered(p) === [E1, E4].join(), JSON.stringify(p && p.maybe.time));
db.reset(world([entry(E1, { note: LATE }), entry(E2, { customer_client_id: C2, note: 'Rosa Diaz mentioned here' })]));
let zz = await zipOf({ email: 'rosa@oak.test' }, who('jwt-owner'));
ok('the person’s own zip says that a note which may be about them was left out', /1 note on time logged may be about them and is left out/.test(zz.text) && !/mentioned here/.test(zz.text) && /late payer/.test(zz.text), zz.text.match(/[^\r\n]*may be about them[^\r\n]*/)?.[0]);
{
  Deno.env.set('LINK_SECRET', 'b'.repeat(64));
  const PC = await import('../../supabase/functions/presence/lib/person_copy.ts');
  db.reset({ ...world([entry(E1, { note: LATE }), entry(E2, { customer_client_id: C2, note: 'Rosa Diaz mentioned here' })]), presence_erasures: [{ id: id(74), site_id: STUDIO, erased_at: '2026-12-20T00:00:00Z', erased_by: 'x', counts: {}, marks: PC.eraseMarks(STUDIO, ['rosa@oak.test'], '') }] });
  const again = await (await E.handleEraseAgain(new Request('https://x.test/x'), 'GET', studioSite, { ...who('jwt-owner'), kind: 'staff' }, id(74), {})).json();
  const what = again.data?.people?.[0]?.what || '';
  ok('Erase again counts the note it clears, and says one that was ticked by hand is waiting in Erase this person', /note on time logged/.test(what) && /may be about them/.test(what) && /Erase this person/.test(what), JSON.stringify(again));
}
// a deleted customer let go for good: its time goes with it, its record gone or not
{
  const { runCustomerTrashSweep } = await import('../../supabase/functions/presence/ops/customer_trash.ts');
  const gone = (over = {}) => ({ ...world([entry(E1, { note: LATE }), entry(E2, { customer_client_id: C2 }), entry(E3, { site_id: OTHER })]), presence_deleted_customers: [{ id: id(75), studio_site_id: STUDIO, client_id: C1, deleted_at: '2026-10-01T00:00:00Z', restored_at: null, closed_at: null }], presence_invoices: [], ...over });
  const links = [{ id: id(61), agency_site_id: STUDIO, customer_client_id: C1, customer_site_id: WS1, status: 'ended', created_at: '2026-01-01T00:00:00Z' }];
  db.reset(gone({ presence_service_links: links }));
  let sw = await runCustomerTrashSweep();
  const left = () => T('presence_customer_time').map((x) => x.id).join();
  ok('a deleted customer let go for good: the time this studio logged on it goes, whether or not its record does; nothing else', sw.closed === 1 && left() === [E2, E3].join() && T('clients').some((c) => c.id === C1), JSON.stringify([sw, left()]));
  db.reset(gone());   // a customer of theirs again: an active link
  sw = await runCustomerTrashSweep();
  ok('…one that is a customer of theirs again keeps it', left() === [E1, E2, E3].join(), left());
  db.reset(gone({ presence_service_links: links })); db.failMethod.set('presence_customer_time', 'DELETE');
  sw = await runCustomerTrashSweep(); db.failMethod.delete('presence_customer_time');
  ok('…one that didn’t save is tried again next run', sw.failed === 1 && T('presence_deleted_customers')[0].closed_at === null, JSON.stringify(sw));
}
db.reset(world([entry(E1, { note: LATE })]));
db.fail.add('presence_customer_time');
ok('a failed read stops the erase plan: nothing is guessed', (await E.erasePlan(STUDIO, P1)) === null);
db.fail.delete('presence_customer_time');

const bad = results.filter((x) => !x.p).length;
console.log(`\n════ LOG TIME (sales item 199): ${results.length - bad}/${results.length} ${bad ? 'FAILED' : 'PASSED'} ════`);
if (bad) Deno.exit(1);
