// ── A plan they agreed to that the retainer doesn't bill is said (sales item 374) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/plan_short_374_test.mjs
// A second monthly plan accepted while a retainer runs can't start a second retainer, so it was never billed and
// nothing said so. The deal and Needs you say it now, with what to do; no amount changes by itself.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW } from './clock.mjs';
pinClock();
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_374');
const db = installFakePostgrest({});
const outside = [], inner = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => { const url = String(u); if (url.includes('/rpc/rate_hit')) return new Response('true', { status: 200 }); if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) { outside.push(url); return new Response('{}', { status: 200 }); } return inner(u, i); };
const N = await import('../../supabase/functions/presence/lib/next_step.ts');
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const A = await import('../../supabase/functions/presence/agency/plans_short.ts').catch(() => ({}));
const Y = await import('../../supabase/functions/presence/agency/needs_you.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), P1 = id('c', 1), P2 = id('c', 2), OWNER = id('d', 1), CUST = id('d', 2);
const plan = (pid, cents, every = 'month', over = {}, once = 0) => ({ id: pid, site_id: SITE, deal_id: DEAL, title: 'Care', status: 'accepted', version: 1, created_at: '2026-11-03T10:00:00Z', sent_at: '2026-11-03T11:00:00Z', decided_at: '2026-11-03T12:00:00Z', deleted_at: null, line_items: [{ label: 'Work', qty: 1, unit_cents: once }, { __meta__: { recurring: { label: 'Care', cents, every } } }], ...over });
const ret = (over = {}) => ({ status: 'active', amount_cents: 15000, interval: 'month', stripe_subscription_id: 'sub_x', ...over });
const short = (props, r, rec) => (N.planShort ? N.planShort(props, r, rec) : undefined);

// ── the rule ──
let s = short([plan(P1, 15000), plan(P2, 5000)], ret());
ok('two plans of $150 and $50 a month, a retainer at $150', s?.words === 'They agreed to $200 a month. The retainer bills $150.', JSON.stringify(s));
ok('…and what to do: change the amount, by hand', /Nothing changes by itself/.test(s?.fix || '') && /change the amount to \$200 a month/.test(s?.fix || '') && s?.amount_cents === 20000, s?.fix);
ok('billed in full: nothing to say', short([plan(P1, 15000), plan(P2, 5000)], ret({ amount_cents: 20000 })) === null);
ok('a new amount already saved counts', short([plan(P1, 15000), plan(P2, 5000)], ret({ change: { amount_cents: 20000, starts_on: '2027-01-01' } })) === null);
ok('no retainer, a cancelled one, or one set to end: nothing', [null, ret({ status: 'canceled' }), ret({ ends_at: '2026-12-31' })].every((r) => short([plan(P1, 20000)], r) === null));
ok('a revised plan’s old version never counts', short([{ ...plan(P1, 15000), line_items: [{ __meta__: { recurring: { label: 'x', cents: 5000, every: 'month' }, superseded_by: P2 } }] }, plan(P2, 15000)], ret()) === null);
ok('a declined or waiting one never counts', short([plan(P1, 15000), plan(P2, 5000, 'month', { status: 'sent' })], ret()) === null);
s = short([plan(P1, 15000), plan(P2, 9900, 'year')], ret());
ok('a yearly plan beside a monthly retainer counts too', s?.words === 'They agreed to $150 a month and $99 a year. The retainer bills $150 a month.' && s.amount_cents === 15825, JSON.stringify(s));
ok('…unless a recurring invoice bills it', short([plan(P1, 15000), plan(P2, 9900, 'year')], ret(), [{ status: 'active', every: 'year', amount_cents: 9900 }]) === null);
ok('the same money by the year is not short', short([plan(P1, 180000, 'year')], ret()) === null);
ok('one they haven’t said yes to is set up again', /cancel it and set it up again at \$200 a month/.test(short([plan(P1, 20000)], ret({ status: 'pending' }))?.fix || ''));

// ── the deal, its next step, and Needs you ──
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }, who = { kind: 'client', userId: id('f', 9), email: 'owner@example.com' };
const world = (props, deal = {}) => db.reset({
  presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }], presence_locations: [], presence_settings: [], presence_projects: [{ id: id('e', 1), site_id: SITE, status: 'complete', deleted_at: null }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'won', expected_value_cents: 180000, deleted_at: null, contact_id: null, converted_client_id: CUST, converted_site_id: null, created_project_id: id('e', 1), retainer: ret(), created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', ...deal }],
  presence_proposals: props, presence_contracts: [], presence_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_recurring_invoices: [], clients: [{ id: OWNER, name: 'Studio' }, { id: CUST, name: 'Juniper' }] });
