// ── A client's reminder is marked only once it went (builder item 697, finding F261) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/reminder_mark_697_test.mjs
//
// The daily client reminders wrote "reminded" on the to-do before the email, and never took it off:
// a send the email service refused was counted as sent, the project's page said "Reminder sent", and
// the 3-day reminder was lost. Here the real sweep runs against the stand-in database and a stand-in
// for the sending service, which remembers a key for 24 hours as the real one does:
//   1  refused for now: no mark, said to the 15-minute job, and the next round sends it, once
//   2  no answer, though the email had gone: tried again, never a second email
//   3  two rounds at once: one email
//   4  a round that stops before the send: a later round sends it. One that stops after it: no second email
//   5  the mark can't be saved after the email went: said, and put right without a second email
//   6  nobody can tell any more (a day has passed): no second email, and the 7-day one still goes
//   7  unsubscribed, no address, refused for good: no mark, no email, and no alarm every quarter hour
//   8  everyone on the client's account gets it once, and the phone taps once, through a failed first try
//   9  several things in one email: the same email again, never a new one, when a title changed meanwhile
//  10  the service is not answering: one wait of ten seconds a round, not one for every project
//  11  the dated approvals (the hourly sweep) are held to the same
//  12  whether the studio turned reminders off for them can't be read: nothing goes until it can
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const DAY = 86_400_000, MIN = 60_000;

// ── the sending service: a repeat of a key it took in the last 24 hours gets the first answer and sends nothing more ──
const service = { next: [], asks: 0, taken: [], keys: new Map(), always: '', stopped: () => {} };
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).startsWith('https://resend.test/')) return pg(url, init);
  service.asks++;
  const how = service.next.shift() || service.always || 'take';
  const key = new Headers(init.headers).get('Idempotency-Key'), body = String(init.body || ''), mail = JSON.parse(body);
  if (how === 'stops before') { service.stopped(); return new Promise(() => {}); }          // the round ends here: nothing sent, nothing heard
  if (how === 'busy') return reply(429, { name: 'rate_limit_exceeded', message: 'Too many requests' });
  if (how === 'bad address') return reply(422, { name: 'validation_error', message: 'Invalid `to` field.' });
  if (how === 'silent') { const e = new Error('Signal timed out.'); e.name = 'TimeoutError'; throw e; }
  const before = key ? service.keys.get(key) : null;
  if (before && Date.now() - before.at < DAY) {
    if (before.body !== body) return reply(409, { statusCode: 409, name: 'invalid_idempotent_request', message: 'Same idempotency key used with a different request payload.' });
    return reply(200, { id: before.id });
  }
  const id = `em_${service.taken.length + 1}`;
  service.taken.push({ to: String(mail.to), subject: mail.subject, html: mail.html });
  if (key) service.keys.set(key, { id, body, at: Date.now() });
  if (how === 'stops after') { service.stopped(); return new Promise(() => {}); }           // it went, and the round ends before the answer
  if (how === 'answer lost') { const e = new Error('Signal timed out.'); e.name = 'TimeoutError'; throw e; }
  return reply(200, { id });
};

// 9:05 in the morning in Burbank on Tuesday, December 22
const T0 = '2026-12-22T17:05:00.000Z';
let restore = pinClock(T0);
const moveTo = (ms) => { restore(); restore = pinClock(new Date(ms).toISOString()); };
const start = Date.now();
const ago = (days) => new Date(start - days * DAY).toISOString();

const P = '../../supabase/functions/presence';
const { runClientReminders } = await import(`${P}/lib/client_reminders.ts`);
const { runApprovalReminders } = await import(`${P}/commerce/lifecycle.ts`);
const { remindedSince } = await import(`${P}/lib/project_steps.ts`);
const { sweepIssues } = await import(`${P}/routes/system.ts`);
const SB = await import(`${P}/lib/service_bridge.ts`);
let taps = [];
SB.portalTaps.send = async (site, msg) => { taps.push({ site, title: msg.title, body: msg.body }); };

