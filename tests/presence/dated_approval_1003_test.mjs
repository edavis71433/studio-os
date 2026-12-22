// ── A reminder about an approval with a due date asks what every other reminder asks (builder item 1003) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/dated_approval_1003_test.mjs
//
// Two jobs remind a client: one a day for a to-do, a questionnaire and an approval without a date, one an hour for an
// approval with a due date (the day before, then 1, 3 and 7 days late). The hourly one never looked at the project, at the
// Reminders switch or at an unsubscribe, so it wrote to a client who had unsubscribed, and about projects that were on hold,
// complete, archived or hidden from them. Here:
//   A  every case through both jobs: they answer alike, and the one that should go still goes
//   B  what the studio's own bell says about a late answer in each
//   C  a question that can't be answered: nothing goes, the 15-minute job hears, and it goes at the next run
//   D  approvals that get none today don't hold up the ones that do, and one run writes to fifty at most
// The real jobs on the stand-in database. Every name is made up, and no email leaves.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('TOKEN_SECRET', 'a-made-up-secret-for-tests-only-0123456789');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

const mail = [];
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).startsWith('https://resend.test/')) return pg(url, init);
  mail.push(JSON.parse(String(init.body)));
  return new Response(JSON.stringify({ id: `em_${mail.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
};

const P = '../../supabase/functions/presence';
const { runApprovalReminders } = await import(`${P}/commerce/lifecycle.ts`);
const { runClientReminders } = await import(`${P}/lib/client_reminders.ts`);
const { sweepIssues } = await import(`${P}/routes/system.ts`);
(await import(`${P}/lib/service_bridge.ts`)).portalTaps.send = async () => {};

const id = (c, n = 0) => `${c.repeat(8)}-1003-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a'), OTHER_STUDIO = id('a', 1), CSITE = id('b'), OTHER_SITE = id('b', 1), CUST = id('c'), PROJ = id('d'), HELD = id('d', 1), APPR = id('e');
// 9:10 in the morning in Burbank on Saturday, December 19
const NOW = '2026-12-19T17:10:00.000Z';
let restore = pinClock(NOW);
const approval = (o = {}) => ({ id: APPR, site_id: STUDIO, project_id: PROJ, title: 'Home page colors', status: 'pending', client_visible: true, deleted_at: null, due_date: null, created_at: '2026-12-15T18:00:00Z', requested_at: '2026-12-15T18:00:00Z', last_reminded_at: null, ...o });
const project = (o = {}) => ({ id: PROJ, site_id: STUDIO, name: 'New website', status: 'active', client_visible: true, deleted_at: null, ...o });
function world(o = {}, approvals = [approval()]) {
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: id('9'), status: 'live', edition: 'presence' }, { id: CSITE, client_id: CUST, status: 'live', edition: 'presence' }],
    clients: [{ id: id('9'), name: 'Marlow & Co', email: 'hello@marlow.example' }, { id: CUST, name: 'Harbor Yoga', email: 'owner@harbor.example' }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Marlow & Co', email: 'hello@marlow.example' }], presence_locations: [{ id: id('8'), site_id: STUDIO, timezone: 'America/Los_Angeles' }],
    presence_projects: [project(o.project), project({ id: HELD, status: 'on_hold' })],
    presence_service_links: [PROJ, HELD].map((p, i) => ({ id: id('f', i), project_id: p, agency_site_id: STUDIO, customer_client_id: CUST, customer_site_id: CSITE, status: 'active' })),
    presence_approvals: approvals, presence_tasks: [], presence_surveys: [], presence_survey_responses: [], presence_project_events: [], presence_plan_notices: [],
    presence_sales_templates: o.off ? [{ id: id('7'), site_id: STUDIO, kind: 'proposal', name: '__portal_settings__', body: JSON.stringify({ reminders_off: o.off }), deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }] : [],
    suppressed_emails: o.stopped ? [{ id: id('6'), email: 'owner@harbor.example', reason: 'opt_out', created_at: '2026-12-01T00:00:00Z', ...o.stopped }] : [],
    presence_site_members: [], presence_settings: [], presence_customer_agency: [], rate_limit_state: [],
  });
  mail.length = 0;
}
const hourly = () => quiet(() => runApprovalReminders(50));
const daily = () => quiet(() => runClientReminders(50, NOW));
const line = () => db.tables.presence_plan_notices.find((n) => n.kind === 'approval_overdue');
const said = (r) => JSON.stringify({ r, mail: mail.map((m) => m.subject), line: line()?.body, mark: db.tables.presence_approvals[0].last_reminded_at });

