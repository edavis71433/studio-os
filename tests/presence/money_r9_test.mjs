// ── Round nine money fixes (Dec 13 2026 review, the rest): sales 343, 344, 349, 355, 342, 369, 338-341, 362, 363 ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_r9_test.mjs
//
// Each block failed on main (db350e9e) and passes with the fix. Stripe, the mail service and the
// database are fakes; every name and number is made up.
// 343  "Left to bill" counts only money the studio kept (the coordinator's decision for Eric, Dec 13):
//      a refund or a lost dispute comes off, the form names it first, an open dispute is said, and the
//      deal page's billedOnDeal (crm.html) holds the same sums as lib/invoice_billing.ts
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-13T18:00:00Z', { ticking: true });

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_r9');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-r9');
Deno.env.set('BILLING_SYNC_SECRET', 'sync-secret-r9');   // PR 704 review S4: the billing route is driven below
const UNIQUE = { presence_plan_notices: [['client_id', 'kind', 'period']] };   // more keys are added below, as a migration adds them
const db = installFakePostgrest({ unique: UNIQUE });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const read = (p) => Deno.readTextFileSync(new URL('../../' + p, import.meta.url));

const world = { stripe: [], mail: [] };
const fakeDb = globalThis.fetch;
let linkN = 0;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    world.stripe.push({ method, path, body: String(init.body || ''), key: (init.headers && (init.headers['Idempotency-Key'] || init.headers['idempotency-key'])) || '' });
    if (world.stripeFail && world.stripeFail(method, path)) return jres(500, { error: { message: 'down' } });
    if (method === 'POST' && path === 'payment_links') { linkN++; return jres(200, { id: `plink_${linkN}`, url: `https://pay.example/${linkN}` }); }
    if (method === 'POST' && path === 'prices') return jres(200, { id: `price_${linkN + 1}` });
    if (path.startsWith('payment_links/')) return jres(200, { id: path.split('/')[1], active: false });
    if (world.stripeAnswer) { const a = world.stripeAnswer(method, path, init); if (a) return a; }
    return jres(200, { id: 'x' });
  }
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body || '{}')); world.mail.push({ to: String(b.to), subject: b.subject, html: b.html }); return jres(200, { id: 'm' }); }
  return fakeDb(input, init);
};

const P = '../../supabase/functions/presence';
const S = await import(`${P}/routes/sales.ts`);
const B = await import(`${P}/lib/invoice_billing.ts`);

const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const DEAL = '33333333-3333-4333-8333-333333333333';
const CONTACT = '44444444-4444-4444-8444-444444444444';
const INV = '55555555-5555-4555-8555-555555555555', INV2 = '55555555-5555-4555-8555-555555555556';
const PA = '77777777-7777-4777-8777-77777777777a';
const site = { id: STUDIO.id, client_id: STUDIO.client_id, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333339', email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const cors = {};
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id }],
    presence_deals: [{ id: DEAL, site_id: STUDIO.id, title: 'Website', stage: 'won', contact_id: CONTACT, expected_value_cents: 0, converted_client_id: null, retainer: null, deleted_at: null, created_at: '2026-11-20T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...(o.deal || {}) }],
    presence_contacts: [{ id: CONTACT, site_id: STUDIO.id, name: 'Riley Park', email: o.noEmail ? null : 'riley@client.example', company: 'Park Bakery', deleted_at: null }],
    presence_identity: [{ site_id: STUDIO.id, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_proposals: o.proposals || [], presence_contracts: o.contracts || [], presence_estimates: o.estimates || [],
    presence_invoices: o.invoices || [], presence_deal_events: [], presence_plan_notices: [], presence_settings: o.settings || [], presence_customer_costs: [],
    presence_money_returns: o.returns || [],
    ...(o.tables || {}),
  });
  Object.assign(world, { stripe: [], mail: [], stripeFail: null, stripeAnswer: null });
}
const ITEMS = [{ label: 'Website', qty: 1, unit_cents: 300000 }];
const accepted = (over = {}) => ({ id: PA, site_id: STUDIO.id, deal_id: DEAL, title: 'Website', status: 'accepted', line_items: ITEMS, subtotal_cents: 300000, currency: 'usd', version: 1, sent_at: '2026-11-25T18:00:00Z', decided_at: '2026-11-26T18:00:00Z', deleted_at: null, created_at: '2026-11-25T18:00:00Z', ...over });
const depositPaid = (over = {}) => ({ id: INV, site_id: STUDIO.id, deal_id: DEAL, number: 12, title: 'Deposit', description: '', purpose: 'deposit', amount_cents: 150000, currency: 'usd', status: 'paid', paid_at: '2026-11-27T18:00:00Z', late_fee_cents: 0, refunded_cents: 0, dispute_status: null, payment_for: null, recurring_id: null, stripe_url: 'https://pay.example/old', first_sent_at: '2026-11-26T18:00:00Z', deleted_at: null, created_at: '2026-11-26T18:00:00Z', ...over });
const refundRow = (over = {}) => ({ id: crypto.randomUUID(), site_id: STUDIO.id, invoice_id: INV, deal_id: DEAL, kind: 'refund', applies_to: 'invoice', stripe_id: 're_' + crypto.randomUUID().replace(/-/g, ''), amount_cents: 150000, counted_cents: 150000, counted_at: '2026-12-03T19:00:00Z', status: 'succeeded', happened_at: '2026-12-03T19:00:00Z', closed_at: null, ...over });
const disputeRow = (over = {}) => refundRow({ kind: 'dispute', stripe_id: 'du_' + crypto.randomUUID().replace(/-/g, ''), status: 'open', counted_cents: 0, counted_at: null, ...over });

// ── the page's copy of the rule: crm.html's billedOnDeal and moneyBackWords, run as the page runs them ──
const fnSrc = (src, name) => {
  const i = src.indexOf(`\nfunction ${name}(`); if (i < 0) return '';
  let depth = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) { const ch = src[k]; if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return src.slice(i + 1, k + 1); }
  return '';
};
const crm = read('crm.html');
const pageSrc = ['billedGroupsOnDeal', 'billedOnDeal', 'moneyBackWords'].map((n) => fnSrc(crm, n)).join('\n');
const page = (deal, costs) => new Function('DEAL', 'COSTS', pageSrc + '\nreturn { billed: typeof billedOnDeal === "function" ? billedOnDeal() : null, words: typeof moneyBackWords === "function" ? moneyBackWords() : null };')(deal, costs);

