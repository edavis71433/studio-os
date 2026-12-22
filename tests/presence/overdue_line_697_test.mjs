// ── The studio's line about a late answer says what really happened (builder item 697) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/overdue_line_697_test.mjs
//
// When a client's answer on an approval is late, the bell told the studio "They've been reminded by email
// and will be again each day". The reminders go on the 1st, 3rd and 7th day after the due date, and it said
// so whether or not one went. Here the real hourly sweep runs day by day, and the line is held to the
// emails that went:
//   1  one went: the line names its day, and every day it names after that is a day one goes, and no other
//   2  first seen late on the last of those days: it promises no more
//   3  it was refused for now, or nobody could be emailed: it doesn't say they were reminded
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

const mail = { status: 200, days: [] };
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).startsWith('https://resend.test/')) return pg(url, init);
  if (mail.status === 200) mail.days.push(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'long', day: 'numeric' }).format(new Date()));
  return new Response(JSON.stringify(mail.status === 200 ? { id: 'e1' } : { name: 'rate_limit_exceeded', message: 'Too many requests' }), { status: mail.status, headers: { 'content-type': 'application/json' } });
};

const { runApprovalReminders } = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const uid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const STUDIO = uid('a'), PROJ = uid('c'), CUST = uid('d');
const DAY = 86_400_000;
let restore = () => {};
/** 9:10 in the morning in Burbank, `n` days after December 18 2026. */
const morning = (n) => { restore(); restore = pinClock(new Date(Date.parse('2026-12-18T17:10:00Z') + n * DAY).toISOString()); };
function world(due, o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: uid('b') }], presence_identity: [{ site_id: STUDIO, business_name: 'Marlow & Co', email: 'hello@marlow.example' }],
    presence_locations: [{ id: uid('9'), site_id: STUDIO, timezone: 'America/Los_Angeles' }],
    clients: [{ id: uid('b'), name: 'Marlow & Co', email: 'hello@marlow.example' }, { id: CUST, name: 'Harbor Yoga', email: 'owner@harbor.example', ...(o.client || {}) }],
    presence_service_links: [{ id: uid('e'), project_id: PROJ, agency_site_id: STUDIO, customer_client_id: CUST, customer_site_id: null, status: 'active' }],
    presence_projects: [{ id: PROJ, site_id: STUDIO, name: 'New website', status: 'active', client_visible: true, deleted_at: null, ...(o.project || {}) }],   // the job asks whether it is active and still shown to them (builder items 954 and 1003)
    presence_approvals: [{ id: uid('f'), site_id: STUDIO, project_id: PROJ, title: 'Home page colors', status: 'pending', client_visible: true, deleted_at: null, due_date: due, created_at: '2026-12-10T18:00:00Z', requested_at: '2026-12-10T18:00:00Z', last_reminded_at: null }],
    presence_plan_notices: [], presence_settings: [], suppressed_emails: [], presence_site_members: [],
  });
  mail.status = 200; mail.days = [];
}
const line = () => (db.tables.presence_plan_notices.find((n) => n.kind === 'approval_overdue') || {}).body || '';
const daysIn = (text) => text.replace(/^Their answer was due [A-Za-z]+ \d+, \d{4}\./, '').match(/(January|December) \d+/g) || [];

// ═══ 1. every day it names is a day one goes ═══
{
  world('2026-12-18');
  morning(1);
  await quiet(() => runApprovalReminders(50));
  const said = line();
  for (let d = 2; d <= 12; d++) { morning(d); await quiet(() => runApprovalReminders(50)); }
  ok('1: the line names the day the first reminder went, and the days of the rest: exactly the days the client was emailed on', mail.days.length === 3 && JSON.stringify(daysIn(said)) === JSON.stringify(mail.days), `${said} | emailed on ${mail.days.join(', ')}`);
  ok('1: …and never says "each day"', !!said && !/each day|every day/.test(said), said);
  ok('1: …with the date it was due', /^Their answer was due December 18, 2026\./.test(said), said);
}
// ═══ 2. the last of those days ═══
{
  world('2026-12-18');
  morning(7);
  await quiet(() => runApprovalReminders(50));
  ok('2: first late on the last reminder’s day: it says that one went and promises no more', mail.days.length === 1 && JSON.stringify(daysIn(line())) === JSON.stringify(['December 25']) && /last/.test(line()) && !/again/.test(line()), line());
}
// ═══ 3. none went ═══
{
  world('2026-12-18'); mail.status = 429;
  morning(1);
  await quiet(() => runApprovalReminders(50));
  ok('3: refused for now: the studio still hears the answer is late, and nothing about a reminder', /was due December 18, 2026/.test(line()) && !/remind/i.test(line()), line());
  world('2026-12-18', { client: { email: null } });
  morning(1);
  await quiet(() => runApprovalReminders(50));
  ok('3: no address for them: it says no reminder could go, so the studio knows it is theirs to do', /no reminder could be emailed/i.test(line()) && !/were reminded/.test(line()), line());
}
// ═══ 4. a project hidden from them (builder 954): nobody is chased about it, and that is no failure ═══
{
  world('2026-12-18', { project: { client_visible: false } });
  morning(1);
  const r = await quiet(() => runApprovalReminders(50));
  ok('4: hidden from them: no email, no line, no failure to try again', mail.days.length === 0 && !line() && !r.failures && r.reminded === 0, JSON.stringify([mail.days, line(), r]));
  // hidden between the look and the send: there is nobody to send it to
  const { emailBridgedCustomer } = await import('../../supabase/functions/presence/lib/service_bridge.ts');
  const once = { key: 'remind-hidden', again: false };
  const went = await quiet(() => emailBridgedCustomer(STUDIO, PROJ, 'A reminder', '<p>Still waiting.</p>', { once }));
  ok('4: …and a reminder already on its way there counts as "nobody", not as one to try again', went === false && once.came === 'nobody' && mail.days.length === 0, JSON.stringify([went, once]));
  world('2026-12-18', { client: { email: null } }); morning(1); await quiet(() => runApprovalReminders(50));   // the line for the check of its words below
}
ok('the line’s words: no dashes', !/[—–]/.test(line()) && !db.tables.presence_plan_notices.some((n) => /[—–]/.test(n.headline)), JSON.stringify(db.tables.presence_plan_notices.map((n) => n.headline)));

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ THE LINE ABOUT A LATE ANSWER (697): ${results.length - failed}/${results.length} PASSED${failed ? `, ${failed} FAILED` : ''} ════`);
Deno.exit(failed ? 1 : 0);
