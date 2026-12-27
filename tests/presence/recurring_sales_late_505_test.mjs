// ── Builder item 505: the monthly invoice asks for the sales code when a date has come, or a press needs it ──
//   deno run --allow-read --allow-env --allow-net tests/presence/recurring_sales_late_505_test.mjs
// routes/recurring_invoices.ts is one of the 15-minute job's files, and it loaded routes/sales.ts at its top: 1.05 MB with what
// that loads, on every round, for one line in a deal's history and one email. Now a date that has come asks for it, or a press.
// Each server here is a fresh one (fresh_server.mjs) on which that one file can't load for the monthly invoice:
//   A  nothing due, or only the line three days before: the round has no use for it and does all it did
//   B  an invoice whose date has come: the chore failed and says why, nothing is saved, and a server that has the file does it
//   C  Start, Change, Pause, Resume, Skip and Stop: each fails before it saves anything, and works on a server that has the file
// Drives the real router on a pretend database. Made-up names only.
import { askServer } from './fresh_server.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 600)}`); };
for (const k of ['ANTHROPIC_KEY', 'ANTHROPIC_API_KEY', 'RESEND_KEY', 'STRIPE_SECRET', 'PLACES_KEY', 'NETLIFY_AUTH_TOKEN']) Deno.env.delete(k);
const SECRET = 'test-scheduler-secret'; Deno.env.set('SCHEDULER_SECRET', SECRET);