// ═══ 343 · only money the studio kept counts as billed ═══
{
  const cases = [
    { n: 'a $1,500 deposit refunded in full: $3,000 left to bill (was $1,500)', inv: [depositPaid({ refunded_cents: 150000 })], ret: [refundRow()], left: 300000, back: 150000 },
    { n: 'part of it refunded, $500: $2,000 left (was $1,500)', inv: [depositPaid({ refunded_cents: 50000 })], ret: [refundRow({ amount_cents: 50000, counted_cents: 50000 })], left: 200000, back: 50000 },
    { n: 'given back by hand, $1,500: $3,000 left', inv: [depositPaid({ refunded_cents: 150000, paid_method: 'check' })], ret: [refundRow({ stripe_id: 'hand:x1', happened_at: '2026-12-03T12:00:00.000Z' })], left: 300000, back: 150000 },
    { n: 'a dispute that was lost: $3,000 left (was $1,500)', inv: [depositPaid({ dispute_status: 'lost' })], ret: [disputeRow({ status: 'lost', counted_cents: 150000, closed_at: '2026-12-05T19:00:00Z' })], left: 300000, back: 150000 },
    { n: 'a lost dispute whose row can’t be listed still comes off (the invoice says lost)', inv: [depositPaid({ dispute_status: 'lost' })], ret: [], left: 300000, back: 150000 },
    { n: 'a dispute still open counts as kept until it is decided: $1,500 left, $1,500 at stake', inv: [depositPaid({ dispute_status: 'open' })], ret: [disputeRow()], left: 150000, back: 0, stake: 150000 },
    { n: 'a $75 late fee refunded comes off the fee first: the job’s $1,500 is still kept', inv: [depositPaid({ amount_cents: 157500, late_fee_cents: 7500, refunded_cents: 7500 })], ret: [refundRow({ amount_cents: 7500, counted_cents: 7500 })], left: 150000, back: 0 },
    { n: 'a part payment refunded on its invoice: only what was kept counts', inv: [depositPaid({ amount_cents: 100000, refunded_cents: 50000 }), { id: INV2, site_id: STUDIO.id, deal_id: DEAL, amount_cents: 50000, status: 'paid', payment_for: INV, refunded_cents: 0 }], ret: [], left: 200000, back: 50000 },
    { n: 'an open invoice and nothing back: as before', inv: [depositPaid({ status: 'open', paid_at: null })], ret: [], left: 150000, back: 0 },
  ];
  for (const c of cases) {
    const l = B.leftToBill(300000, c.inv, c.ret);
    ok('343: ' + c.n, l.left_cents === c.left && (l.back_cents ?? -1) === c.back && (c.stake === undefined || l.at_stake_cents === c.stake), JSON.stringify(l));
    const p = page({ invoices: c.inv, returns: c.ret, studio_tz: 'America/Los_Angeles' }, { items: [] });
    ok('343: …and crm.html’s billedOnDeal says the same', p.billed === l.billed_cents, `page ${p.billed}, server ${l.billed_cents}`);
    const w = B.moneyBackWords ? B.moneyBackWords(c.inv, c.ret, 'America/Los_Angeles') : null;
    ok('343: …and both say the same words', !!w && JSON.stringify(p.words) === JSON.stringify(w), JSON.stringify({ page: p.words, server: w }));
  }
  // the costs that rode on an invoice: the page reads them from the costs list, the server from the costs table
  const withCost = [depositPaid({ amount_cents: 152000, refunded_cents: 152000 })];
  ok('343: a refund of an invoice that carried a $20 cost: the page and the server agree', page({ invoices: withCost, returns: [] }, { items: [{ invoice_id: INV, amount_cents: 2000 }] }).billed === B.leftToBill(300000, [{ ...withCost[0], cost_cents: 2000 }], []).billed_cents);
  const w = B.moneyBackWords ? B.moneyBackWords([depositPaid({ refunded_cents: 150000 })], [refundRow()], 'America/Los_Angeles') : [];
  ok('343: the form names it: “The $1,500 deposit #0012 was refunded on Dec 3, so it is left to bill again. If that refund was a discount, type a smaller amount.”', w.join(' ') === 'The $1,500 deposit #0012 was refunded on Dec 3, so it is left to bill again. If that refund was a discount, type a smaller amount.', JSON.stringify(w));
  const w2 = B.moneyBackWords ? B.moneyBackWords([depositPaid({ dispute_status: 'open' })], [disputeRow()], 'America/Los_Angeles') : [];
  ok('343: an open dispute is said: “A dispute on deposit #0012 is still open. If it is lost, $1,500 more will be left to bill.”', w2.join(' ') === 'A dispute on deposit #0012 is still open. If it is lost, $1,500 more will be left to bill.', JSON.stringify(w2));
  const w3 = B.moneyBackWords ? B.moneyBackWords([depositPaid({ refunded_cents: 150000 })], [refundRow({ happened_at: '2026-12-04T05:30:00Z' })], 'America/Los_Angeles') : [];
  ok('343: the day is the studio’s (a refund at 9:30 PM Pacific on Dec 3 reads Dec 3, not Dec 4)', /refunded on Dec 3,/.test(w3.join(' ')), JSON.stringify(w3));
}
{
  // the route: "+ Invoice" left blank on a $3,000 job whose $1,500 deposit was refunded in full
  seed({ proposals: [accepted()], invoices: [depositPaid({ refunded_cents: 150000 })], returns: [refundRow()] });
  let r = await quiet(async () => res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service' }), site, owner, DEAL, cors)));
  ok('343: blank “+ Invoice” first names the refund and sends nothing (was a $1,500 invoice, “Less deposit”)', r.status === 409 && r.body?.error === 'money_went_back' && r.body?.amount_cents === 300000 && /The \$1,500 deposit #0012 was refunded on Dec 3, so it is left to bill again\. If that refund was a discount, type a smaller amount\./.test(r.body?.message || '') && db.tables.presence_invoices.length === 1 && !world.mail.length, JSON.stringify(r.body));
  r = await quiet(async () => res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', money_back_seen: true }), site, owner, DEAL, cors)));
  const made = db.tables.presence_invoices.find((i) => i.id !== INV);
  ok('343: once named, it bills the whole $3,000 again, with no “Less deposit” line', r.status === 201 && made?.amount_cents === 300000 && !(made?.lines || []).some((l) => /^Less /.test(l.label)), JSON.stringify({ status: r.status, made }));
}
{
  // part of the deposit refunded: the "Less deposit" line takes off only what was kept
  seed({ proposals: [accepted()], invoices: [depositPaid({ refunded_cents: 50000 })], returns: [refundRow({ amount_cents: 50000, counted_cents: 50000 })] });
  const r = await quiet(async () => res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', money_back_seen: true }), site, owner, DEAL, cors)));
  const made = db.tables.presence_invoices.find((i) => i.id !== INV);
  const less = (made?.lines || []).find((l) => /^Less deposit #0012/.test(l.label));
  ok('343: $500 of the deposit refunded: $2,000 billed, “Less deposit #0012” is $1,000 (was $1,500 off a $1,500 bill)', r.status === 201 && made?.amount_cents === 200000 && less?.amount_cents === -100000 && made.lines.reduce((a, l) => a + l.amount_cents, 0) === 200000, JSON.stringify(made?.lines));
}
{
  // an open dispute: billed as kept, nothing asked
  seed({ proposals: [accepted()], invoices: [depositPaid({ dispute_status: 'open' })], returns: [disputeRow()] });
  const r = await quiet(async () => res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service' }), site, owner, DEAL, cors)));
  ok('343: a dispute still open: the balance is $1,500, sent without a question', r.status === 201 && db.tables.presence_invoices.find((i) => i.id !== INV)?.amount_cents === 150000, JSON.stringify(r.body));
}
{
  // a failed read of what came back stops the step
  seed({ proposals: [accepted()], invoices: [depositPaid({ refunded_cents: 150000 })], returns: [refundRow()] });
  db.failNext?.('presence_money_returns');
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => { const u = String(typeof input === 'string' ? input : input.url); if (/presence_money_returns/.test(u) && (init.method || 'GET') === 'GET') return jres(500, { message: 'down' }); return real(input, init); };
  const r = await quiet(async () => res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', money_back_seen: true }), site, owner, DEAL, cors)));
  globalThis.fetch = real;
  ok('343: when the refunds can’t be read, nothing is billed (never a guess)', r.status === 502 && db.tables.presence_invoices.length === 1, JSON.stringify(r.body));
}
{
  const page = read('crm.html'), pipe = read('pipeline.html') + '\n' + read('agreement-kit.js');   // round ten: the agreements and their helpers moved to agreement-kit.js, loaded before the page's script
  ok('343: the record’s “+ Invoice” form shows the words in its hint and says it named them', /const back=!dep&&!prop&&!est\?moneyBackWords\(\):\[\];/.test(page) && /\.\.\.back\]\.filter\(Boolean\)\.join\(' '\)/.test(page) && /body\.money_back_seen=true/.test(page));
  ok('343: both pages ask before billing money that went back since the form opened', /why==='money_went_back'/.test(page) && /why==='money_went_back'/.test(pipe));
}

{
  // 04 #11: the Inbox's Money in this week takes off what went back, as Home does
  const W = await import(`${P}/routes/workspace.ts`);
  const ago = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if ((init.method || 'GET').toUpperCase() !== 'GET') return jres(201, []);
    if (url.includes('presence_invoices') && url.includes('status=eq.paid')) return jres(200, [{ amount_cents: 50000, paid_at: ago(2) }]);
    if (url.includes('presence_money_returns')) return jres(200, [{ kind: 'refund', applies_to: 'invoice', amount_cents: 50000, counted_cents: 50000, counted_at: ago(1), status: 'succeeded' }]);
    return jres(200, []);
  };
  const r = await quiet(async () => (await (await W.handlePortalFeed('', { id: STUDIO.id, client_id: null }, { kind: 'operator', userId: 'op', email: 'ops@example.com' }, {})).json()).data);
  globalThis.fetch = real;
  ok('343 (04 #11): $500 paid Monday and refunded Tuesday reads $0 in the Inbox’s week, as on Home (was $500)', r?.money_week?.cents === 0 && r?.money_week?.count === 1 && r?.money_week?.back_cents === 50000, JSON.stringify(r?.money_week));
  ok('343 (04 #11): …and the row says so: “after $500 went back”', /after \$\{fmtW\(back\)\} went back/.test(read('inbox.html')));
}
{
  // L01 #4 and L12 #14: Home and Search show cents
  const { money } = await import(`${P}/agency/needs_you.ts`);
  ok('343 (L01 #4): Home says $49.50, $1,600.50 and $0.49 (was $50, $1,601 and $0), and $1,600 stays $1,600', money(4950) === '$49.50' && money(160050) === '$1,600.50' && money(49) === '$0.49' && money(160000) === '$1,600', [money(4950), money(160050), money(49), money(160000)].join(' '));
  const crmSrc = read('supabase/functions/presence/routes/crm.ts');
  ok('343 (L12 #14): Search names an invoice’s amount with its cents (was rounded to whole dollars)', /— \$\{usdCents\(v\.amount_cents\)\}/.test(crmSrc) && !/Math\.round\(\(Number\(v\.amount_cents\) \|\| 0\) \/ 100\)/.test(crmSrc));
}
{
  // L07 #14: Ask a question adds up every invoice, not the first 40
  const A = await import(`${P}/lib/portal_ask.ts`);
  const invs = Array.from({ length: 45 }, (_, n) => ({ number: '#' + String(n + 1).padStart(4, '0'), name: 'Monthly', amount: 100, status: 'open', due_date: '2027-01-10' }));
  const f = A.factsFrom({ todayYmd: '2026-12-13', tzo: 480, studio: 'Test Studio', off: [], projects: [], bundles: {}, billing: { invoices: invs, retainers: [] }, documents: null, reports: null });
  const text = A.factsText(f);
  ok('343 (L07 #14): 45 open invoices of $100: “In all you owe $4,500.00 on 45 invoices” (was $4,000.00 on 40)', /In all you owe \$4,500\.00 on 45 invoices\./.test(text) && /INVOICES \(40 of 45 listed\)/.test(text), (text.match(/In all you owe[^\n]*/) || [''])[0] + ' | ' + (text.match(/INVOICES[^\n]*/) || [''])[0]);
}

// ═══ 344 · deposits: a reconnect, a failed read, a second try, a confirmation that threw ═══
{
  Deno.env.set('STRIPE_CONNECT_WEBHOOK_SECRET', 'whsec_test_connect_r9');
  const D = await import(`${P}/commerce/deposits.ts`);
  const ACCT = 'acct_KeptAccount0001';
  const acctRow = (over = {}) => ({ site_id: STUDIO.id, account_id: ACCT, livemode: false, charges_enabled: true, details_submitted: true, payouts_enabled: true, business_name: 'Park Bakery', disabled_reason: '', started_by: 'owner@studio.example', started_at: '2026-11-01T18:00:00Z', checked_at: '2026-11-01T18:00:00Z', disconnected_at: null, ...over });
  // L02 #14a: Connect again after Disconnect
  seed({ tables: { presence_stripe_accounts: [acctRow({ disconnected_at: '2026-12-01T18:00:00Z' })] } });
  world.stripeAnswer = (method, path) => method === 'POST' && path === 'accounts' ? jres(200, { id: 'acct_SecondAccount02' }) : method === 'POST' && path === 'account_links' ? jres(200, { url: 'https://connect.stripe.com/setup/e/fake_r9' }) : null;
  const r = await quiet(() => D.startConnect(STUDIO.id, 'owner@studio.example', { returnUrl: 'https://app.example/back', refreshUrl: 'https://app.example/again' }));
  const row = db.tables.presence_stripe_accounts[0];
  ok('344 (L02 #14a): Connect after Disconnect brings the kept account back: no second Stripe account (was a new one)', r.ok === true && !world.stripe.some((c) => c.method === 'POST' && c.path === 'accounts') && row.account_id === ACCT && row.disconnected_at === null, JSON.stringify({ r, row, calls: world.stripe.map((c) => c.method + ' ' + c.path) }));
  // …and one Stripe won't let the platform reach any more is replaced
  seed({ tables: { presence_stripe_accounts: [acctRow({ disconnected_at: '2026-12-01T18:00:00Z' })] } });
  let n = 0;
  world.stripeAnswer = (method, path) => method === 'POST' && path === 'accounts' ? jres(200, { id: 'acct_SecondAccount02' }) : method === 'POST' && path === 'account_links' ? (n++ ? jres(200, { url: 'https://connect.stripe.com/setup/e/fake_r9b' }) : jres(403, { error: { type: 'invalid_request_error', code: 'account_invalid', message: 'no access' } })) : null;
  const r2 = await quiet(() => D.startConnect(STUDIO.id, 'owner@studio.example', { returnUrl: 'https://app.example/back', refreshUrl: 'https://app.example/again' }));
  ok('344 (L02 #14a): an account the business took the platform’s access from is replaced by a new one', r2.ok === true && db.tables.presence_stripe_accounts[0].account_id === 'acct_SecondAccount02', JSON.stringify({ r2, row: db.tables.presence_stripe_accounts[0] }));
  // L02 #14b: a failed read of the account row
  seed({ tables: { presence_stripe_accounts: [acctRow()] } });
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => { const u = String(typeof input === 'string' ? input : input.url); if (/presence_stripe_accounts/.test(u)) return jres(503, { message: 'timeout' }); return real(input, init); };
  const st = await quiet(() => D.depositsState(STUDIO.id));
  let threw = false; try { await quiet(() => D.depositFor(STUDIO.id, { deposit_cents: 5000 })); } catch { threw = true; }
  globalThis.fetch = real;
  ok('344 (L02 #14b): a failed read is not “needs a database update” (was needs_update)', st.on === false && st.why === 'read_failed' && !/database update/.test(D.DEPOSITS_SAY[st.why] || ''), JSON.stringify(st));
  ok('344 (L02 #14b): …and a booking made then is refused, never booked without its deposit (was booked with none)', threw && /depositFor\(siteId, type\)\.catch\(\(\) => 'unread' as const\)\]\);\s*if \(dep === 'unread'\) \{\s*return json\(\{ error: 'deposit_unavailable', message: 'We couldn’t check the deposit for this booking just now, so nothing is booked/.test(read('supabase/functions/presence/routes/booking.ts')));
  // L03 #12: a second try gets the same page, and the key carries the minute
  seed({});
  const APPT = '66666666-6666-4666-8666-666666666666';
  const held = { id: APPT, site_id: STUDIO.id, status: 'held', deposit_cents: 5000, deposit_account: ACCT, deposit_session: 'cs_test_KeptPage0000000001', deposit_url: 'https://checkout.stripe.com/c/pay/kept', hold_until: new Date(Date.now() + 20 * 60_000).toISOString() };
  const again = await quiet(() => D.openDepositPage(held, { service: 'Cut', when: 'Tue 10 AM', email: 'riley@client.example' }));
  ok('344 (L03 #12): a booking whose page is still open gets that page again, and Stripe isn’t asked twice', again.ok === true && again.url === held.deposit_url && !world.stripe.length, JSON.stringify({ again, calls: world.stripe }));
  db.tables.presence_appointments = [{ ...held, deposit_session: null, deposit_url: null }];
  world.stripeAnswer = (method, path) => method === 'POST' && path === 'checkout/sessions' ? jres(200, { id: 'cs_test_NewPage00000000001', url: 'https://checkout.stripe.com/c/pay/new', expires_at: Math.floor(Date.now() / 1000) + 1860 }) : null;
  await quiet(() => D.openDepositPage({ ...held, deposit_session: null, deposit_url: null }, { service: 'Cut', when: 'Tue 10 AM', email: 'riley@client.example' }));
  const call = world.stripe.find((c) => c.path === 'checkout/sessions');
  const exp = Number(new URLSearchParams(call?.body || '').get('expires_at'));
  ok('344 (L03 #12): the page closes on a whole minute and its key names that minute (was the same key with a new time each second)', !!call && exp % 60 === 0 && call.key === `deposit-${APPT}-${exp / 60}`, JSON.stringify(call && { key: call.key, exp }));
  // L02 #19g: a confirmation that throws is tried again
  const paid = { id: APPT, site_id: STUDIO.id, status: 'confirmed', type_name: 'Cut', deposit_state: 'paid', deposit_cents: 5000, deposit_account: ACCT, deposit_paid_at: new Date(Date.now() - 10 * 60_000).toISOString(), deposit_told_at: null, customer_email: 'riley@client.example' };
  db.tables.presence_appointments = [{ ...paid }];
  // the confirmation step throws (its daily-reply check can't tell the time): the seam the auto-reply rule has for tests
  const AR = await import(`${P}/lib/auto_reply.ts`);
  const nowWas = AR.autoReplyDeps.now;
  AR.autoReplyDeps.now = () => { throw new Error('clock down'); };
  const told1 = D.tellPaid ? await quiet(() => D.tellPaid({ ...paid })) : null;
  AR.autoReplyDeps.now = nowWas;
  ok('344 (L02 #19g): a confirmation that throws leaves the booking untold, for the sweep (was logged and never tried again)', told1 === false && db.tables.presence_appointments[0].deposit_told_at === null, JSON.stringify({ told1, row: db.tables.presence_appointments[0] }));
  const sweep = await quiet(() => D.runDepositHolds(20));
  ok('344 (L02 #19g): the sweep tells it, once', sweep.told === 1 && !!db.tables.presence_appointments[0].deposit_told_at && (await quiet(() => D.runDepositHolds(20))).told === 0, JSON.stringify({ sweep, row: db.tables.presence_appointments[0] }));
}

// ═══ 349 · payment plans and plans by the month ═══
{
  const L = await import(`${P}/lib/sales_lifecycle.ts`);
  const PS = await import(`${P}/lib/agreement_words.ts`);
  const li = L.normalizeLineItems([{ label: 'Hosting', qty: 1, unit_cents: 19.99 * 100 }]);
  ok('349 (L08 #14g): $19.99 sent as 1998.9999 is kept as $19.99 (was cut to $19.98)', li.ok && li.items[0].unit_cents === 1999, JSON.stringify(li));
  ok('349 (L08 #14g): a fixed discount is rounded to the cent too', L.normalizeDiscount({ mode: 'fixed', value: 1999.6 })?.value === 2000);
  const half = L.buildPaymentSchedule(123455, [{ percent: 50 }, { percent: 50 }]);
  ok('349 (L08 #13): 50% + 50% of $1,234.55 is taken, the last part the rest (was “don’t add up”)', half.ok && half.stages.map((s) => s.amount_cents).join('+') === '61728+61727', JSON.stringify(half));
  const thirds = L.buildPaymentSchedule(10001, [{ percent: 33.33 }, { percent: 33.33 }, { percent: 33.34 }]);
  ok('349 (L08 #13): 33.33 / 33.33 / 33.34 of $100.01 is taken too', thirds.ok && thirds.stages.reduce((a, s) => a + s.amount_cents, 0) === 10001, JSON.stringify(thirds));
  ok('349 (L08 #13): percents that don’t add to 100 are still refused', !L.buildPaymentSchedule(10000, [{ percent: 40 }, { percent: 40 }]).ok);
  // the agreement made from a plan-only proposal
  const H = PS.HALF_PASSAGES;
  const draft = ['Project fee:    {{deal_value}} (flat)', H.cover, '', 'Project fee                                     $0', H.table, '', H.fee, '', H.terms].join('\n');
  const only = PS.planIntoAgreement ? PS.planIntoAgreement(draft, { label: 'care plan', cents: 15000, every: 'month' }, 0).text : draft;
  ok('349 (04 #2): a plan-only agreement names $150 a month and promises no deposit (was “[project fee]” and “50% deposit”)', /Plan: {11}\$150 a month \(care plan\)/.test(only) && /There is no one-time project fee and no deposit\. The care plan is \$150 a month/.test(only) && !PS.HALF_AND_HALF_RE.test(only) && !/\{\{deal_value\}\}|\$0$/m.test(only), only);
  const both = PS.planIntoAgreement ? PS.planIntoAgreement(draft, { label: 'care plan', cents: 15000, every: 'month' }, 50000).text : draft;
  ok('349 (04 #2): $500 then $150 a month: the fee clause and the cover say the plan after the one-time fee', /\{\{deal_value\}\} \(flat\), then \$150 a month/.test(both) && /balance is received\. Then the care plan is \$150 a month, paid each month from when it starts\./.test(both), both);
  // the deal page drafts the same words
  const pipe = read('pipeline.html') + '\n' + read('agreement-kit.js');   // round ten: the agreements and their helpers moved to agreement-kit.js, loaded before the page's script
  const grab = (name) => fnSrc(pipe, name);
  const halfSrc = (pipe.match(/\nconst HALF_PASSAGES=\{[^\n]*\};/) || [''])[0], moneySrc = (pipe.match(/\nconst docMoney=[^\n]*;/) || [''])[0];
  const pagePlan = grab('planIntoAgreement') ? new Function(halfSrc + moneySrc + '\n' + grab('planIntoAgreement') + '\nreturn planIntoAgreement;')() : null;
  ok('349 (04 #2): the deal page’s agreement says the same, word for word', !!pagePlan && pagePlan(draft, { label: 'care plan', cents: 15000, every: 'month' }, 0).text === only && pagePlan(draft, { label: 'care plan', cents: 15000, every: 'month' }, 50000).text === both);
  ok('349 (04 #2): …and it runs on the agreement drafted from their proposal', /const withParts=\(raw\)=>planIntoAgreement\(CON_PLAN\?partsIntoAgreement\(raw,CON_PLAN\.parts,CON_PLAN\.total\)\.text:raw,CON_RECUR,CON_ONCE\)\.text;/.test(pipe));
  // the accept tells the studio to set up the retainer
  ok('349 (04 #2): the accept’s line says to set up the retainer (was only “Prepare the agreement”)', !!S.planWords && /set up the retainer/i.test(S.planWords({ one_time_cents: 0, plan: { cents: 15000, every: 'month' } })) && /\$500, then \$150 a month/.test(S.planWords({ one_time_cents: 50000, plan: { cents: 15000, every: 'month' } })) && S.planWords({ one_time_cents: 50000, plan: null }) === '');
}
{
  // the retainer starts from the plan they accepted
  const planOnly = accepted({ line_items: [{ __meta__: { recurring: { label: 'Care plan', cents: 15000, every: 'month' } } }], subtotal_cents: 0 });
  seed({ proposals: [planOnly] });
  const r = await quiet(async () => res(await S.handleSalesRetainer(req('POST', `/sales/deals/${DEAL}/retainer`, {}), site, owner, DEAL, cors)));
  const ret = db.tables.presence_deals[0].retainer || {};
  ok('349 (04 #2): “Start retainer” left blank takes the accepted $150 a month (was refused)', r.status === 201 && ret.amount_cents === 15000 && ret.interval === 'month', JSON.stringify({ status: r.status, body: r.body, ret }));
}
{
  // sales item 371: a second plan agreed adds to the first, and a revision's old version is left out
  const plan = (id, cents, more = {}) => accepted({ id, line_items: [{ __meta__: { recurring: { label: 'Care plan', cents, every: 'month' }, ...more } }], subtotal_cents: 0 });
  seed({ proposals: [plan('a1000000-0000-4000-8000-000000000001', 15000), plan('a1000000-0000-4000-8000-000000000002', 5000), plan('a1000000-0000-4000-8000-000000000003', 99900, { superseded_by: 'a1000000-0000-4000-8000-000000000001' })] });
  const r = await quiet(async () => res(await S.handleSalesRetainer(req('POST', `/sales/deals/${DEAL}/retainer`, {}), site, owner, DEAL, cors)));
  const ret = db.tables.presence_deals[0].retainer || {};
  ok('371: “Start retainer” left blank takes both plans agreed, $200 a month (was the newest alone)', r.status === 201 && ret.amount_cents === 20000 && ret.interval === 'month', JSON.stringify({ status: r.status, ret }));
}
{
  // sales item 371: a payment plan with an emptied total plans every proposal agreed
  seed({ proposals: [accepted(), accepted({ id: 'a1000000-0000-4000-8000-000000000009', line_items: [{ label: 'Extra page', qty: 1, unit_cents: 50000 }], subtotal_cents: 50000, decided_at: '2026-11-28T18:00:00Z' })] });
  const r = await quiet(async () => res(await S.handleSalesSchedule(req('POST', `/sales/deals/${DEAL}/schedule`, { total_cents: null, stages: [{ percent: 50 }, { label: 'Balance' }] }), site, owner, DEAL, cors)));
  ok('371: an emptied total plans both accepted proposals, $3,500 (was the newest, $500)', r.status >= 200 && r.status < 300 && db.tables.presence_invoices.reduce((a, i) => a + i.amount_cents, 0) === 350000, JSON.stringify({ status: r.status, body: r.body }));
}
{
  // 339 (L15 #7): a retainer link that can't be kept on the deal is switched off, never emailed
  seed({});
  const real = globalThis.fetch; let patches = 0;
  globalThis.fetch = async (input, init = {}) => { const u = String(typeof input === 'string' ? input : input.url); if (/presence_deals/.test(u) && (init.method || 'GET') === 'PATCH' && ++patches === 2) return jres(500, { message: 'down' }); return real(input, init); };
  const r = await quiet(async () => res(await S.handleSalesRetainer(req('POST', `/sales/deals/${DEAL}/retainer`, { amount_cents: 20000, interval: 'month' }), site, owner, DEAL, cors)));
  globalThis.fetch = real;
  const off = world.stripe.some((c) => c.method === 'POST' && /^payment_links\/plink_/.test(c.path) && /active=false/.test(c.body));
  ok('339 (L15 #7): a link that didn’t save is switched off and not emailed (was emailed, then a second live link)', r.status === 502 && off && !world.mail.length && !db.tables.presence_deals[0].retainer, JSON.stringify({ status: r.status, body: r.body, off, mail: world.mail.length, ret: db.tables.presence_deals[0].retainer }));
}
{
  // L15 #19a: a payment plan with an emptied total uses the proposal's
  seed({ proposals: [accepted()] });
  const r = await quiet(async () => res(await S.handleSalesSchedule(req('POST', `/sales/deals/${DEAL}/schedule`, { total_cents: null, stages: [{ percent: 50 }, { label: 'Balance' }] }), site, owner, DEAL, cors)));
  ok('349 (L15 #19a): an emptied total plans the accepted $3,000 (was refused as $0)', r.status >= 200 && r.status < 300 && db.tables.presence_invoices.reduce((a, i) => a + i.amount_cents, 0) === 300000, JSON.stringify({ status: r.status, body: r.body }));
}
{
  // 04 #12: signing makes no later parts and says nothing
  const planned = accepted({ line_items: [...ITEMS, { __meta__: { schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] } }] });
  seed({ proposals: [planned], invoices: [depositPaid({ amount_cents: 120000, title: 'Deposit', status: 'open', paid_at: null })] });
  const made = await quiet(() => S.mintLaterParts(STUDIO.id, DEAL, '2026-12-13'));
  const line = db.tables.presence_plan_notices.find((n) => /^plannotmade:/.test(n.period));
  ok('349 (04 #12): a deposit that isn’t part 1: no parts made, and a Needs you line says so (was silent)', made === 0 && !!line && /later parts weren’t made/.test(line.headline) && /Make each of them with \+ Invoice on the deal/.test(line.body), JSON.stringify({ made, line }));
  seed({ proposals: [{ ...planned, created_at: '2026-12-01T18:00:00Z' }], invoices: [{ ...depositPaid(), id: INV2, number: 3, title: 'Part 2 of 2', purpose: 'service', amount_cents: 90000, created_at: '2026-10-01T18:00:00Z' }] });
  const made2 = await quiet(() => S.mintLaterParts(STUDIO.id, DEAL, '2026-12-13'));
  ok('349 (04 #12): an earlier job’s “Part 2 of 2” on the same deal doesn’t stop this plan’s parts (was none made)', made2 === 2, `made ${made2}`);
}

// ═══ 355 · a sent proposal's end date; the daily Stripe check's paid_ref ═══
{
  const draftP = accepted({ status: 'draft', decided_at: null, sent_at: null, expires_at: null });
  seed({ proposals: [draftP] });
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => { const u = String(typeof input === 'string' ? input : input.url); const body = String(init.body || ''); if (/presence_proposals/.test(u) && (init.method || 'GET') === 'PATCH' && /expires_at/.test(body) && !/"status"/.test(body)) return jres(500, { message: 'lost' }); return real(input, init); };
  const r = await quiet(async () => res(await S.handleSalesProposalSend(req('POST', `/sales/proposals/${PA}/send`, {}), site, owner, PA, cors)));
  await new Promise((ok2) => setTimeout(ok2, 20));
  globalThis.fetch = real;
  const row = db.tables.presence_proposals[0];
  const days = (Date.parse(row.expires_at || '') - Date.now()) / 86400000;
  ok('355: a sent proposal’s 30-day end date is written with the send, so it can’t be lost (was a second write nobody waited for)', r.status === 200 && row.status === 'sent' && days >= 30 && days < 31.1, JSON.stringify({ status: r.status, expires_at: row.expires_at }));
  ok('355 (23 #4b): the daily Stripe check writes paid_ref as text, never null into a NOT NULL column', /paid_ref: String\(pay\.id \|\| ''\) \}\)/.test(read('supabase/functions/presence/commerce/stripe_check.ts')) && !/paid_ref: String\(pay\.id \|\| ''\) \|\| null/.test(read('supabase/functions/presence/commerce/stripe_check.ts')));
}

// ═══ 342 · two presses, one result ═══
{
  // the rules migration 0601 adds, as the pretend database holds them
  UNIQUE.presence_recurring_invoices = [{ cols: ['deal_id', 'title', 'amount_cents', 'every'], where: (r) => (r.status === 'active' || r.status === 'paused') && !r.deleted_at }];
  UNIQUE.presence_invoices = [{ cols: ['site_id', 'mint_key'], where: (r) => !!r.mint_key && r.status !== 'void' && !r.deleted_at }];
  const readOr = (f) => { try { return read(f); } catch { return ''; } };   // on main these files aren't there yet
  const mig = readOr('supabase/migrations/0601_once_only_keys.sql');
  ok('342: migration 0601 holds one live recurring schedule per deal and one deposit per agreement', /create unique index if not exists presence_recurring_invoices_once_uq\s+on public\.presence_recurring_invoices \(deal_id, title, amount_cents, every\)\s+where status in \('active', 'paused'\) and deleted_at is null;/.test(mig) && /presence_invoices_mint_key_uq\s+on public\.presence_invoices \(site_id, mint_key\)/.test(mig) && /select public\.presence_ledger_note\(601, 'once_only_keys'\);/.test(readOr('docs/presence/APPLY-0601-prod.sql')));
  // L14 #15c: Start pressed twice at once
  const RI = await import(`${P}/routes/recurring_invoices.ts`);
  seed({ tables: { presence_recurring_invoices: [] } });
  const body = { title: 'Website care', amount_cents: 50000, every: 'month', first_on: '2027-01-10', times: '' };
  const both = await quiet(() => Promise.all([1, 2].map(async () => res(await RI.handleRecurringStart(req('POST', `/sales/deals/${DEAL}/recurring`, body), site, owner, DEAL, cors)))));
  const live = db.tables.presence_recurring_invoices.filter((x) => x.status === 'active' && !x.deleted_at);
  ok('342 (L14 #15c): Start pressed twice at once makes one recurring invoice, and the second press hears it exists (was a 502, or two)', live.length === 1 && both.some((r) => r.status === 201) && both.some((r) => r.status === 409 && r.body?.error === 'exists'), JSON.stringify(both.map((r) => [r.status, r.body?.error])));
  // 04 #14c: the agreement's deposit, asked for twice at once (Send and a quick Copy link)
  const CON = '88888888-8888-4888-8888-88888888888c';
  seed({ deal: { expected_value_cents: 300000 }, proposals: [accepted()], contracts: [{ id: CON, site_id: STUDIO.id, deal_id: DEAL, title: 'Agreement', body: 'A 50% deposit is due at signing.', terms: '', status: 'sent', content_hash: 'h', sent_at: '2026-12-10T18:00:00Z', deleted_at: null, created_at: '2026-12-09T18:00:00Z' }] });
  await quiet(() => Promise.all([1, 2].map(async () => S.handleSalesContractSend(req('POST', `/sales/contracts/${CON}/send`, {}), site, owner, CON, cors))));
  const deps = db.tables.presence_invoices.filter((i) => i.purpose === 'deposit' && i.status !== 'void');
  ok('342 (04 #14c): two sends of one agreement at the same moment make one deposit (was two)', deps.length === 1 && deps[0].mint_key === `agreement-deposit:${CON}`, JSON.stringify(deps.map((d) => [d.amount_cents, d.mint_key])));
  // L13 #14i: Revise pressed twice
  const ES = await import(`${P}/routes/estimates.ts`);
  const EST = '99999999-9999-4999-8999-999999999991';
  seed({ estimates: [{ id: EST, site_id: STUDIO.id, deal_id: DEAL, title: 'Logo', line_items: [{ label: 'Logo', qty: 1, unit_cents: 50000 }], subtotal_cents: 50000, currency: 'usd', terms: '', status: 'sent', version: 1, sent_at: '2026-12-01T18:00:00Z', deleted_at: null, created_at: '2026-12-01T18:00:00Z', updated_at: '2026-12-01T18:00:00.000Z' }] });
  const revs = await quiet(() => Promise.all([1, 2].map(async () => res(await ES.handleEstimateRevise(req('POST', `/sales/estimates/${EST}/revise`, {}), site, owner, EST, cors)))));
  const v2 = db.tables.presence_estimates.filter((e) => e.version === 2);
  ok('342 (L13 #14i): Revise pressed twice makes one version 2 (was two)', v2.length === 1 && revs.filter((r) => r.status === 201).length === 1, JSON.stringify(revs.map((r) => [r.status, r.body?.error])));
  // 22 #21g: Convert a prospect twice quickly
  const PR = await import(`${P}/routes/prospects.ts`);
  const PID = '99999999-9999-4999-8999-999999999992';
  seed({ tables: { presence_prospects: [{ id: PID, site_id: STUDIO.id, business_name: 'Cedar Barbers', phone: '555-0100', website: 'https://cedar.example', address: '1 Main St', industry: 'barber', site_health: 'ok', score: 50, status: 'Saved', search_query: 'barber', source: 'search', notes: '', deal_id: null, deleted_at: null, created_at: '2026-12-01T18:00:00Z', updated_at: '2026-12-01T18:00:00.000Z' }] } });
  const conv = await quiet(() => Promise.all([1, 2].map(async () => res(await PR.handleProspectConvert(req('POST', `/sales/prospects/${PID}/convert`, {}), site, owner, PID, cors)))));
  const deals = db.tables.presence_deals.filter((d) => d.title === 'Cedar Barbers');
  ok('342 (22 #21g): Convert pressed twice quickly makes one contact and one deal (was two of each)', deals.length === 1 && db.tables.presence_contacts.filter((c) => c.name === 'Cedar Barbers' && !c.deleted_at).length <= 1 && conv.some((r) => r.status === 409 && r.body?.error === 'busy'), JSON.stringify(conv.map((r) => [r.status, r.body?.error])));
  // L16 #19e: Add from a saved list, twice
  const TT = await import(`${P}/routes/todo_templates.ts`);
  const LIST = '99999999-9999-4999-8999-999999999993';
  seed({ tables: { presence_deal_tasks: [], presence_reserved: [] } });
  const { RESERVED_NAMES, writeReservedJson } = await import(`${P}/lib/reserved_store.ts`).catch(() => ({}));
  const { todoListFromTasks } = await import(`${P}/lib/todo_templates.ts`);
  const listRow = todoListFromTasks({ id: LIST, name: 'Launch', now: '2026-12-10T18:00:00Z', tasks: [{ title: 'Send the logo files', created_at: '2026-12-01T00:00:00Z' }, { title: 'Book the photo shoot', created_at: '2026-12-02T00:00:00Z' }] });
  let wrote = false;
  try { if (writeReservedJson) wrote = await quiet(() => writeReservedJson(STUDIO.id, RESERVED_NAMES.todoLists, [listRow], 'owner@studio.example')); } catch { wrote = false; }
  const apply = async () => res(await TT.handleDealTasksFromTemplate(req('POST', `/sales/deals/${DEAL}/tasks/from-template?today=2026-12-13`, { template_id: LIST }), site, owner, DEAL, cors));
  const a1 = wrote ? await quiet(apply) : null, a2 = wrote ? await quiet(apply) : null;
  ok('342 (L16 #19e): the same saved list added twice in a row adds it once (was twice)', wrote && a1.status === 201 && a2.status === 200 && a2.body?.data?.already === true && db.tables.presence_deal_tasks.length === 2, JSON.stringify({ wrote, a1: a1 && [a1.status, a1.body], a2: a2 && [a2.status, a2.body], n: db.tables.presence_deal_tasks.length }));
  // the rest, in the code: the free report unlock, an email from a record, the visit note, AI help's day, a pitch pack's step
  const unlock = read('supabase/functions/unlock-report/handler.ts'), visit = read('supabase/functions/presence/routes/visit_source.ts'), ai = read('supabase/functions/presence/routes/sales_ai.ts'), pack = read('supabase/functions/presence/routes/pitch_pack.ts'), pp = read('prospects-pack.js');
  ok('342 (L16 #15): the free report is unlocked first (a guarded write), then the lead is saved', /patchReturning\(`tool_reports\?id=eq\.\$\{enc\(reportId\)\}&unlocked=not\.is\.true&select=id`/.test(unlock) && unlock.indexOf('patchReturning(`tool_reports') < unlock.indexOf("insert('tool_leads'"));
  {
    const RE = await import(`${P}/routes/record_email.ts`);
    seed({ tables: { presence_sent_emails: [], presence_person_events: [] } });
    const send = async () => res(await RE.handleRecordEmail(req('POST', '/sales/email', { deal_id: DEAL, subject: 'Your launch date', body: 'Hi Riley, we go live on Monday.' }), site, owner, cors));
    const e1 = await quiet(send), e2 = await quiet(send);
    ok('342 (L14 #15g): the same email from a record pressed twice goes once; the second press hears it went (was two emails)', e1.status === 200 && e1.body?.data?.sent === true && e2.status === 200 && e2.body?.data?.again === true && world.mail.length === 1, JSON.stringify({ e1: [e1.status, e1.body?.error], e2: [e2.status, e2.body?.data], mails: world.mail.length }));
  }
  ok('342 (L16 #19f): the visit note is merged in the database, never written over the enquiry’s fields', /svc\('rpc\/presence_note_visit'/.test(visit) && /fields->>__visit=is\.null/.test(visit) && /create or replace function public\.presence_note_visit/.test(mig));
  ok('342 (L15 #19f): AI help holds its place in the day before the call', /subject: 'hold'/.test(ai) && /now > AI_DAY_LIMIT/.test(ai) && (ai.match(/principal, g\.hold\)/g) || []).length >= 4 && (ai.match(/await record\(/g) || []).length === (ai.match(/principal, g\.hold\)/g) || []).length);   // every press written down hands in the place it held
  ok('342 (L13 #10b, 27 #8a): a pitch pack’s step is claimed, and a closed box stops its build', /updated_at=eq\.\$\{encodeURIComponent\(String\(pack\.updated_at \|\| ''\)\)\}&select=id/.test(pack) && /busy: true/.test(pack) && /const id=PACK_ID,run=PACK_RUN,mine=\(\)=>run===PACK_RUN&&\$\('packDlg'\)\.open;/.test(pp));
}

// ═══ 369 · words and stage that don't fit the case (seen Dec 13 with a test client who has no email) ═══
{
  const token = (t, id) => S.signSalesToken({ t, id, site_id: STUDIO.id, exp: Math.floor(Date.now() / 1000) + 3600 }, S.linkSecret());
  const sentP = accepted({ status: 'sent', decided_at: null });
  seed({ proposals: [sentP], deal: { stage: 'proposal' }, noEmail: true });
  const r = await quiet(async () => res(await S.handleSalesProposalDecide(req('POST', `/sales/proposals/${PA}/decide`, { token: await token('proposal', PA), decision: 'accepted', name: 'Riley Park' }), PA, cors)));
  ok('369: accepting with no agreement written keeps the deal before Agreement out (was moved there, its tips saying “Check they’ve signed”)', r.status === 200 && db.tables.presence_deals[0].stage === 'proposal', JSON.stringify({ status: r.status, stage: db.tables.presence_deals[0].stage }));
  const CON = '88888888-8888-4888-8888-88888888888d';
  db.tables.presence_contracts.push({ id: CON, site_id: STUDIO.id, deal_id: DEAL, title: 'Agreement', body: 'The fee is paid when the work is done.', terms: '', status: 'draft', content_hash: 'h', deleted_at: null, created_at: new Date().toISOString() });
  const sent = await quiet(async () => res(await S.handleSalesContractSend(req('POST', `/sales/contracts/${CON}/send`, {}), site, owner, CON, cors)));
  ok('369: …and sending the agreement moves it to Agreement out', sent.status === 200 && db.tables.presence_deals[0].stage === 'contract', JSON.stringify({ status: sent.status, body: sent.body, stage: db.tables.presence_deals[0].stage }));
  const signPage = read('sign.html');
  ok('369: the proposal promises the agreement “right here” only when one is out (was always)', /\(o\.flow\?\(o\.agreementOut\?' Accepting opens the agreement to sign, right here\.':' Your studio then sends you the agreement to sign\.'\):''\)/.test(signPage) && /renderPageChoose\(p,\{steps,dep,flow:true,agreementOut:!!c,/.test(signPage));
  ok('369: after accepting, a client with no email on file hears the studio will send the link (was “You’ll get an email”)', /ASK&&ASK\.needs_email\?'They’ll send you the link to sign it when it’s ready; nothing to do now\.':'You’ll get an email when it’s ready to sign; nothing to do now\.'/.test(signPage));
  const SA = await import(`${P}/lib/sales_ai.ts`);
  const words = SA.parseProposalWords(JSON.stringify({ title: 'A new website', do: [{ title: 'We build it', text: 'We carry out the work in The project package.' }], when: [{ title: 'Week 1', text: 'We plan the pages.' }] }));
  ok('369: the AI first draft’s steps are the owner’s own, one person, and name no package (was “We carry out the work in The project package”)', words.do[0].text === 'I carry out the work.' && words.do[0].title === 'I build it' && words.when[0].text === 'I plan the pages.' && words.when[0].title === 'Week 1', JSON.stringify(words));
  ok('369: …and the AI is asked for that', /Write as the owner, one person: "I" and "my", never "we" or "our"/.test(read('supabase/functions/presence/lib/sales_ai.ts')));
}

// ═══ 338 · the Stripe webhook: a repeat in flight, an old id that matched nothing, a decline while a bank payment settles ═══
{
  const HOOK = 'whsec_test_r9_hook';
  Deno.env.set('STRIPE_WEBHOOK_SECRET', HOOK);
  Deno.env.set('STRIPE_EXPECT_LIVEMODE', 'false');
  UNIQUE.stripe_webhook_events = [['event_id']];
  let hook = null;
  { const realServe = Deno.serve; Deno.serve = (h) => { hook = h; return {}; }; await import('../../supabase/functions/stripe-webhook/index.ts'); Deno.serve = realServe; }
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const said = [];
  async function stripeEvent(type, object, id = `evt_r9_${Math.random().toString(36).slice(2)}`) {
    const raw = JSON.stringify({ id, object: 'event', api_version: '2026-05-27.dahlia', type, livemode: false, created: Math.floor(Date.now() / 1000), data: { object } });
    const t = Math.floor(Date.now() / 1000);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(HOOK), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${raw}`)));
    const l = console.log, w = console.warn, e = console.error;
    console.log = console.warn = console.error = (...a) => said.push(a.join(' '));
    try { return await hook(new Request('https://x/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body: raw })); } finally { console.log = l; console.warn = w; console.error = e; }
  }
  // 04 #14b, L16 old-c: a repeat of an event still being worked on
  seed({ tables: { stripe_webhook_events: [{ event_id: 'evt_r9_busy', type: 'payment_intent.succeeded', received_at: new Date().toISOString(), status: 'processing', livemode: false }], stripe_payments: [] } });
  const busy = await stripeEvent('payment_intent.succeeded', { id: 'pi_r9busy00000001', object: 'payment_intent', amount: 1000, amount_received: 1000, currency: 'usd', metadata: {} }, 'evt_r9_busy');
  ok('338 (04 #14b): a repeat of an event still being worked on is answered “try again”, not “ok”', busy.status === 409, `status ${busy.status}`);
  // L16 #19a: an old-style invoice id that matched nothing
  seed({ tables: { invoices: [], stripe_webhook_events: [], stripe_payments: [] } });
  said.length = 0;
  const ghost = '12345678-1234-4123-8123-123456789abc';
  const old = await stripeEvent('payment_intent.succeeded', { id: 'pi_r9ghost0000001', object: 'payment_intent', amount: 1000, amount_received: 1000, currency: 'usd', metadata: { invoice_id: ghost } });
  ok('338 (L16 #19a): an old-style invoice id that matched nothing is not logged as paid', old.status === 200 && !said.some((x) => x.includes(`invoice ${ghost} paid`)) && said.some((x) => x.includes(`no old-style invoice ${ghost}`)), said.filter((x) => x.includes(ghost)).join(' | '));
  // 04 #14a: a card declined in a second tab while the bank payment settles
  const PI = '55555555-5555-4555-8555-55555555555f';
  const openInv = { id: PI, site_id: STUDIO.id, deal_id: DEAL, number: 21, title: 'Balance', purpose: 'service', amount_cents: 150000, currency: 'usd', status: 'open', stripe_url: 'https://pay.example/bank', stripe_payment_link_id: 'plink_bank', link_gen: 0, processing_since: null, processing_ref: '', first_sent_at: '2026-12-01T18:00:00Z', deleted_at: null, created_at: '2026-12-01T18:00:00Z' };
  seed({ invoices: [openInv], tables: { stripe_webhook_events: [], stripe_payments: [] } });
  await stripeEvent('payment_intent.processing', { id: 'pi_r9bank00000001', object: 'payment_intent', amount: 150000, currency: 'usd', metadata: { presence_invoice_id: PI } });
  const afterProc = { ...db.tables.presence_invoices[0] };
  ok('338 (04 #14a): a bank payment that starts settling is remembered by its own id', !!afterProc.processing_since && afterProc.processing_ref === 'pi_r9bank00000001', JSON.stringify({ since: afterProc.processing_since, ref: afterProc.processing_ref }));
  world.mail.length = 0;
  const decl = await stripeEvent('payment_intent.payment_failed', { id: 'pi_r9card00000002', object: 'payment_intent', amount: 150000, currency: 'usd', metadata: { presence_invoice_id: PI }, last_payment_error: { message: 'Your card was declined.' } });
  const inv = db.tables.presence_invoices[0];
  ok('338 (04 #14a): a card declined in a second tab leaves the settling bank payment alone: link kept, no fresh link emailed (was read as a bounce)', decl.status === 200 && !!inv.processing_since && inv.stripe_url === 'https://pay.example/bank' && Number(inv.link_gen) === 0 && !world.mail.length, JSON.stringify({ status: decl.status, since: inv.processing_since, url: inv.stripe_url, gen: inv.link_gen, mail: world.mail.length }));
  const bounce = await stripeEvent('payment_intent.payment_failed', { id: 'pi_r9bank00000001', object: 'payment_intent', amount: 150000, currency: 'usd', metadata: { presence_invoice_id: PI }, last_payment_error: { message: 'The bank refused it.' } });
  ok('338 (04 #14a): …and the bank payment itself bouncing is still a bounce', bounce.status === 200 && !db.tables.presence_invoices[0].processing_since && db.tables.presence_invoices[0].stripe_url === null && Number(db.tables.presence_invoices[0].link_gen) === 1, JSON.stringify(db.tables.presence_invoices[0]));
}

// ═══ 340, the rest · a site in the Trash can't come back through the client door ═══
{
  const ag = read('supabase/functions/presence/agency/routes.ts');
  ok('340 (L02 #7): Home’s un-archive door moves a row between active and archived only; a Trash row is refused with words', /const onlyLive = 'status' in patch \? '&status=in\.\(active,archived\)' : '';/.test(ag) && /\$\{onlyLive\}&select=site_id,status,tags,owner_email,assigned,notes/.test(ag) && /error: 'in_trash', message: 'This site is in the Trash\. Restore it from the Trash on the Sites page\.'/.test(ag));
}

// ═══ 341, the rest · late fees: the amount without its lines, the same-morning reminder, the line in Change ═══
{
  const ICH = await import(`${P}/lib/invoice_changes.ts`);
  const LC = await import(`${P}/commerce/lifecycle.ts`);
  const inv = { status: 'open', processing_since: null, payment_for: null, title: 'Website', description: '', due_date: '2026-12-20', amount_cents: 150000, lines: [{ label: 'Design', qty: 1, amount_cents: 100000 }, { label: 'Build', qty: 1, amount_cents: 50000 }], stripe_url: 'https://pay.example/x', first_sent_at: '2026-12-01T18:00:00Z', late_fee_cents: 0 };
  const v = ICH.validateInvoiceEdit({ amount_cents: 90000 }, inv, 0, '2026-12-13');
  ok('341 (L06 #9): a new amount without its lines, on an invoice whose lines add up to the old one, is refused in words (was saved, lines for $1,500 under $900)', v.ok === false && /don’t add up to that amount/.test(v.message || ''), JSON.stringify(v));
  ok('341 (L06 #9): …lines and amount changed together still save', ICH.validateInvoiceEdit({ amount_cents: 90000, lines: [{ label: 'Design', qty: 1, amount_cents: 90000 }] }, inv, 0, '2026-12-13').ok === true);
  ok('341 (L03 #11): the fee’s own line says the studio’s day it was added', LC.feeAddedOn?.([{ label: 'Website', amount_cents: 1 }, { label: 'Late fee (added 2026-12-13)', amount_cents: 7500 }]) === '2026-12-13' && LC.feeAddedOn?.([{ label: 'Website' }]) === null);
  ok('341 (L03 #11): …and that day’s overdue reminder waits for the next, in every run (was only the run that added it)', /if \(.*feeAddedOn\(\(inv as \{ lines\?: unknown \}\)\.lines\) === local\.ymd\) feeToldToday\.add\(String\(inv\.id\)\);/.test(read('supabase/functions/presence/commerce/lifecycle.ts')));
  const ih = read('invoices.html'), ch = read('crm.html');
  ok('341 (04 opt5): Change leaves the late fee’s line out and sends it back as it was, on Invoices and on the record; the form says Waive takes it off', /EDITING\.feeLine=all&&fee>0\?/.test(ih) && /if\(EDITING\.feeLine\)body\.lines=body\.lines\.concat\(\[EDITING\.feeLine\]\);/.test(ih) && /Waive the late fee takes it off/.test(ih) && /const l=feeLine\?l0\.concat\(\[feeLine\]\):l0;/.test(ch) && /Waive the late fee takes it off/.test(ch));
}

// ═══ 362 · billing leftovers ═══
{
  const ES = await import(`${P}/commerce/entitlement_sync.ts`);
  const CAT = await import(`${P}/commerce/catalog.ts`);
  ok('362 (L02 #11): the billing check reads the database’s and Stripe’s way of writing one moment as the same (was “corrected” every run)', ES.sameMoment?.('2026-12-01T00:00:00+00:00', '2026-12-01T00:00:00.000Z') === true && ES.sameMoment?.('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z') === false && ES.sameMoment?.(null, '') === true && ES.sameMoment?.(null, '2026-12-01T00:00:00Z') === false && /if \(!sameMoment\(stored\.current_period_end, patch\.current_period_end\)\) diffs\.push\('current_period_end'\);/.test(read('supabase/functions/presence/commerce/entitlement_sync.ts')));
  const lat = CAT.evaluateChange('cms_only', 'business_os_only');
  ok('362 (L02 #19e): Website to Business tools is lateral, as the editions say, and waits for the renewal (was an upgrade, right away, prorated)', CAT.changeKind('cms_only', 'business_os_only') === 'lateral' && CAT.changeKind('business_os_only', 'cms_only') === 'lateral' && lat.timing === 'at_renewal' && CAT.changeKind('presence_monitor', 'presence') === 'upgrade', JSON.stringify(lat));
  {
    const C = await import(`${P}/routes/commerce.ts`);
    Deno.env.set('AGENCY_SITE_ID', STUDIO.id);
    seed({ tables: { presence_entitlements: [], clients: [] } });
    const ev = { type: 'checkout.session.completed', object: { id: 'cs_test_r9stray0001', mode: 'subscription', subscription: 'sub_r9stray0001', customer: 'cus_r9', metadata: { client_id: '22222222-2222-4222-8222-22222222222f', plan: 'presence' } } };
    const sync = await quiet(async () => res(await C.handleCommerce(new Request('https://fn.test/functions/v1/presence/commerce/billing-sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-commerce-secret': 'sync-secret-r9' }, body: JSON.stringify(ev) }), '/commerce/billing-sync', 'POST', owner, cors)));
    Deno.env.delete('AGENCY_SITE_ID');
    const stray = db.tables.presence_plan_notices.find((n) => n.period === 'straysub:sub_r9stray0001');
    ok('362 (L12 opt-c): a paid subscription checkout sets nothing up now that sign-up is closed (was a workspace and example data)', sync.status === 200 && sync.body?.data?.reason === 'signup_closed' && !db.tables.presence_entitlements.length && !(db.tables.presence_sites || []).some((x) => x.id !== STUDIO.id), JSON.stringify({ status: sync.status, body: sync.body }));
    ok('S4: …and it is raised on the studio’s Needs you, once per Stripe id, never only in a log', !!stray && stray.kind === 'invoice_void_paid' && stray.client_id === STUDIO.client_id && /nothing was set up/.test(stray.headline), JSON.stringify(stray));
  }
  // 04 #15: Send again after a failed pay link, with a cost riding on the invoice
  seed({ tables: { presence_customer_costs: [{ id: '66666666-6666-4666-8666-66666666667a', site_id: STUDIO.id, deal_id: DEAL, label: 'Stock photos', amount_cents: 2000, bill: true, invoice_id: null, spent_on: '2026-12-10', deleted_at: null, created_at: '2026-12-10T18:00:00Z' }] } });
  world.stripeFail = (method, path) => method === 'POST' && path === 'payment_links';
  const first = await quiet(async () => res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', amount_cents: 100000, title: 'Launch' }), site, owner, DEAL, cors)));
  world.stripeFail = null;
  const again = await quiet(async () => res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', amount_cents: 100000, title: 'Launch' }), site, owner, DEAL, cors)));
  const open = db.tables.presence_invoices.filter((i) => i.status === 'open');
  ok('362 (04 #15): Send again after a failed pay link finishes that same invoice with its cost (was “There’s already an open invoice for $1,020”)', first.body?.warning === 'link_failed' && /Press Send on it in the list/.test(first.body?.message || '') && again.status === 200 && open.length === 1 && open[0].amount_cents === 102000 && !!open[0].stripe_url, JSON.stringify({ first: first.body?.warning, again: [again.status, again.body?.error, again.body?.message], open: open.map((i) => [i.amount_cents, i.stripe_url]) }));
}

// ═══ 363 · the hand-over pack's invoice sheet ═══
{
  const HP = await import(`${P}/lib/handover_pack.ts`);
  const no = (n) => (Number(n) > 0 ? '#' + String(n).padStart(4, '0') : '');
  const rows = [
    { id: 'd1', title: 'Draft for later', amount_cents: 50000, status: 'open', due_date: null, paid_at: null, created_at: '2026-12-01T18:00:00Z', number: null, payment_for: null, stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null },
    { id: 's1', title: 'Website', amount_cents: 150000, status: 'paid', due_date: '2026-11-15', paid_at: '2026-11-05T02:00:00Z', created_at: '2026-10-30T18:00:00Z', number: 13, payment_for: null, stripe_url: 'https://pay.example/a', first_sent_at: '2026-11-02T03:30:00Z', link_gen: 1, processing_since: null, paid_method: 'check' },
  ];
  const csv = HP.invoicesCsv(rows, no, 'America/Los_Angeles');
  ok('363 (L06 #7): a draft the client was never sent is not on the sheet (was listed as Open)', csv.count === 1 && !/Draft for later/.test(csv.text), csv.text);
  ok('363 (L06 #7): “Sent” is the day it first went out, and days are the studio’s: sent 7:30 PM Pacific Nov 1 reads 2026-11-01, paid 6 PM Nov 4 reads 2026-11-04 (were the day the row was made, and a day late)', /#0013,Website,\$?1,?500(\.00)?,Paid,2026-11-01,2026-11-15,2026-11-04,check/.test(csv.text.replace(/"/g, '')), csv.text);
  ok('363: the pack reads first_sent_at and the studio’s zone for it', /select=id,site_id,title,amount_cents,status,due_date,paid_at,created_at,number,payment_for,paid_method,processing_since,first_sent_at,stripe_url,link_gen/.test(read('supabase/functions/presence/routes/handover_pack.ts')) && /invoicesCsv\(invQ\.rows, invoiceNo, invTz\)/.test(read('supabase/functions/presence/routes/handover_pack.ts')));
}

// ═══ the provision upsert clears lapsed_at only when the plan becomes active (coordinator, round nine) ═══
{
  const pv = read('supabase/functions/presence/commerce/provision.ts');
  ok('provision upsert: only a plan that is active again clears the lapse date (was any status but lapsed)', /if \(patch\.status === 'active'\) body\.lapsed_at = null;/.test(pv) && !/if \(patch\.status !== 'lapsed'\) body\.lapsed_at = null;/.test(pv));
}

// ═══ PR 704 review, M1 · a deposit older than the accepted proposal is never billed again as part 1 ═══
{
  const PB = '77777777-7777-4777-8777-77777777777b';
  const plan = [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }];
  const withPlan = (over = {}, meta = {}) => accepted({ line_items: [...ITEMS, { __meta__: { schedule: plan, ...meta } }], ...over });
  const oldDeposit = (made) => depositPaid({ created_at: made, paid_at: made });
  const parts1 = () => db.tables.presence_invoices.filter((i) => /^Part 1 of /.test(String(i.title || '')));
  // a revision: the deposit was asked for on the first version, the second was accepted later
  seed({ proposals: [withPlan({ id: PB, status: 'sent', created_at: '2026-11-25T18:00:00Z', decided_at: null }, { superseded_by: PA }), withPlan({ created_at: '2026-12-10T18:00:00Z', decided_at: '2026-12-11T18:00:00Z' }, { revised_from: PB })], invoices: [oldDeposit('2026-12-01T18:00:00Z')] });
  let made = await quiet(() => S.mintLaterParts(STUDIO.id, DEAL, '2026-12-13'));
  ok('M1: a revised plan signed after its paid deposit makes part 2 only, never a second part 1 (was both parts: $1,500 asked twice)', made === 1 && parts1().length === 0 && db.tables.presence_invoices.some((i) => /^Part 2 of 2/.test(String(i.title || '')) && i.amount_cents === 150000), JSON.stringify({ made, rows: db.tables.presence_invoices.map((i) => [i.title, i.amount_cents, i.status]) }));
  // one proposal, a deposit asked for before it, nobody else's: still this plan's part 1
  seed({ proposals: [withPlan({ created_at: '2026-12-10T18:00:00Z', decided_at: '2026-12-11T18:00:00Z' })], invoices: [oldDeposit('2026-12-01T18:00:00Z')] });
  made = await quiet(() => S.mintLaterParts(STUDIO.id, DEAL, '2026-12-13'));
  ok('M1: a deposit asked for before the proposal, claimed by no other work, is its part 1: part 2 only', made === 1 && parts1().length === 0, JSON.stringify({ made }));
  // new work: an earlier accepted proposal's deposit isn't this plan's
  seed({ proposals: [withPlan({ created_at: '2026-12-01T18:00:00Z', decided_at: '2026-12-02T18:00:00Z' }), accepted({ id: PB, created_at: '2026-10-01T18:00:00Z', decided_at: '2026-10-02T18:00:00Z' })], invoices: [oldDeposit('2026-10-03T18:00:00Z')] });
  made = await quiet(() => S.mintLaterParts(STUDIO.id, DEAL, '2026-12-13'));
  ok('M1: a second proposal for new work makes its own two parts; the earlier work’s deposit isn’t this plan’s', made === 2 && parts1().length === 1, JSON.stringify({ made, rows: db.tables.presence_invoices.map((i) => [i.title, i.amount_cents]) }));
  // unclear: another accepted proposal, but the deposit came before it was accepted
  seed({ proposals: [withPlan({ created_at: '2026-12-10T18:00:00Z', decided_at: '2026-12-11T18:00:00Z' }), accepted({ id: PB, created_at: '2026-11-20T18:00:00Z', decided_at: '2026-12-05T18:00:00Z' })], invoices: [oldDeposit('2026-12-01T18:00:00Z')] });
  made = await quiet(() => S.mintLaterParts(STUDIO.id, DEAL, '2026-12-13'));
  const told = db.tables.presence_plan_notices.find((n) => /^plannotmade:/.test(n.period));
  ok('M1: when it can’t be told whose deposit it is, nothing is made and the studio is told in plain words', made === 0 && db.tables.presence_invoices.length === 1 && !!told && /isn’t clear whether it was for this work or for earlier work/.test(told.body), JSON.stringify({ made, told }));
  // both could claim it: work A accepted, then B1 with its deposit, revised to B2 and accepted
  const PC = '77777777-7777-4777-8777-77777777777c';
  seed({ proposals: [accepted({ id: PC, created_at: '2026-10-01T18:00:00Z', decided_at: '2026-10-02T18:00:00Z' }), withPlan({ id: PB, status: 'sent', created_at: '2026-11-25T18:00:00Z', decided_at: null }, { superseded_by: PA }), withPlan({ created_at: '2026-12-10T18:00:00Z', decided_at: '2026-12-11T18:00:00Z' }, { revised_from: PB })], invoices: [oldDeposit('2026-12-01T18:00:00Z')] });
  made = await quiet(() => S.mintLaterParts(STUDIO.id, DEAL, '2026-12-13'));
  const told2 = db.tables.presence_plan_notices.find((n) => /^plannotmade:/.test(n.period));
  ok('M1: a revision with earlier accepted work beside it, either could own the deposit: nothing is made, the studio is told (was a second part 1)', made === 0 && parts1().length === 0 && db.tables.presence_invoices.length === 1 && !!told2 && /isn’t clear whether it was for this work or for earlier work/.test(told2.body), JSON.stringify({ made, rows: db.tables.presence_invoices.map((i) => [i.title, i.amount_cents]), told2 }));
}

// ═══ PR 704 review, S1 · a pitch pack's step is a lock, not only a same-instant guard ═══
{
  const PP = await import(`${P}/routes/pitch_pack.ts`);
  const PRO = '99999999-9999-4999-8999-999999999994', PACK = '99999999-9999-4999-8999-999999999995';
  const packRow = (pieces) => ({ id: PACK, site_id: STUDIO.id, prospect_id: PRO, token: 'a'.repeat(32), status: 'building', pieces, built_at: null, created_at: '2026-12-13T17:00:00Z', updated_at: '2026-12-13T17:59:00.000Z' });
  const pro = { id: PRO, site_id: STUDIO.id, business_name: 'Oak Diner', phone: '', website: null, address: '1 Main St, Burbank, CA', industry: 'diner', site_health: 'no_website', score: 40, status: 'Saved', search_query: 'diner', source: 'search', notes: '', deal_id: null, deleted_at: null, created_at: '2026-12-01T18:00:00Z', updated_at: '2026-12-01T18:00:00Z' };
  const build = async () => res(await PP.handleProspectPack(req('POST', `/sales/prospects/${PRO}/pack`, {}), site, owner, PRO, cors));
  seed({ tables: { presence_prospects: [pro], presence_pitch_packs: [packRow({ __step: new Date(Date.now() - 20_000).toISOString() })] } });
  const busy = await quiet(build);
  ok('S1: a second window pressing Build while a step is twenty seconds in waits, and runs nothing (was a claim of its own)', busy.status === 200 && busy.body?.data?.busy === true && !db.tables.presence_pitch_packs[0].pieces.you, JSON.stringify({ body: busy.body, pieces: db.tables.presence_pitch_packs[0].pieces }));
  seed({ tables: { presence_prospects: [pro], presence_pitch_packs: [packRow({ __step: new Date(Date.now() - 5 * 60_000).toISOString() })] } });
  const goes = await quiet(build);
  const after = db.tables.presence_pitch_packs[0].pieces;
  ok('S1: a step left by a worker that stopped goes stale, and the next press carries on; its save takes the stamp off', goes.status === 200 && !goes.body?.data?.busy && !!after.you && !('__step' in after), JSON.stringify({ body: goes.body, after }));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`\n════ MONEY ROUND NINE: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