// ═══ A. every case through both jobs ═══
const CASES = [
  ['nothing stands in the way', {}, true],
  ['they unsubscribed from this studio’s emails', { stopped: { scope: STUDIO } }, false],
  ['they unsubscribed from every business’s', { stopped: { scope: 'all' } }, false],
  ['they unsubscribed from another business’s only', { stopped: { scope: OTHER_STUDIO } }, true],
  ['the project is archived', { project: { status: 'archived' } }, false],
  ['the project is complete', { project: { status: 'complete' } }, false],
  ['the project is on hold', { project: { status: 'on_hold' } }, false],
  ['the project is hidden from them', { project: { client_visible: false } }, false],
  ['the project was deleted', { project: { deleted_at: '2026-12-18T00:00:00Z' } }, false],
  ['Reminders are off for them', { off: [CSITE] }, false],
  ['Reminders are off for another client', { off: [OTHER_SITE] }, true],
];
const JOBS = [
  ['no due date, after 3 days', daily, null],
  ['the day before it is due', hourly, '2026-12-20'],
  ['the day after it was due', hourly, '2026-12-18'],
];
for (const [what, o, goes] of CASES) for (const [when, job, due_date] of JOBS) {
  world(o, [approval({ due_date })]);
  const r = await job(), marked = Date.parse(String(db.tables.presence_approvals[0].last_reminded_at || 0)) > Date.parse('2026-12-01');
  ok(`A: ${what}, ${when}: ${goes ? 'the reminder goes, and is marked as sent' : 'nothing goes, and nothing says it did'}`,
    mail.length === (goes ? 1 : 0) && r.reminded === (goes ? 1 : 0) && marked === goes && sweepIssues({ job: r }).length === 0, said(r));
  if (goes && due_date) ok(`A: …as ordinary mail, with a way to stop it (${what}, ${when})`, !!mail[0]?.headers?.['List-Unsubscribe'] && /unsubscribe/i.test(mail[0]?.text || ''), JSON.stringify(mail[0]?.headers));
}

// ═══ B. the studio's own line about a late answer ═══
{
  const late = [approval({ due_date: '2026-12-18' })];
  world({}, late); await hourly();
  ok('B: it went: the line says they were reminded', /They were reminded by email on December 19/.test(line()?.body || ''), line()?.body);
  world({ stopped: { scope: STUDIO } }, late); await hourly();
  ok('B: they unsubscribed: the line says none could be emailed, so it is the studio’s to do', /No reminder could be emailed to them, so let them know yourself\./.test(line()?.body || ''), line()?.body);
  world({ off: [CSITE] }, late); const r = await hourly();
  ok('B: Reminders are off: the studio still hears the answer is late, and why nothing went', /was due December 18, 2026\. Reminders are off for this client, so none was emailed\./.test(line()?.body || '') && r.overdue_notices === 1, line()?.body);
  const again = await hourly();
  ok('B: …once', again.overdue_notices === 0 && db.tables.presence_plan_notices.length === 1, said(again));
  for (const [what, p] of [['on hold', { status: 'on_hold' }], ['complete', { status: 'complete' }], ['archived', { status: 'archived' }], ['hidden from them', { client_visible: false }]]) {
    world({ project: p }, late); await hourly();
    ok(`B: a project ${what} waits for nobody, so there is no line`, !line(), line()?.body);
  }
  world({ off: [CSITE] }, [approval({ due_date: '2026-12-20' })]); await hourly();
  ok('B: the day before, with Reminders off: no line, it isn’t late', !line(), line()?.body);
}