const id = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, c)}`;
const STUDIO = id('a'), STUDIO_CLIENT = id('b'), PROJ = id('c'), PROJ2 = id('c', 2), CUST = id('d'), CUST2 = id('d', 2), CSITE = id('e'), CSITE2 = id('e', 2), T1 = id('1'), T2 = id('2'), A1 = id('3');
const todo = (o) => ({ id: T1, site_id: STUDIO, project_id: PROJ, title: 'Send your logo', status: 'todo', client_visible: true, client_action_required: true, deleted_at: null, created_at: ago(30), asked_at: ago(4), last_reminded_at: null, ...o });
const link = (project, customer, site) => ({ id: crypto.randomUUID(), project_id: project, agency_site_id: STUDIO, customer_client_id: customer, customer_site_id: site, status: 'active' });
function world(o = {}) {
  moveTo(start);
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT }, { id: CSITE, client_id: CUST }, { id: CSITE2, client_id: CUST2 }],
    clients: [{ id: STUDIO_CLIENT, name: 'Marlow & Co', email: 'hello@marlow.example' }, { id: CUST, name: 'Harbor Yoga', email: 'owner@harbor.example' }, { id: CUST2, name: 'Corner Cafe', email: 'owner@corner.example' }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Marlow & Co', email: 'hello@marlow.example' }],
    presence_locations: [{ id: id('9'), site_id: STUDIO, timezone: 'America/Los_Angeles' }],
    presence_projects: [PROJ, PROJ2].map((p) => ({ id: p, site_id: STUDIO, status: 'active', client_visible: true, deleted_at: null })),
    presence_service_links: [link(PROJ, CUST, CSITE), link(PROJ2, CUST2, CSITE2)],
    presence_tasks: o.tasks || [todo()], presence_surveys: [], presence_approvals: o.approvals || [], presence_survey_responses: [],
    presence_site_members: o.members || [], suppressed_emails: o.suppressed || [], presence_plan_notices: [], presence_project_events: [], presence_settings: [], presence_drafts: [],
  });
  Object.assign(service, { next: o.service || [], asks: 0, taken: [], keys: new Map(), always: '' });
  taps = [];
}
const row = (t = T1) => db.tables.presence_tasks.find((x) => x.id === t);
/** What the project's page goes by to say "Reminder sent". */
const saysSent = (t = T1) => !!remindedSince(row(t).last_reminded_at, row(t).asked_at);
const history = () => db.tables.presence_project_events.filter((e) => e.kind === 'client_reminded');
const round = () => quiet(() => runClientReminders(50, new Date().toISOString()));
/** Does the 15-minute job try this chore again at its next run (and count a failure)? */
const again = (out) => sweepIssues({ client_reminders: out }).length > 0;
/** A round whose run ends in the middle, as the sending service is asked: it is left where it stands. */
const roundThatStops = async () => { const there = new Promise((r) => { service.stopped = r; }); await Promise.race([round(), there]); };

// ═══ 1. refused for now ═══
{
  world({ service: ['busy'] });
  const first = await round();
  ok('1: the email service refuses it for now: the project’s page doesn’t say "Reminder sent"', !saysSent() && service.taken.length === 0, `last_reminded_at ${row().last_reminded_at}`);
  ok('1: …and nothing is written in the project’s history', history().length === 0);
  ok('1: …the 15-minute job hears it, so its next run tries again', again(first), JSON.stringify(first));
  moveTo(start + 15 * MIN);
  const second = await round();
  ok('1: …the next round sends the 3-day reminder', service.taken.length === 1 && /Send your logo/.test(service.taken[0].subject) && second.reminded === 1, JSON.stringify(second));
  ok('1: …marked now, with one line in the history', saysSent() && history().length === 1);
  moveTo(start + 1 * DAY);
  const third = await round();
  ok('1: …and never again for this window', service.taken.length === 1 && !again(third) && third.reminded === 0);
}

// ═══ 2. no answer, though it had gone ═══
{
  world({ service: ['answer lost'] });
  const first = await round();
  ok('2: the email went but the answer was lost: tried again at the next run', service.taken.length === 1 && again(first), JSON.stringify(first));
  moveTo(start + 15 * MIN);
  await round();
  ok('2: …the client still has one email', service.taken.length === 1 && service.asks === 2, `${service.taken.length} sent, ${service.asks} asked`);
  ok('2: …and it is marked as sent', saysSent() && history().length === 1, String(row().last_reminded_at));
  world({ service: ['silent'] });
  await round();
  moveTo(start + 15 * MIN);
  await round();
  ok('2: no answer and it had not gone: the next round sends it', service.taken.length === 1 && saysSent());
}

// ═══ 3. two rounds at once ═══
{
  world();
  await Promise.all([round(), round()]);
  ok('3: two rounds at once: one email, asked for once', service.taken.length === 1 && service.asks === 1, `${service.asks} asked`);
  ok('3: …marked, one line in the history', saysSent() && history().length === 1);
  world({ tasks: [todo(), todo({ id: T2, title: 'Pick a color', asked_at: ago(3.5) })] });
  await Promise.all([round(), round()]);
  ok('3: …two things to remind about: still one email, listing both', service.taken.length === 1 && /2 things/.test(service.taken[0].subject), service.taken.map((m) => m.subject).join(' | '));
}

// ═══ 4. a round that stops in the middle ═══
{
  world({ service: ['stops before'] });
  await roundThatStops();
  ok('4: a round that stops before the send leaves no "Reminder sent"', !saysSent() && service.taken.length === 0, String(row().last_reminded_at));
  moveTo(start + 3 * MIN);
  await round();
  ok('4: …a round a moment later leaves it alone (the first may still be sending)', service.asks === 1);
  moveTo(start + 30 * MIN);
  await round();
  ok('4: …the job’s next try, half an hour on, sends it: not lost', service.taken.length === 1 && saysSent());
  world({ service: ['stops after'] });
  await roundThatStops();
  moveTo(start + 30 * MIN);
  await round();
  ok('4: a round that stops just after the send: the next try sends no second email', service.taken.length === 1 && service.asks === 2, `${service.taken.length} sent`);
  ok('4: …and marks it', saysSent() && history().length === 1);
}

// ═══ 5. the mark can't be saved after the email went ═══
{
  world();
  const real = globalThis.fetch;
  let down = false;
  globalThis.fetch = async (url, init = {}) => {
    if (down && /presence_tasks/.test(String(url)) && init.method === 'PATCH') return reply(500, { message: 'boom' });
    const r = await real(url, init);
    if (String(url).startsWith('https://resend.test/')) down = true;     // the database stops taking writes once the email went
    return r;
  };
  const first = await round();
  globalThis.fetch = real;
  ok('5: the email went and the mark couldn’t be saved: that is said, not called done', service.taken.length === 1 && again(first), JSON.stringify(first));
  moveTo(start + 15 * MIN);
  await round();
  ok('5: …the next round marks it and sends nothing more', service.taken.length === 1 && saysSent(), `${service.taken.length} sent, ${row().last_reminded_at}`);
}

// ═══ 6. a day has passed and nobody can tell ═══
{
  world({ service: ['stops after'] });
  await roundThatStops();
  moveTo(start + 26 * 60 * MIN);
  await round();
  ok('6: more than a day later nobody can tell whether it went: no second email', service.taken.length === 1, `${service.taken.length} sent`);
  moveTo(start + 4 * DAY);
  await round();
  ok('6: …and the 7-day reminder still goes', service.taken.length === 2 && /last reminder/.test(service.taken[1].html), `${service.taken.length} sent`);
}

// ═══ 7. it can't go at all: no mark, no alarm ═══
{
  const stops = async (name, o) => {
    world(o);
    const out = await round();
    ok(`7: ${name}: no email, no "Reminder sent"`, service.taken.length === 0 && !saysSent(), String(row().last_reminded_at));
    ok(`7: ${name}: …and no alarm (it would sound every quarter hour)`, !again(out) && out.skipped_no_email === 1, JSON.stringify(out));
  };
  await stops('unsubscribed', { suppressed: [{ id: id('7'), email: 'owner@harbor.example', reason: 'opt_out', scope: STUDIO, created_at: ago(20) }] });
  await stops('the address bounced', { suppressed: [{ id: id('7'), email: 'owner@harbor.example', reason: 'bounce', scope: 'all', created_at: ago(20) }] });
  await stops('the service refuses the address for good', { service: ['bad address'] });
  world(); db.tables.clients = db.tables.clients.map((c) => (c.id === CUST ? { ...c, email: null } : c));
  const none = await round();
  ok('7: no address on the record: no email, no mark, no alarm', service.asks === 0 && !saysSent() && !again(none), JSON.stringify(none));
  world(); db.fail.add('clients');
  const unread = await round();
  ok('7: their record couldn’t be read: that is not "no address". No mark, and tried again', service.asks === 0 && !saysSent() && again(unread), JSON.stringify(unread));
}

// ═══ 8. everyone on the account, and the phone ═══
{
  const partner = { id: id('8'), site_id: CSITE, email: 'partner@harbor.example', role: 'business_owner', status: 'active' };
  world({ members: [partner], service: ['busy'] });
  await round();
  moveTo(start + 15 * MIN);
  await round();
  const to = service.taken.map((m) => m.to).sort();
  ok('8: a first try refused, then sent: the owner and their partner each have one email', JSON.stringify(to) === JSON.stringify(['owner@harbor.example', 'partner@harbor.example']), to.join(', '));
  ok('8: …and one tap on the phone, when it went', taps.length === 1, `${taps.length} taps`);
  world({ members: [partner], suppressed: [{ id: id('7'), email: 'owner@harbor.example', reason: 'opt_out', scope: STUDIO, created_at: ago(20) }] });
  const out = await round();
  ok('8: the owner unsubscribed, their partner didn’t: the partner’s goes, and it is marked as sent', service.taken.length === 1 && service.taken[0].to === 'partner@harbor.example' && saysSent() && !again(out), JSON.stringify({ out, to: service.taken.map((m) => m.to) }));
  moveTo(start + 1 * DAY);
  await round();
  ok('8: …once, not every day', service.taken.length === 1, `${service.taken.length} sent`);
}

// ═══ 9. several things in one email, and one renamed meanwhile ═══
{
  world({ tasks: [todo(), todo({ id: T2, title: 'Pick a color', asked_at: ago(3.5) })], service: ['answer lost'] });
  await round();
  row(T2).title = 'Pick two colors';
  moveTo(start + 15 * MIN);
  await round();
  ok('9: the email had gone and a title changed before the next try: no second email, both marked', service.taken.length === 1 && saysSent(T1) && saysSent(T2), `${service.taken.length} sent`);
  world({ tasks: [todo(), todo({ id: T2, title: 'Pick a color', asked_at: ago(3.5) })], service: ['answer lost'] });
  await round();
  row(T1).status = 'done';                                            // the client read the email and did the first thing
  moveTo(start + 15 * MIN);
  await round();
  ok('9: …nor when they did one of the two', service.taken.length === 1 && saysSent(T2), `${service.taken.length} sent`);
}

// ═══ 10. the service is not answering ═══
{
  world({ tasks: [todo(), todo({ id: T2, project_id: PROJ2, title: 'Pick a color', asked_at: ago(3.5) })] });
  service.always = 'silent';
  const out = await round();
  ok('10: no answer for one client: the rest wait for the next round, not ten more seconds each', service.asks === 1 && again(out), `${service.asks} asked`);
  service.always = '';
  moveTo(start + 15 * MIN);
  await round();
  ok('10: …and then both go', service.taken.length === 2 && saysSent(T1) && saysSent(T2), `${service.taken.length} sent`);
}

// ═══ 11. an approval with a date, chased by the hourly sweep ═══
{
  const approval = (o) => ({ id: A1, site_id: STUDIO, project_id: PROJ, title: 'Home page colors', status: 'pending', client_visible: true, deleted_at: null, due_date: '2026-12-21', created_at: ago(5), requested_at: ago(5), last_reminded_at: null, ...o });
  const mark = () => db.tables.presence_approvals[0].last_reminded_at;
  const sentToday = () => !!remindedSince(mark(), ago(5));
  const hour = () => quiet(() => runApprovalReminders(50));
  world({ tasks: [], approvals: [approval()], service: ['busy'] });
  const first = await hour();
  ok('11: a dated approval’s reminder is refused for now: no mark', !sentToday() && service.taken.length === 0 && first.reminded === 0, String(mark()));
  ok('11: …said to the 15-minute job', sweepIssues({ approval_reminders: first }).length > 0, JSON.stringify(first));
  moveTo(start + 60 * MIN);
  await hour();
  ok('11: …sent an hour later, the same morning, once', service.taken.length === 1 && sentToday(), `${service.taken.length} sent`);
  moveTo(start + 120 * MIN);
  await hour();
  ok('11: …and not again that day', service.taken.length === 1);
  world({ tasks: [], approvals: [approval()], service: ['answer lost'] });
  await hour();
  moveTo(start + 60 * MIN);
  await hour();
  ok('11: its answer lost after it went: one email', service.taken.length === 1 && sentToday(), `${service.taken.length} sent`);
  world({ tasks: [], approvals: [approval()] });
  await Promise.all([hour(), hour()]);
  ok('11: two runs at once: one email', service.taken.length === 1 && service.asks === 1, `${service.asks} asked`);
}

{
  // one that never gets an answer, taken by an earlier run, comes after the others
  const approval = (o) => ({ id: A1, site_id: STUDIO, project_id: PROJ, title: 'Home page colors', status: 'pending', client_visible: true, deleted_at: null, due_date: '2026-12-21', created_at: ago(5), requested_at: ago(5), last_reminded_at: null, ...o });
  const A2 = id('4'), hour = () => quiet(() => runApprovalReminders(50));
  world({ tasks: [], approvals: [approval({ due_date: '2026-12-19' }), approval({ id: A2, project_id: PROJ2, title: 'Menu page' })], service: ['silent'] });
  await hour();
  ok('11: the service isn’t answering: one try, and the others wait', service.asks === 1 && service.taken.length === 0, `${service.asks} asked`);
  moveTo(start + 60 * MIN);
  service.next = ['take', 'silent'];
  await hour();
  ok('11: …at the next run the other client’s goes first, so one that never gets an answer holds up nobody', service.taken.length === 1 && /Menu page/.test(service.taken[0].subject), service.taken.map((m) => m.subject).join(' | '));
  // decided between the email and the mark: the hold gives way all the same
  world({ tasks: [], approvals: [approval()] });
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { const r = await real(url, init); if (String(url).startsWith('https://resend.test/')) db.tables.presence_approvals[0].status = 'approved'; return r; };
  await hour();
  globalThis.fetch = real;
  ok('11: they answer the moment it arrives: the mark still says it was sent', !!remindedSince(db.tables.presence_approvals[0].last_reminded_at, ago(5)), String(db.tables.presence_approvals[0].last_reminded_at));
}

// ═══ 12. is this client's switch off? ═══
{
  const off = { id: id('6'), site_id: STUDIO, kind: 'proposal', name: '__portal_settings__', body: JSON.stringify({ reminders_off: [CSITE] }), deleted_at: null, updated_at: ago(9), created_at: ago(9) };
  world(); db.tables.presence_sales_templates = [off];
  const known = await round();
  ok('12: the studio turned reminders off for them: none, and no alarm', service.asks === 0 && known.skipped_off === 1 && !again(known) && !saysSent(), JSON.stringify(known));
  world(); db.tables.presence_sales_templates = [off]; db.fail.add('presence_sales_templates');
  const unread = await round();
  ok('12: the switch couldn’t be read: nothing goes to a client whose reminders may be off, and it is tried again', service.asks === 0 && !saysSent() && again(unread), JSON.stringify({ unread, sent: service.taken.length }));
  db.fail.delete('presence_sales_templates');
  world(); db.tables.presence_sales_templates = [];
  await round();
  ok('12: …no list kept at all is "on"', service.taken.length === 1 && saysSent());
}

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ A REMINDER IS MARKED ONCE IT WENT (697, F261): ${results.length - failed}/${results.length} PASSED${failed ? `, ${failed} FAILED` : ''} ════`);
Deno.exit(failed ? 1 : 0);