const read = async () => (await (await S.handleSalesDeal(new Request('https://fn.test/x'), site, who, DEAL, {})).json()).data;
world([plan(P1, 15000), plan(P2, 5000)]);
let d = await read();
ok('the deal says it', d.plan_short?.words === 'They agreed to $200 a month. The retainer bills $150.', JSON.stringify(d.plan_short));
ok('…and it is the next step, never "Nothing waits on you"', d.next_job?.button?.act === 'change_retainer' && /They agreed to \$200 a month/.test(d.next_job.words), JSON.stringify(d.next_job));
let rows = A.readPlansShort ? await A.readPlansShort(SITE) : null;
ok('Needs you reads it for a customer’s deal', rows?.length === 1 && rows[0].agreed === '$200 a month' && rows[0].bills === '$150', JSON.stringify(rows));
const needs = (plansShort, over = {}) => Y.buildNeedsYou({ nowIso: PINNED_NOW, links: [], clientNames: {}, plansShort, ...over }).filter((r) => String(r.key).startsWith('planshort:'));
const row = needs((rows || []).map((r) => ({ ...r, contact_name: 'Juniper' })))[0];
ok('…and says it plainly, with the way there', row?.name === 'Juniper' && row.what === 'agreed to $200 a month, and the retainer bills $150' && row.verb === 'Change it' && row.href === `/pipeline.html?deal=${DEAL}&dtab=billing`, JSON.stringify(row));
world([plan(P1, 15000)]);
d = await read(); rows = A.readPlansShort ? await A.readPlansShort(SITE) : null;
ok('one plan, billed: neither says anything', d.plan_short === null && Array.isArray(rows) && rows.length === 0, JSON.stringify([d.plan_short, rows]));
db.fail.add('presence_proposals');
ok('a read that fails is not "nothing"', A.readPlansShort ? (await A.readPlansShort(SITE)) === null : false);
db.fail.delete('presence_proposals');

// ── accepting it: the notice never says to set up a second retainer, and nothing is billed ──
world([plan(P1, 15000), plan(P2, 5000, 'month', { status: 'sent', decided_at: null, sent_at: '2026-11-20T10:00:00Z' })]);
const token = await S.signSalesToken({ t: 'proposal', id: P2, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 3600 }, S.linkSecret());
const before = JSON.stringify(db.tables.presence_deals[0].retainer);
const yes = await S.handleSalesProposalDecide(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ token, decision: 'accepted', name: 'Sam Lee' }) }), P2, {});
const note = db.tables.presence_plan_notices.find((n) => String(n.period).startsWith('accepted:'));
ok('the second plan accepted: the notice says what is agreed, what is billed and what to do', yes.status === 200 && /They agreed to \$200 a month\. The retainer bills \$150\./.test(note?.body || '') && !/set up the retainer/i.test(note?.body || ''), note?.body);
ok('…and the retainer is as it was, with nothing asked of Stripe', JSON.stringify(db.tables.presence_deals[0].retainer) === before && !outside.some((u) => /stripe/.test(u)), outside.join(' '));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
