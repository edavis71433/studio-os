// ── Several things put to a client in a row are one email, and all of them are told (builder item 678, F247) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/client_ask_turn_678_test.mjs
//
// A to-do or a questionnaire put to a client is emailed to them, once per project every ten minutes. That
// limit was remembered inside one copy of the server, and only after the email had gone, so five to-dos in a
// row could send five emails; and the ones it did hold back were in no email until the 3-day reminder. Here
// the real routes and the real hourly run stand on the stand-in database, whose counter counts as the live one does:
//   A  five at the same moment: one email, and the rest together in one more within the hour
//   B  five in a row, each on another copy of the server: the same
//   C  a burst that runs across the limiter's ten-minute mark is still one burst
//   D  the next thing put to them after ten minutes takes along what was waiting
//   E  "an email went to them" is said only of something an email told them about
//   F  done, taken back or answered in the meantime: not in the email
//   G  reminders off for this client: nothing now, and nothing later when they are switched on again
//   H  the limiter, or that switch, can't be asked: nothing goes now, and it goes within the hour
//   I  the email service refuses for now, or doesn't answer: tried again, never two emails
//   J  nothing here is a reminder: no "Reminder sent", and the 3-day one still goes, in one email
//   K  the project was put on hold or hidden since; a client with no address: nothing, and no alarm
//   L  put to them again later is a new ask; another project has its own ten minutes
//   M  a client in the Trash (item 750): nothing goes while they're there, and it goes once they're restored
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const id = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, c)}`;
const STUDIO = id('a'), STUDIO_CLIENT = id('b'), PROJ = id('c'), PROJ2 = id('c', 2), CUST = id('d'), CSITE = id('e'), USER = id('7');
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');
const db = installFakePostgrest({ users: { 'jwt-a': { id: USER, email: 'hello@marlow.example' } }, ownSite: { 'jwt-a': STUDIO }, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const DAY = 86_400_000, MIN = 60_000;

// ── the network: the sending service (a repeat of a key gets the first answer and sends nothing more), the database's
//    counter (0008), and its stamp for when something is put to a client (0305's two triggers) ──
const mail = { next: [], sent: [], keys: new Map() };
let limiterDown = false;
const asks = new Map();
const OPEN = ['todo', 'in_progress', 'blocked'];
const putToThem = (table, r) => !r.deleted_at && r.client_visible === true && (table === 'presence_tasks' ? r.client_action_required === true && OPEN.includes(r.status) : r.status === 'active');
function stampAsks() {
  for (const table of ['presence_tasks', 'presence_surveys']) for (const r of db.tables[table] || []) {
    const now = putToThem(table, r);
    if (now && !asks.get(r.id)) r.asked_at = new Date().toISOString();
    asks.set(r.id, now);
  }
}
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'resend.test') {
    const how = mail.next.shift() || 'take', key = new Headers(init.headers).get('Idempotency-Key'), body = String(init.body), m = JSON.parse(body);
    if (how === 'busy') return reply(429, { name: 'rate_limit_exceeded', message: 'Too many requests' });
    const before = key ? mail.keys.get(key) : null;
    if (before) return before.body === body ? reply(200, { id: before.id }) : reply(409, { name: 'invalid_idempotent_request', message: 'x' });
    const sent = { id: `em_${mail.sent.length + 1}`, body };
    mail.sent.push({ to: String(m.to), subject: m.subject, html: m.html });
    if (key) mail.keys.set(key, sent);
    if (how === 'answer lost') { const e = new Error('Signal timed out.'); e.name = 'TimeoutError'; throw e; }
    return reply(200, { id: sent.id });
  }
  if (u.pathname === '/rest/v1/rpc/rate_hit') {
    if (limiterDown) return reply(503, { message: 'boom' });
    const b = JSON.parse(String(init.body)), kept = db.tables.rate_limit_state;
    let r = kept.find((x) => x.bucket_key === b.p_bucket && x.window_start === b.p_window);
    if (!r) kept.push(r = { bucket_key: b.p_bucket, window_start: b.p_window, count: 0 });
    r.count++;
    return reply(200, r.count <= b.p_max);
  }
  const out = await pg(url, init);
  if (['POST', 'PATCH'].includes(String(init.method || '').toUpperCase())) stampAsks();
  return out;
};

const P = '../../supabase/functions/presence';
const ROUTES = await import(`${P}/routes/projects.ts`);
const DOOR = await import(`${P}/routes/project_asks.ts`);
const REM = await import(`${P}/lib/client_reminders.ts`);
const { runApprovalReminders } = await import(`${P}/commerce/lifecycle.ts`);
const { remindedSince } = await import(`${P}/lib/project_steps.ts`);
const { sweepIssues } = await import(`${P}/routes/system.ts`);
(await import(`${P}/lib/service_bridge.ts`)).portalTaps.send = async () => {};

// 9:02 in the morning in Burbank on Tuesday, December 22
const T0 = Date.parse('2026-12-22T17:02:00.000Z');
let restore = () => {};
const moveTo = (ms) => { restore(); restore = pinClock(new Date(ms).toISOString()); };
const later = (min) => moveTo(Date.now() + min * MIN);
function world(o = {}) {
  moveTo(o.at || T0);
  asks.clear();
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, { id: CSITE, client_id: CUST, status: 'live', edition: 'presence' }],
    clients: [{ id: STUDIO_CLIENT, name: 'Marlow & Co', email: 'hello@marlow.example' }, { id: CUST, name: 'Harbor Yoga', email: 'owner@harbor.example', ...(o.client || {}) }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Marlow & Co', email: 'hello@marlow.example' }], presence_locations: [{ id: id('9'), site_id: STUDIO, timezone: 'America/Los_Angeles' }],
    presence_projects: [PROJ, PROJ2].map((p) => ({ id: p, site_id: STUDIO, name: 'New website', status: 'active', client_visible: true, deleted_at: null })),
    presence_service_links: [PROJ, PROJ2].map((p, i) => ({ id: id('f', i), project_id: p, agency_site_id: STUDIO, customer_client_id: CUST, customer_site_id: CSITE, status: 'active' })),
    presence_tasks: [], presence_milestones: [], presence_surveys: [], presence_survey_responses: [], presence_approvals: [], presence_project_events: [], presence_plan_notices: [],
    presence_site_members: [], suppressed_emails: [], presence_settings: [], presence_drafts: [], presence_sales_templates: [], memberships: [], contacts: [], presence_customer_agency: [], rate_limit_state: [],
  });
  Object.assign(mail, { next: [], sent: [], keys: new Map() });
  limiterDown = false;
}
const me = { kind: 'client', userId: USER, email: 'hello@marlow.example', jwt: 'jwt-a', role: 'client', tenantId: 't-1', requestId: 't' };
const site = () => ({ ...db.tables.presence_sites[0] });
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer x' }, body: JSON.stringify(b) });
const body = async (r) => { const j = await r.json().catch(() => ({})); return { status: r.status, ...j }; };
/** The studio puts a to-do to its client, as the project's page does. */
const todo = (title, project = PROJ) => quiet(async () => body(await ROUTES.handleTasksCreate(req('POST', `/projects/${project}/tasks`, { title, client_action_required: true }), 'jwt-a', site(), me, project, {})));
const change = (taskId, b) => quiet(async () => body(await ROUTES.handleTask(req('PATCH', `/projects/${PROJ}/tasks/${taskId}`, b), 'jwt-a', site(), me, PROJ, taskId, {})));
const question = (q) => quiet(async () => body(await DOOR.handleProjectAsks(req('POST', `/projects/${PROJ}/asks`, { kind: 'question', question: q }), 'jwt-a', site(), me, PROJ, {})));
/** The 15-minute job's hourly step, an hour on. */
const hourOn = async (min = 60) => { later(min); return await quiet(() => runApprovalReminders(50)); };
const fails = (out) => sweepIssues({ approval_reminders: out }).length > 0;
const count = (title) => mail.sent.filter((m) => m.html.includes(title)).length;
const subjects = () => mail.sent.map((m) => m.subject).join(' | ');
const row = (title) => db.tables.presence_tasks.find((t) => t.title === title);
const FIVE = ['Send your logo', 'Pick a color', 'Write your story', 'Share your photos', 'Choose a font'];

// ═══ A. five at the same moment ═══
{
  world();
  await Promise.all(FIVE.map((t) => todo(t)));
  ok('A: five to-dos put to a client at the same moment: one email', mail.sent.length === 1, `${mail.sent.length} went`);
  await hourOn();
  ok('A: …and within the hour one more with the rest, so each of the five is in an email, once', mail.sent.length <= 2 && FIVE.every((t) => count(t) === 1), `${FIVE.map((t) => `${t}: ${count(t)}`).join(', ')}`);
  await hourOn(); await hourOn();
  ok('A: …and nothing after that', mail.sent.length <= 2);
}
// ═══ B. five in a row, each on another copy of the server ═══
{
  world();
  for (const [i, title] of FIVE.entries()) {
    const copy = await import(`${P}/lib/client_reminders.ts?copy=${i}`);
    const r = { id: id('1', i + 1), site_id: STUDIO, project_id: PROJ, title, status: 'todo', client_visible: true, client_action_required: true, deleted_at: null, created_at: new Date().toISOString(), last_reminded_at: null };
    db.tables.presence_tasks.push(r); stampAsks();
    await quiet(() => copy.emailClientAsk(STUDIO, PROJ, 'todo', r.id));
    moveTo(Date.now() + 20_000);
  }
  ok('B: five to-dos in a row, each answered by another copy of the server: one email', mail.sent.length === 1, `${mail.sent.length} went`);
  await hourOn();
  ok('B: …then the four that waited, in one', mail.sent.length === 2 && mail.sent[1].subject === 'Marlow & Co needs 4 things from you' && FIVE.every((t) => count(t) === 1), subjects());
}
// ═══ C. across the ten-minute mark ═══
{
  world({ at: Date.parse('2026-12-22T17:09:50Z') });
  await todo('Send your logo');
  moveTo(Date.parse('2026-12-22T17:10:10Z'));
  await todo('Pick a color');
  ok('C: twenty seconds apart, with ten past the hour between them: one email', mail.sent.length === 1, subjects());
  moveTo(Date.parse('2026-12-22T17:12:10Z'));
  await todo('Write your story');
  await hourOn();
  ok('C: …the two that waited go together within the hour', mail.sent.length === 2 && count('Pick a color') === 1 && count('Write your story') === 1, subjects());
}
// ═══ D. the next ask takes along what waited ═══
{
  world();
  await todo('Send your logo');
  later(2); await todo('Pick a color');
  later(19); await todo('Write your story');
  ok('D: a to-do 19 minutes later goes with the one that waited, in one email', mail.sent.length === 2 && mail.sent[1].subject === 'Marlow & Co needs 2 things from you' && /Pick a color/.test(mail.sent[1].html) && /Write your story/.test(mail.sent[1].html), subjects());
  await hourOn();
  ok('D: …so the hourly run has nothing left to send', mail.sent.length === 2);
  ok('D: …one thing alone reads as it always did', mail.sent[0].subject === 'Marlow & Co needs something from you: Send your logo');
}
// ═══ E. what the page is told ═══
{
  world();
  const first = await question('What do you want people to do first?');
  later(1);
  const second = await question('Who are your three best customers?');
  ok('E: a question that was emailed says so; one that waits doesn’t', first.emailed === true && second.status === 201 && second.emailed === false && mail.sent.length === 1, JSON.stringify([first.emailed, second.emailed]));
  await hourOn();
  ok('E: …and it goes within the hour', mail.sent.length === 2 && count('three best customers') === 1, subjects());
}
// ═══ F. done, taken back, answered ═══
{
  world();
  await todo('Send your logo');
  later(1);
  await todo('Pick a color'); await todo('Write your story'); await todo('Share your photos'); await question('Which day are you closed?');
  await change(row('Pick a color').id, { status: 'done' });
  await change(row('Share your photos').id, { client_visible: false, client_action_required: false });
  db.tables.presence_survey_responses.push({ id: id('2'), survey_id: db.tables.presence_surveys[0].id, site_id: STUDIO, project_id: PROJ, status: 'submitted', deleted_at: null, answers: {}, submitted_at: new Date().toISOString() });
  await hourOn();
  ok('F: one done, one taken back and a question answered before it went: only what still waits is in it', mail.sent.length === 2 && count('Write your story') === 1 && !['Pick a color', 'Share your photos', 'Which day'].some(count), subjects());
}
// ═══ G. reminders off for them ═══
const switchOff = { id: id('6'), site_id: STUDIO, kind: 'proposal', name: '__portal_settings__', body: JSON.stringify({ reminders_off: [CSITE] }), deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' };
{
  world(); db.tables.presence_sales_templates.push({ ...switchOff });
  await todo('Send your logo');
  await hourOn();
  ok('G: this client’s emails are off: none', mail.sent.length === 0);
  db.tables.presence_sales_templates.length = 0;
  const out = await hourOn();
  ok('G: …and none about it later, when they are on again', mail.sent.length === 0 && !fails(out), subjects());
}
// ═══ H. it can't be asked ═══
{
  world(); limiterDown = true;
  const q = await question('What do you want people to do first?');
  ok('H: the limiter can’t be asked: nothing goes, and nothing is said to have gone', mail.sent.length === 0 && q.status === 201 && q.emailed === false, JSON.stringify(q));
  limiterDown = false;
  await hourOn();
  ok('H: …it goes within the hour', mail.sent.length === 1);
  world(); db.tables.presence_sales_templates.push({ ...switchOff }); db.fail.add('presence_sales_templates');
  await todo('Send your logo');
  ok('H: the switch can’t be read: nothing goes to a client whose emails may be off', mail.sent.length === 0);
  db.fail.delete('presence_sales_templates');
  await hourOn();
  ok('H: …and nothing once it is read as off', mail.sent.length === 0);
}
// ═══ I. the email service ═══
{
  world(); mail.next = ['busy'];
  await todo('Send your logo');
  ok('I: refused for now: not sent', mail.sent.length === 0);
  await hourOn();
  ok('I: …tried again within the hour, once', mail.sent.length === 1 && count('Send your logo') === 1);
  world(); mail.next = ['answer lost'];
  await todo('Send your logo');
  await hourOn(); await hourOn();
  ok('I: it went and the answer was lost: tried again, and the client still has one email', mail.sent.length === 1, `${mail.sent.length} went`);
  world(); await todo('Send your logo'); later(1); await todo('Pick a color'); mail.next = ['busy'];
  const out = await hourOn();
  ok('I: the hourly run’s own try refused: said to the 15-minute job, which tries again', mail.sent.length === 1 && fails(out), JSON.stringify(out));
  await hourOn(15);
  ok('I: …and then it goes', mail.sent.length === 2 && count('Pick a color') === 1);
}
// ═══ J. not a reminder ═══
{
  world();
  await todo('Send your logo'); later(1); await todo('Pick a color');
  const waiting = () => ['Send your logo', 'Pick a color'].some((t) => remindedSince(row(t).last_reminded_at, row(t).asked_at));
  ok('J: while one waits, and after both were told, neither says "Reminder sent"', !waiting() && (await hourOn(), !waiting()) && mail.sent.length === 2);
  moveTo(T0 + 3 * DAY + 60 * MIN);
  const out = await quiet(() => REM.runClientReminders(50, new Date().toISOString()));
  ok('J: three days on, both are in one reminder', out.reminded === 2 && mail.sent.length === 3 && mail.sent[2].subject === 'A reminder: 2 things are waiting for you', subjects());
  // one that never got its email (the job stopped for days) is simply in that reminder
  world(); await todo('Send your logo'); later(1); await todo('Pick a color');
  moveTo(T0 + 3 * DAY + 60 * MIN);
  await quiet(() => runApprovalReminders(50));
  ok('J: past three days the reminder tells them instead', mail.sent.length === 1, subjects());
  await quiet(() => REM.runClientReminders(50, new Date().toISOString()));
  ok('J: …both in it, marked as reminded', mail.sent.length === 2 && count('Pick a color') === 1 && waiting(), subjects());
}
// ═══ K. nobody to tell any more ═══
{
  for (const [what, set] of [['put on hold', { status: 'on_hold' }], ['hidden from them', { client_visible: false }], ['deleted', { deleted_at: '2026-12-22T17:10:00Z' }]]) {
    world(); await todo('Send your logo'); later(1); await todo('Pick a color');
    Object.assign(db.tables.presence_projects[0], set);
    const out = await hourOn();
    ok(`K: the project was ${what} since: nothing goes about it`, mail.sent.length === 1 && !fails(out), subjects());
  }
  world({ client: { email: null } });
  await todo('Send your logo');
  const out = await hourOn();
  ok('K: a client with no address: nothing, and no alarm every hour', mail.sent.length === 0 && !fails(out) && !fails(await hourOn()), JSON.stringify(out));
}
// ═══ L. a new ask, and another project ═══
{
  world();
  await todo('Send your logo');
  later(30); await change(row('Send your logo').id, { client_action_required: false });
  later(1); await change(row('Send your logo').id, { client_action_required: true });
  ok('L: taken back and put to them again half an hour later: told again', mail.sent.length === 2, `${mail.sent.length} went`);
  world();
  await todo('Send your logo'); await todo('Pick a color', PROJ2);
  ok('L: two projects each have their own ten minutes', mail.sent.length === 2, `${mail.sent.length} went`);
}
// ═══ M. a client in the Trash (builder item 750) ═══
{
  const inTrash = { site_id: CSITE, agency_id: id('4'), status: 'trashed' };
  world(); await todo('Send your logo'); later(1); await todo('Pick a color');
  db.tables.presence_agency_clients = [inTrash];
  const out = await hourOn();
  ok('M: moved to the Trash since: nothing goes, and no alarm', mail.sent.length === 1 && !fails(out), subjects());
  inTrash.status = 'active';
  await hourOn();
  ok('M: …restored within three days: it goes within the hour, once', mail.sent.length === 2 && count('Pick a color') === 1, subjects());
  // a hundred of theirs never hold the places of the clients still there
  world(); db.tables.presence_agency_clients = [{ ...inTrash, status: 'trashed' }];
  const other = { client: id('5'), site: id('5', 1) }, many = Array.from({ length: 100 }, (_, i) => id('6', 1000 + i));
  db.tables.presence_projects.push(...many.map((p) => ({ id: p, site_id: STUDIO, name: 'x', status: 'active', client_visible: true, deleted_at: null })));
  db.tables.presence_service_links[1].customer_client_id = other.client; db.tables.presence_service_links[1].customer_site_id = other.site;
  db.tables.presence_service_links.push(...many.map((p, i) => ({ id: id('8', 1000 + i), project_id: p, agency_site_id: STUDIO, customer_client_id: CUST, customer_site_id: CSITE, status: 'active' })));
  db.tables.presence_sites.push({ id: other.site, client_id: other.client, status: 'live', edition: 'presence' }); db.tables.clients.push({ id: other.client, name: 'Fern & Oak', email: 'hello@fern.example' });
  const owed = (p, title, n) => ({ id: id('3', n), site_id: STUDIO, project_id: p, title, status: 'todo', client_visible: true, client_action_required: true, deleted_at: null, asked_at: new Date(Date.now() - (n < 2000 ? 40 : 20) * MIN).toISOString(), last_reminded_at: '1970-01-01T00:00:00+00:00' });
  db.tables.presence_tasks.push(...many.map((p, i) => owed(p, 'Not now', 1000 + i)), owed(PROJ2, 'Share your photos', 3000));
  const still = await hourOn(1);
  ok('M: a hundred that wait on clients in the Trash don’t hold back the one still there', mail.sent.length === 1 && mail.sent[0].to.includes('hello@fern.example') && !fails(still), `${mail.sent.map((m) => m.to).join(', ')}`);
}

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ PUT TO A CLIENT IN A ROW, ONE EMAIL (678, F247): ${results.length - failed}/${results.length} PASSED${failed ? `, ${failed} FAILED` : ''} ════`);
Deno.exit(failed ? 1 : 0);