// ═══ C. a question that can't be answered ═══
for (const [what, table] of [['how the project stands', 'presence_projects'], ['whether Reminders are off', 'presence_sales_templates'], ['whose project it is', 'presence_service_links']]) {
  world({}, [approval({ due_date: '2026-12-18' })]); db.fail.add(table);
  const r = await hourly();
  ok(`C: ${what} can’t be read: nothing goes, nothing is marked, and the 15-minute job hears`, mail.length === 0 && !db.tables.presence_approvals[0].last_reminded_at && !line() && sweepIssues({ job: r }).length === 1, said(r));
  db.fail.delete(table);
  const next = await hourly();
  ok('C: …and it goes at the next run', mail.length === 1 && next.reminded === 1 && sweepIssues({ job: next }).length === 0, said(next));
}
{
  world({}, [approval()]); db.fail.add('presence_projects');
  const r = await daily();
  ok('C: the daily job can’t read how the project stands: nothing goes, nothing is marked, and the 15-minute job hears', mail.length === 0 && !db.tables.presence_approvals[0].last_reminded_at && sweepIssues({ job: r }).length === 1, said(r));
  db.fail.delete('presence_projects');
  const next = await daily();
  ok('C: …and it goes at the next run, the same day', mail.length === 1 && next.reminded === 1 && sweepIssues({ job: next }).length === 0, said(next));
}

// ═══ D. what gets none today doesn't hold up what does ═══
{
  const many = (o) => Array.from({ length: 50 }, (_, i) => approval({ id: id('5', i), title: `File ${i}`, ...o }));
  world({}, [...many({ project_id: HELD, due_date: '2026-12-18' }), approval({ due_date: '2026-12-20' })]);
  const r = await hourly();
  ok('D: fifty late ones on a project on hold: the one due tomorrow still goes', mail.length === 1 && /Home page colors/.test(mail[0].subject) && r.reminded === 1, said(r));
  world({}, [...many({ due_date: '2026-12-17' }), approval({ due_date: '2026-12-20' })]);
  const s = await hourly();
  ok('D: fifty with no reminder due today: the one due tomorrow still goes', mail.length === 1 && /Home page colors/.test(mail[0].subject) && s.reminded === 1, said(s));
  // each on a project of its own: the projects are asked about a hundred at a time, and ours is in the second hundred
  const ofItsOwn = Array.from({ length: 120 }, (_, i) => id('3', i));
  world({}, [...ofItsOwn.map((project_id, i) => approval({ id: id('5', i), project_id, title: `File ${i}`, due_date: '2026-12-18' })), approval({ due_date: '2026-12-20' })]);
  db.tables.presence_projects.push(...ofItsOwn.map((p) => project({ id: p, status: 'on_hold' })));
  const t = await hourly();
  ok('D: a hundred and twenty projects on hold, and one that isn’t: that one’s reminder goes', mail.length === 1 && /Home page colors/.test(mail[0].subject) && t.reminded === 1, said(t));
  world({}, [...many({ due_date: '2026-12-18' }), ...Array.from({ length: 10 }, (_, i) => approval({ id: id('4', i), title: `More ${i}`, due_date: '2026-12-20' }))]);
  const first = await hourly(), went = mail.length;
  await hourly();
  ok('D: sixty due at once: fifty in one run, and the rest in the next', went === 50 && first.reminded === 50 && mail.length === 60 && new Set(mail.map((m) => m.subject)).size === 60, `${went} then ${mail.length}`);
}

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ REMINDERS ABOUT AN APPROVAL WITH A DATE (1003): ${results.length - failed}/${results.length} PASSED${failed ? `, ${failed} FAILED` : ''} ════`);
Deno.exit(failed ? 1 : 0);
