// ── The rules for a deal's next job load with a deal's page (the 15-minute job's weight, Dec 27) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/deal_rules_late_test.mjs
// lib/next_step.ts is 43 kB, and the 15-minute job loaded it every time a chore was due, through routes/sales.ts, which it
// reads for repeat invoices; no chore asks what a deal's next job is. It loads with a deal's page now, and with a client's
// second yes to a plan. On a server where it can't load, the yes still counts and the studio is still told, never to set
// up a second retainer, and a deal's page says it didn't open rather than that nothing is short.
// Drives the real router on a pretend database (fresh_server.mjs). Fake names only.
import { askServer } from './fresh_server.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
installFakePostgrest();
const AT = '2026-12-21T19:00:00Z'; pinClock(AT);
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 600)}`); };
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
for (const k of ['RESEND_KEY', 'ANTHROPIC_KEY', 'STRIPE_SECRET', 'PLACES_KEY', 'NETLIFY_AUTH_TOKEN']) Deno.env.delete(k);
const { signSalesToken, linkSecret } = await import('../../supabase/functions/presence/routes/sales.ts');

const id = (p, n) => `${p.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), OWNER = id('d', 1), CUST = id('d', 2), P1 = id('c', 1), P2 = id('c', 2), T0 = '2026-11-03T10:00:00Z';
const plan = (pid, cents, over = {}) => ({ id: pid, site_id: SITE, deal_id: DEAL, title: 'Care', status: 'accepted', version: 1, created_at: T0, sent_at: T0, decided_at: T0, deleted_at: null, line_items: [{ label: 'Work', qty: 1, unit_cents: 0 }, { __meta__: { recurring: { label: 'Care', cents, every: 'month' } } }], ...over });
const tables = {
  presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence', created_at: T0 }], clients: [{ id: OWNER, name: 'Studio', email: 'owner@studio.example', user_id: id('e', 1) }, { id: CUST, name: 'Juniper', email: 'sam@juniper.example' }],
  presence_entitlements: [{ client_id: OWNER, product: 'presence', status: 'active', plan: 'studio_os' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'won', expected_value_cents: 180000, deleted_at: null, contact_id: null, converted_client_id: CUST, converted_site_id: null, created_project_id: id('f', 1), retainer: { status: 'active', amount_cents: 15000, interval: 'month', stripe_subscription_id: 'sub_x' }, created_at: T0, updated_at: T0 }],
  presence_projects: [{ id: id('f', 1), site_id: SITE, status: 'complete', deleted_at: null, created_at: T0 }],
  presence_proposals: [plan(P1, 15000), plan(P2, 5000, { status: 'sent', decided_at: null, sent_at: '2026-11-20T10:00:00Z' })],
};
const token = await signSalesToken({ t: 'proposal', id: P2, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 3600 }, linkSecret());
const asks = [
  { route: `/sales/proposals/${P2}/decide`, method: 'POST', body: { token, decision: 'accepted', name: 'Sam Lee' } },
  { route: `/sales/deals/${DEAL}`, jwt: 'jwt-owner' },
];
const world = { users: { 'jwt-owner': { id: id('e', 1), email: 'owner@studio.example' } }, ownSite: { 'jwt-owner': SITE }, tables, functions: { rate_hit: true }, at: AT };
const told = (r) => (r.tables.presence_plan_notices || []).find((n) => String(n.period) === `accepted:${DEAL}`);
const taken = (r) => r.tables.presence_proposals?.find((p) => p.id === P2)?.status;

const [yes, page] = await askServer(asks, world);
ok('with the rules there, a second plan agreed to says what the retainer leaves out (guard)', yes.status === 200 && taken(yes) === 'accepted' && /They agreed to \$200 a month\. The retainer bills \$150\./.test(told(yes)?.body || ''), [yes.error, yes.status, yes.body, told(yes)]);
ok('…and the deal’s page says it too, as the next job (guard)', page.status === 200 && page.body?.data?.plan_short?.words === 'They agreed to $200 a month. The retainer bills $150.' && page.body.data.next_job?.button?.act === 'change_retainer', [page.status, page.body?.error, page.body?.data?.plan_short]);

const servers = await askServer(asks, { ...world, gone: ['routes/sales.ts', 'lib/next_step.ts'] }), [lost, shut] = servers;
ok('without them their yes still counts', servers.threw >= 1 && lost.status === 200 && taken(lost) === 'accepted', [lost.error, servers.threw, lost.status, taken(lost)]);
ok('…and the studio is still told, with what to look at', told(lost)?.body === 'The client accepted another proposal with a plan. A retainer already runs on this deal. Open the deal to see whether it covers the new plan too.', told(lost));
ok('…never to set up a second retainer', !!told(lost) && !/set up the retainer/i.test(told(lost).body), told(lost)?.body);
ok('the deal’s page says it didn’t open, never a deal with nothing short', shut.status >= 500 && !shut.body?.data, [shut.status, shut.body]);

const passed = results.filter(Boolean).length;
console.log(`\n════ A DEAL’S RULES LOAD WITH ITS PAGE: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
