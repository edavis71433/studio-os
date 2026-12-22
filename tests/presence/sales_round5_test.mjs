// ── Sales round five (Dec 7), the server halves ─────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/sales_round5_test.mjs
// 311  "Reopen this deal" after Not a fit put the deal at New lead and kept the old reason
// 312  "Save without sending" meeting an open invoice answered "already sent a moment ago"
// 246  My to-dos stopped at 200 rows without saying so
// (320 and 321 have suites of their own; the page halves are in tests/e2e/sales-round-5.spec.ts.)
// Every check drives the real handlers with a fake database. Made-up names; the clock is pinned.
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_round5');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.delete('AGENCY_SITE_ID');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
const restoreClock = pinClock();
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5'), INV = uuid('6');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
const outside = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.stripe.com' || u.hostname === 'api.resend.com') { outside.push(`${init.method || 'GET'} ${u.hostname}${u.pathname}`); return new Response(JSON.stringify({ error: { message: 'not in this test' } }), { status: 500, headers: { 'Content-Type': 'application/json' } }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return pg(url, init);
};
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');
const TODOS = await import('../../supabase/functions/presence/routes/todos.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const ago = (d) => daysFrom(PINNED_NOW, -d);
const T = (name) => db.tables[name] || [];
const row = (name, id) => T(name).find((x) => x.id === id);
const base = (over = {}) => db.reset({
  presence_sites: [{ id: SITE, client_id: OWNER }],
  presence_identity: [{ site_id: SITE, business_name: 'Brightline Studio' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Withdraw test website', stage: 'lost', lost_reason: 'Price', contact_id: CT, expected_value_cents: 100000, deleted_at: null, updated_at: ago(2) }],
  presence_contacts: [{ id: CT, site_id: SITE, name: 'Sam Lee', email: 'sam@example.org', company: 'Withdraw Test Co' }],
  presence_deal_events: [], presence_proposals: [], presence_contracts: [], presence_invoices: [], presence_deal_tasks: [], presence_tasks: [], presence_projects: [], presence_plan_notices: [],
  ...over,
});
const stage = async (body) => res(await SALES.handleSalesDealStage(req('POST', `/sales/deals/${DEAL}/stage`, body), site, owner, DEAL, cors));

// ═══ 311: Reopen puts the deal back where it closed, and clears the reason ═══
base({ presence_deal_events: [
  { id: uuid('a'), deal_id: DEAL, site_id: SITE, kind: 'stage_change', from_stage: 'qualified', to_stage: 'proposal', created_at: ago(30) },
  { id: uuid('b'), deal_id: DEAL, site_id: SITE, kind: 'stage_change', from_stage: 'proposal', to_stage: 'lost', created_at: ago(10) },
] });
{
  const r = await stage({ to: 'lead', reopen: true });
  const d = row('presence_deals', DEAL);
  ok('311: Reopen puts it back at the stage it closed from, ten days on', r.status === 200 && d.stage === 'proposal', JSON.stringify({ status: r.status, stage: d.stage, body: r.body }));
  ok('311: …and the not-a-fit reason goes with the close', d.lost_reason === '', JSON.stringify(d.lost_reason));
  const ev = T('presence_deal_events').filter((e) => e.kind === 'stage_change').pop();
  ok('311: the history says where it went', ev?.from_stage === 'lost' && ev?.to_stage === 'proposal', JSON.stringify(ev));
}
base();
{
  const r = await stage({ to: 'lead', reopen: true });
  ok('311: with no close on record, Reopen makes it a new lead, as before', r.status === 200 && row('presence_deals', DEAL).stage === 'lead' && row('presence_deals', DEAL).lost_reason === '', JSON.stringify(r.body));
}
base();
{
  const r = await stage({ to: 'lead' });
  ok('311: a plain move out of Not a fit clears the reason too', r.status === 200 && row('presence_deals', DEAL).stage === 'lead' && row('presence_deals', DEAL).lost_reason === '');
}
base({ presence_deals: [{ id: DEAL, site_id: SITE, title: 'Withdraw test website', stage: 'proposal', lost_reason: '', contact_id: CT, expected_value_cents: 100000, deleted_at: null, updated_at: ago(2) }] });
{
  const r = await stage({ to: 'contract', reopen: true });
  ok('311: reopen on a deal that is open is only a move, by the ladder', r.status === 200 && row('presence_deals', DEAL).stage === 'contract');
  const bad = await stage({ to: 'lead', reopen: true });
  ok('311: …and never a jump the ladder refuses', bad.status === 409 && bad.body?.error === 'invalid_transition' && row('presence_deals', DEAL).stage === 'contract', JSON.stringify(bad.body));
}

// ═══ 312: a save that meets an open invoice says so in a save's words ═══
base({
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Withdraw test website', stage: 'contract', lost_reason: '', contact_id: CT, expected_value_cents: 100000, deleted_at: null, updated_at: ago(2) }],
  presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, title: 'Invoice', amount_cents: 100, purpose: 'service', status: 'open', stripe_url: 'https://pay.example/1', sent_at: ago(0), created_at: ago(0), number: 13, deleted_at: null }],
});
{
  const r = await res(await SALES.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { amount_cents: 100, title: 'Second test', send: false }), site, owner, DEAL, cors));
  ok('312: Save without sending beside an open invoice saves nothing, and says so', r.status === 409 && r.body?.error === 'already_open' && T('presence_invoices').length === 1, JSON.stringify(r.body));
  ok('312: …in a save’s words, naming the open one and how to make a second', r.body?.message === 'Nothing was saved: this deal already has an open invoice for $1.00. If you save another and send it, both can be paid. Open that one, or press Save another.', r.body?.message);
  ok('312: …with nothing sent and no "link copied"', outside.length === 0 && !/sent a moment ago|link copied/i.test(r.body?.message || ''), JSON.stringify(outside));
}

// ═══ 246: My to-dos says when the list stops at its cap ═══
const todo = (n) => ({ id: `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`, site_id: SITE, deal_id: null, contact_id: null, client_id: null, title: `To-do ${n}`, due_date: null, status: 'open', assigned_to: U, created_at: daysFrom(PINNED_NOW, -(500 - n) / 24), deleted_at: null });
for (const [n, cut] of [[200, false], [201, true]]) {
  base({ presence_deals: [], presence_deal_tasks: Array.from({ length: n }, (_, i) => todo(i + 1)) });
  const mine = await SALES.loadMyTasks(SITE, U, null);
  ok(`246: ${n} open to-dos: the list holds ${Math.min(n, 200)} and says it was ${cut ? '' : 'not '}cut`, mine.cut === cut && mine.all.length === Math.min(n, 200), JSON.stringify({ cut: mine.cut, n: mine.all.length }));
  const r = await res(await TODOS.handleSalesTasks(req('GET', '/sales/tasks'), site, owner, cors));
  ok(`246: …and To-dos is told (${n})`, r.status === 200 && r.body?.data?.cut === cut, JSON.stringify(r.body?.data && { cut: r.body.data.cut, total: r.body.data.total }));
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
