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
globalThis.fetch = inner;

// ── Erase this person, Download what we keep ──
db.reset(world([entry(E1, { note: 'Call about the menu' }), entry(E2, { customer_client_id: C2, note: 'Rosa mentioned here' })]));
let p = await E.erasePlan(STUDIO, P1);
ok('Erase this person finds the notes on their business’s time', p && p.time_notes.join() === E1, JSON.stringify(p && p.time_notes));
ok('…says so in the dialog', E.planWords(p).goes.some((x) => /1 note on time logged/.test(x)));
let done = await E.carryOut(STUDIO, P1, p);
ok('…clears the words and keeps the minutes', done.ok && done.counts.time_notes === 1 && T('presence_customer_time').find((x) => x.id === E1).note === '' && T('presence_customer_time').find((x) => x.id === E1).minutes === 60 && T('presence_customer_time').find((x) => x.id === E2).note !== '');
const w = world([entry(E1, { note: 'Rosa asked for new photos' }), entry(E3, { note: 'Ben wants a new logo' })]);
w.presence_contacts.push({ id: P2, site_id: STUDIO, client_id: C1, name: 'Ben Oak', email: 'ben@oak.test', deleted_at: null, created_at: '2026-01-02T00:00:00Z' });
db.reset(w);
p = await E.erasePlan(STUDIO, P1);
ok('where the business has other people, only the notes that name this one go', p && p.time_notes.join() === E1, JSON.stringify(p && p.time_notes));
db.fail.add('presence_customer_time');
ok('a failed read stops the erase plan: nothing is guessed', (await E.erasePlan(STUDIO, P1)) === null);
db.fail.delete('presence_customer_time');

const bad = results.filter((x) => !x.p).length;
console.log(`\n════ LOG TIME (sales item 199): ${results.length - bad}/${results.length} ${bad ? 'FAILED' : 'PASSED'} ════`);
if (bad) Deno.exit(1);