const id = (k, n = 1) => `${k}000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const HOME = id('5a'), CLIENT = id('cc'), OWNER = id('0e'), AG = id('a9'), DEAL = id('de'), PERSON = id('c0'), REC = id('f1');
const TODAY = '2026-12-21';   // the servers' clock: 11 in the morning in Burbank
const base = {
  clients: [{ id: CLIENT, name: 'Pine Studio', email: 'owner@pine.example', user_id: OWNER }],
  presence_sites: [{ id: HOME, client_id: CLIENT, status: 'live', edition: 'presence', template_slug: 'restaurant-classic', template_version: '1.0.0', created_at: '2026-06-01T00:00:00Z' }],
  presence_agencies: [{ id: AG, name: 'Pine Studio', status: 'active', seat_limit: 5, client_limit: 50, plan: 'studio', branding: {}, home_site_id: HOME }],
  presence_agency_members: [{ id: id('ab'), agency_id: AG, user_id: OWNER, email: 'owner@pine.example', role: 'owner', status: 'active', created_at: '2026-06-01T00:00:00Z' }],
  presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', plan: 'studio_os' }],
  presence_identity: [{ site_id: HOME, business_name: 'Pine Studio' }], presence_locations: [{ id: id('10'), site_id: HOME, timezone: 'America/Los_Angeles' }], presence_settings: [{ site_id: HOME }],
  presence_contacts: [{ id: PERSON, site_id: HOME, name: 'Jordan Ellis', email: 'jordan@client.example', phone: '', company: '', client_id: null, merged_into: null, deleted_at: null }],
  presence_deals: [{ id: DEAL, site_id: HOME, title: 'New website', stage: 'won', contact_id: PERSON, converted_client_id: null, converted_site_id: null, deleted_at: null }],
  presence_scheduled_runs: [], presence_plan_notices: [], presence_deal_events: [], presence_invoices: [], presence_recurring_invoices: [],
};
const schedule = (over = {}) => ({ id: REC, site_id: HOME, deal_id: DEAL, title: 'Website care', amount_cents: 15000, currency: 'usd', every: 'month', anchor_day: 21, next_on: TODAY, due_days: 14, times: null, sent_count: 0, status: 'active', paused_reason: '', resumed_at: null, taxed: false, deleted_at: null, created_at: '2026-11-21T18:00:00Z', updated_at: '2026-11-21T18:00:00Z', ...over });
const world = (...list) => ({ users: { 'jwt-owner': { id: OWNER, email: 'owner@pine.example' } }, ownSite: { 'jwt-owner': HOME }, tables: { ...base, presence_recurring_invoices: list }, afresh: true });

// ── the job ──
const ROUND = { route: '/system/run', method: 'POST', body: { secret: SECRET, task: 'cycle' } };
const FOR_THE_JOB = ['routes/system.ts', 'routes/recurring_invoices.ts', 'routes/sales.ts'];
const functions = { presence_chores_claim: ['recurring_invoices', 'retention', 'media_gc'] };   // the hourly and daily chores due in this round
const round = async (list, gone = [], from = null) => { const got = await askServer([ROUND], { ...world(...list), ...(from ? { tables: from } : {}), functions, gone }), row = (got[0].tables.presence_scheduled_runs || []).findLast((r) => r.run_type === 'tick'); return { ...got[0], threw: got.threw, row, chore: row?.result?.progress?.recurring_invoices || {} }; };
const of = (r) => JSON.stringify(['presence_recurring_invoices', 'presence_invoices', 'presence_plan_notices', 'presence_deal_events'].map((t) => (r.tables[t] || []).map(({ id: _i, created_at: _c, updated_at: _u, ...x }) => x)));
const [[idle, idleWell], [ahead, aheadWell], [due, dueWell]] = await Promise.all([[schedule({ next_on: '2027-01-10' })], [schedule({ next_on: '2026-12-23' })], [schedule()]].map((list) => Promise.all([round(list, FOR_THE_JOB), round(list)])));

ok('A  nothing due for days: the round has no use for the sales code, and the chore is clean', idle.status === 200 && idle.threw === 0 && !idle.chore.threw && idle.chore.failed === 0 && of(idle) === of(idleWell), idle.error || [idle.threw, idle.chore, idle.row?.last_error]);
ok('A  two days before: the line that says what goes out is there all the same', ahead.status === 200 && ahead.threw === 0 && ahead.chore.heads_up === 1 && !ahead.chore.threw && ahead.tables.presence_plan_notices.some((n) => n.kind === 'invoice_upcoming' && /Website care/.test(n.headline + n.body)), ahead.error || [ahead.threw, ahead.chore, ahead.tables.presence_plan_notices]);
ok('A  …word for word as with the file', of(ahead) === of(aheadWell), [of(ahead), of(aheadWell)]);

ok('B  its date has come: the chore is a failure of its own, with the reason written down, never "nothing to do"', due.status === 200 && due.threw > 0 && due.chore.threw === true && due.chore.ok === false && due.row.status === 'failed' && /recurring_invoices: threw: routes\/sales\.ts could not be loaded/.test(due.row.last_error), due.error || [due.threw, due.chore, due.row?.last_error]);
ok('B  …the rest of the round ran', Object.entries(due.row.result.progress).filter(([, v]) => v?.threw).map(([k]) => k).join() === 'recurring_invoices' && due.row.result.progress.media_gc?.skipped_not_its_slot !== true && 'ai_checks' in due.row.result.progress, due.row?.result?.progress);
ok('B  …and nothing of it is saved: the date stands, with no invoice, no line and nobody told', of(due) === JSON.stringify([[(({ id: _i, created_at: _c, updated_at: _u, ...x }) => x)(schedule())], [], [], []]), of(due));
const after = await round([], [], due.tables);
ok('B  the next round, on a server that has the file, does what that one would have done', !after.chore.threw && after.tables.presence_recurring_invoices[0].paused_reason === 'no_stripe' && after.tables.presence_deal_events.length === 1 && of(after) === of(dueWell), after.error || [after.chore, of(after), of(dueWell)]);

// ── the presses ──
Deno.env.set('STRIPE_SECRET', 'sk_test_made_up');   // Start and Resume ask that one is set; nothing here goes out
const post = (route, body = {}, method = 'POST') => ({ route, method, jwt: 'jwt-owner', body });
const START = post(`/sales/deals/${DEAL}/recurring`, { title: 'Hosting', amount_cents: 4000, every: 'month', first_on: '2027-01-05' });
const PRESSES = [
  { name: 'Start', ask: START, list: [], did: (t) => t.presence_recurring_invoices.length === 1 },
  { name: 'Change', ask: post(`/sales/recurring/${REC}`, { amount_cents: 20000 }, 'PATCH'), list: [schedule({ next_on: '2027-01-10' })], did: (t) => t.presence_recurring_invoices[0].amount_cents === 20000 },
  { name: 'Pause', ask: post(`/sales/recurring/${REC}/pause`), list: [schedule({ next_on: '2027-01-10' })], did: (t) => t.presence_recurring_invoices[0].status === 'paused' },
  { name: 'Resume', ask: post(`/sales/recurring/${REC}/resume`), list: [schedule({ next_on: '2027-01-10', status: 'paused', paused_reason: 'manual' })], did: (t) => t.presence_recurring_invoices[0].status === 'active' },
  { name: 'Skip', ask: post(`/sales/recurring/${REC}/skip`), list: [schedule({ next_on: '2027-01-10', anchor_day: 10 })], did: (t) => t.presence_recurring_invoices[0].next_on === '2027-02-10' },
  { name: 'Stop', ask: post(`/sales/recurring/${REC}/stop`), list: [schedule({ next_on: '2027-01-10' })], did: (t) => t.presence_recurring_invoices[0].status === 'stopped' },
];
await Promise.all(PRESSES.map(async ({ name, ask, list, did }) => {
  const [[lost], [well]] = await Promise.all([askServer([ask], { ...world(...list), gone: ['routes/recurring_invoices.ts', 'routes/sales.ts'] }), askServer([ask], world(...list))]);
  ok(`C  ${name} works, and writes its line on the deal (guard)`, [200, 201].includes(well.status) && did(well.tables) && well.tables.presence_deal_events.length === 1, well.error || [well.status, well.body, well.tables.presence_deal_events]);
  ok(`C  …without the file it fails, and nothing is saved`, lost.status >= 500 && !did(lost.tables) && JSON.stringify(lost.tables.presence_recurring_invoices) === JSON.stringify(list) && lost.tables.presence_deal_events.length === 0, lost.error || [lost.status, lost.body, lost.tables.presence_recurring_invoices]);
}));

const passed = results.filter(Boolean).length;
console.log(`\n════ THE MONTHLY INVOICE ASKS FOR THE SALES CODE LATE (item 505): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
