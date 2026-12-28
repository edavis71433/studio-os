// ── The 15-minute job's reminders ask late for the file that knows who has left (builder item 1084) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/reminders_file_1084_test.mjs
// Before a client is reminded the job asks lib/portal_closing.ts whether their last day has passed. That file loads with
// the first client there is to ask about, so a run with nobody to remind never loads it. On a server where it can't load,
// neither chore that reminds a client may take that for "nothing to do", or for "they are still here": nobody is written
// to, nothing is marked, the run is written down as failed, and the next one, on a server that has the file, sends it.
// Drives the real router and the whole job on a pretend database (fresh_server.mjs). Fake names only.
import { askServer } from './fresh_server.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';
installFakePostgrest();   // the environment every server here starts with

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 600)}`); };
for (const k of ['ANTHROPIC_KEY', 'STRIPE_SECRET', 'PLACES_KEY', 'NETLIFY_AUTH_TOKEN']) Deno.env.delete(k);
const SECRET = 'test-scheduler-secret'; Deno.env.set('SCHEDULER_SECRET', SECRET);
Deno.env.set('RESEND_KEY', 'test-key'); Deno.env.set('RESEND_API_URL', `${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/mail_service`);   // it takes every email

const id = (k, n) => `${k.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), OWNER = id('1', 1), STAYS = 1, LEFT = 2, T0 = '2026-11-02T18:00:00Z', ASKED = '2026-12-17T18:00:00Z';
const both = (make) => [STAYS, LEFT].map(make);
const tables = {
  presence_sites: [{ id: STUDIO, client_id: OWNER, status: 'live', edition: 'presence', created_at: T0 }, ...both((n) => ({ id: id('c', n), client_id: id('3', n), status: 'draft', edition: 'presence', created_at: T0 }))],
  clients: [{ id: OWNER, name: 'Pine Studio', email: 'owner@pine.example' }, ...both((n) => ({ id: id('3', n), name: ['Harbor Yoga', 'Corner Cafe'][n - 1], email: `owner${n}@client.example` }))],
  presence_identity: [{ site_id: STUDIO, business_name: 'Pine Studio', email: 'hello@pine.example' }], presence_locations: [{ id: id('9', 1), site_id: STUDIO, timezone: 'America/Los_Angeles' }],
  presence_projects: both((n) => ({ id: id('b', n), site_id: STUDIO, client_id: id('3', n), name: 'Website', status: 'active', client_visible: true, deleted_at: null, created_at: T0 })),
  presence_service_links: both((n) => ({ id: id('6', n), project_id: id('b', n), agency_site_id: STUDIO, customer_client_id: id('3', n), customer_site_id: id('c', n), status: 'active', created_at: T0 })),
  presence_customer_endings: [{ id: id('e', 1), studio_site_id: STUDIO, client_id: id('3', LEFT), last_day: '2026-12-18', portal_until: '2027-01-17', stopped_at: null, created_at: T0 }],
  presence_tasks: both((n) => ({ id: id('7', n), site_id: STUDIO, project_id: id('b', n), title: 'Send your logo', status: 'todo', client_action_required: true, client_visible: true, asked_at: ASKED, last_reminded_at: null, due_date: null, deleted_at: null, created_at: ASKED })),
  presence_approvals: both((n) => ({ id: id('f', n), site_id: STUDIO, project_id: id('b', n), subject_type: 'milestone', title: 'Home page words', status: 'pending', client_visible: true, due_date: '2026-12-22', last_reminded_at: null, deleted_at: null, created_at: ASKED })),
};
const RUN = [{ route: '/system/run', method: 'POST', body: { secret: SECRET, task: 'cycle' } }];
const world = { tables, functions: { mail_service: { id: 'mail-1' } }, at: '2026-12-21T19:00:00Z' };
const ran = (r) => (r.tables.presence_scheduled_runs || []).find((x) => x.run_type === 'tick');
/** The rows whose reminder went: a row is marked for good only once its email did (lib/reminder_once.ts). */
const told = (r, table) => (r.tables[table] || []).filter((x) => x.last_reminded_at).map((x) => (x.id === tables[table][0].id ? 'the one who stays' : 'the one who left'));

const [whole] = await askServer(RUN, world);
ok('with the file there, both chores remind the client who stays, and not the one whose last day has passed', String(told(whole, 'presence_tasks')) === 'the one who stays' && String(told(whole, 'presence_approvals')) === 'the one who stays', [whole.error, told(whole, 'presence_tasks'), told(whole, 'presence_approvals')]);
ok('…and neither counts a failure (guard)', ['approval_reminders', 'client_reminders'].every((k) => ran(whole)?.result?.progress?.[k] && !ran(whole).result.progress[k].failures), ran(whole)?.result?.progress);

// five weeks on: the thirty days in which the portal could still be looked at are over too, and it has closed for good
const late = { ...world, at: '2027-01-26T19:00:00Z', tables: { ...tables, presence_tasks: tables.presence_tasks.map((t) => ({ ...t, asked_at: '2027-01-22T18:00:00Z' })), presence_approvals: tables.presence_approvals.map((a) => ({ ...a, due_date: '2027-01-25' })) } };
const [closed] = await askServer(RUN, late);
ok('once their portal has closed for good no reminder starts again; the one who stays still gets theirs', String(told(closed, 'presence_tasks')) === 'the one who stays' && String(told(closed, 'presence_approvals')) === 'the one who stays', [closed.error, told(closed, 'presence_tasks'), told(closed, 'presence_approvals')]);
const waits = (closed.tables.presence_plan_notices || []).filter((n) => n.kind === 'approval_overdue').map((n) => String(n.period).includes(id('b', LEFT)) ? 'the one who left' : 'the one who stays');
ok('…and the studio hears “Still waiting on the client” about the one who stays only', String(waits) === 'the one who stays', closed.tables.presence_plan_notices);

const FILE = ['lib/client_reminders.ts', 'lib/portal_closing.ts'];
for (const [chore, table, way] of [['client_reminders', 'presence_tasks', ['routes/system.ts', ...FILE]], ['approval_reminders', 'presence_approvals', ['routes/system.ts', 'commerce/lifecycle.ts', ...FILE]]]) {
  const servers = await askServer(RUN, { ...world, gone: way }), [lost] = servers, run = ran(lost), said = run?.result?.progress?.[chore] || {};
  ok(`${chore}: without that file nobody is reminded and nothing is marked`, servers.threw >= 1 && lost.status === 200 && told(lost, table).length === 0, [lost.error, servers.threw, told(lost, table)]);
  ok('…it is a failure of that chore, which still ran to its end, and the run is written down as failed', said.failures >= 1 && !said.threw && run.status === 'failed' && String(run.last_error).includes(chore), [said, run?.status, run?.last_error]);
  const [next] = await askServer(RUN, { ...world, tables: { ...lost.tables, presence_scheduled_runs: [] }, at: '2026-12-21T19:15:00Z' });
  ok('…and the next run, on a server that has the file, reminds the one who stays', String(told(next, table)) === 'the one who stays', [next.error, told(next, table), ran(next)?.result?.progress?.[chore]]);
}

const passed = results.filter(Boolean).length;
console.log(`\n════ REMINDERS ASK LATE WHO HAS LEFT (builder 1084): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
