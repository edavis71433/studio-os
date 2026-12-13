// ── Money fixes from the Dec 13 2026 review, part 4: documents, late fees, statements, totals ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_docs_dec13_test.mjs
//
// Each block failed on main (6a7cfd84) and passes with the fix:
// 04 #1  a proposal or agreement the Documents page calls Replaced can't be accepted or signed
// 04 #4  taking the late fee off with Change clears the stored fee: the balance isn't billed the
//        fee again, and Waive can't take a second fee off
// 04 #3  the late fee email no longer says "As agreed" (the agreement agrees something else)
// 04 #5  a part payment on an invoice later voided is not a credit on the statement
// 04 #6  the Paid total takes money given back off the parts too
// 04 #8  a proposal priced only by the month carries its plan and first-year value to Documents
// (the late fee card and the Documents band are pages: tests/e2e/money-dec13.spec.ts)
// Stripe, the mail service and the database are fakes. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// the suite holds dates, so its clock stands at one moment (builder item 421): Sunday Dec 13 2026, 10 AM Pacific,
// moving on from there so the waits inside still pass
const restoreClock = pinClock('2026-12-13T18:00:00Z', { ticking: true });

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_dec13d');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-dec13');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const world = { stripe: [], mail: [] };
const fakeDb = globalThis.fetch;
let linkN = 0;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    world.stripe.push({ method, path });
    if (method === 'POST' && path === 'payment_links') { linkN++; return jres(200, { id: `plink_${linkN}`, url: `https://pay.example/${linkN}` }); }
    if (method === 'POST' && path === 'prices') return jres(200, { id: `price_${linkN + 1}` });
    if (path.startsWith('payment_links/')) return jres(200, { id: path.split('/')[1], active: false });
    return jres(200, { id: 'x' });
  }
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body || '{}')); world.mail.push({ to: String(b.to), subject: b.subject }); return jres(200, { id: 'm' }); }
  return fakeDb(input, init);
};

const P = '../../supabase/functions/presence';
const S = await import(`${P}/routes/sales.ts`);
const IC = await import(`${P}/routes/invoice_changes.ts`);
const { leftToBill } = await import(`${P}/lib/invoice_billing.ts`);
const { lateFeeEmailCopy } = await import(`${P}/commerce/lifecycle.ts`);
const { statementRows } = await import(`${P}/routes/statement.ts`);
const { moneyBuckets } = await import(`${P}/lib/money_state.ts`);
const { handleDocumentsList } = await import(`${P}/routes/documents_list.ts`);

const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const DEAL = '33333333-3333-4333-8333-333333333333';
const CONTACT = '44444444-4444-4444-8444-444444444444';
const INV = '55555555-5555-4555-8555-555555555555';
const PA = '77777777-7777-4777-8777-77777777777a', PB = '77777777-7777-4777-8777-77777777777b';
const CA = '88888888-8888-4888-8888-88888888888a', CB = '88888888-8888-4888-8888-88888888888b';
const site = { id: STUDIO.id, client_id: STUDIO.client_id, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333339', email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const cors = {};
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id }],
    presence_deals: [{ id: DEAL, site_id: STUDIO.id, title: 'Website', stage: 'proposal', contact_id: CONTACT, expected_value_cents: 0, converted_client_id: null, retainer: null, deleted_at: null, created_at: '2026-11-20T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }],
    presence_contacts: [{ id: CONTACT, site_id: STUDIO.id, name: 'Riley Park', email: 'riley@client.example', company: 'Park Bakery', deleted_at: null }],
    presence_identity: [{ site_id: STUDIO.id, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_proposals: o.proposals || [], presence_contracts: o.contracts || [], presence_estimates: [],
    presence_invoices: o.invoices || [], presence_deal_events: [], presence_plan_notices: [], presence_settings: [], presence_costs: [],
  });
  Object.assign(world, { stripe: [], mail: [] });
}
const token = (t, id) => S.signSalesToken({ t, id, site_id: STUDIO.id, exp: Math.floor(Date.now() / 1000) + 3600 }, S.linkSecret());
const ITEMS = [{ label: 'Website', qty: 1, unit_cents: 480000 }];
const proposal = (id, made, over = {}) => ({ id, site_id: STUDIO.id, deal_id: DEAL, title: 'Website', status: 'sent', line_items: ITEMS, subtotal_cents: 480000, currency: 'usd', version: 1, sent_at: made, deleted_at: null, created_at: made, ...over });

// ═══ 04 #1 · a Replaced proposal can't be accepted ═══
{
  seed({ proposals: [proposal(PA, '2026-12-01T18:00:00Z'), proposal(PB, '2026-12-05T18:00:00Z', { line_items: [{ label: 'Website, smaller', qty: 1, unit_cents: 360000 }] })] });
  let r = await quiet(async () => res(await S.handleSalesProposalDecide(req('POST', `/sales/proposals/${PA}/decide`, { token: await token('proposal', PA), decision: 'accepted', name: 'Riley Park' }), PA, cors)));
  ok('04 #1: the older proposal, from a tab still open, is refused once a newer one was sent (was accepted)', r.status === 409 && r.body?.error === 'replaced' && /newer proposal/.test(r.body?.message || '') && db.tables.presence_proposals.find((p) => p.id === PA).status === 'sent', JSON.stringify(r.body));
  r = await quiet(async () => res(await S.handleSalesProposalDecide(req('POST', `/sales/proposals/${PB}/decide`, { token: await token('proposal', PB), decision: 'accepted', name: 'Riley Park' }), PB, cors)));
  ok('04 #1: the newer one is accepted as before', r.status === 200 && db.tables.presence_proposals.find((p) => p.id === PB).status === 'accepted', JSON.stringify(r.body));
}
{
  // sales item 320: a proposal sent AFTER one was accepted is new work, and stays answerable
  seed({ proposals: [proposal(PA, '2026-12-01T18:00:00Z', { status: 'accepted', decided_at: '2026-12-02T18:00:00Z' }), proposal(PB, '2026-12-05T18:00:00Z')] });
  const r = await quiet(async () => res(await S.handleSalesProposalDecide(req('POST', `/sales/proposals/${PB}/decide`, { token: await token('proposal', PB), decision: 'accepted', name: 'Riley Park' }), PB, cors)));
  ok('04 #1: new work sent after an accepted proposal can still be accepted', r.status === 200, JSON.stringify(r.body));
}

// ═══ 04 #1 · a Replaced agreement can't be signed ═══
const BODY = 'This agreement is between Test Studio and Park Bakery.';
const contract = (id, made, over = {}) => ({ id, site_id: STUDIO.id, deal_id: DEAL, title: 'Agreement', body: BODY, terms: '', status: 'sent', content_hash: 'h-' + id, sent_at: made, deleted_at: null, created_at: made, ...over });
async function sign(id) {
  return await quiet(async () => res(await S.handleSalesContractSign(req('POST', `/sales/contracts/${id}/sign`, { token: await token('contract', id), presented_hash: 'h-' + id, signer_name: 'Riley Park', signer_email: 'riley@client.example' }), id, cors)));
}
{
  seed({ contracts: [contract(CA, '2026-12-01T18:00:00Z'), contract(CB, '2026-12-05T18:00:00Z')] });
  const r = await sign(CA);
  ok('04 #1: the older agreement is refused once a newer one was sent (was signed)', r.status === 409 && r.body?.error === 'replaced' && /newer agreement/.test(r.body?.message || '') && db.tables.presence_contracts.find((c) => c.id === CA).status === 'sent', JSON.stringify(r.body));
}
{
  seed({ contracts: [contract(CA, '2026-12-01T18:00:00Z'), contract(CB, '2026-12-05T18:00:00Z', { status: 'signed', signed_at: '2026-12-06T18:00:00Z' })] });
  const r = await sign(CA);
  ok('04 #1: the newer agreement already signed, the older one can’t be signed as well (was two signed at two prices)', r.status === 409 && r.body?.error === 'replaced' && /already signed/.test(r.body?.message || ''), JSON.stringify(r.body));
}
{
  // sales item 330: an agreement signed for earlier work doesn't stop the new work's own agreement
  seed({ contracts: [contract(CB, '2026-10-01T18:00:00Z', { status: 'signed', signed_at: '2026-10-02T18:00:00Z' }), contract(CA, '2026-12-01T18:00:00Z')] });
  const r = await sign(CA);
  ok('04 #1: a new agreement made after the old one was signed (new work) still signs', r.status === 200 && db.tables.presence_contracts.find((c) => c.id === CA).status === 'signed', JSON.stringify(r.body));
}

// ═══ 04 #4 · Change takes the late fee off for good ═══
const deposit = (over = {}) => ({ id: INV, site_id: STUDIO.id, deal_id: DEAL, number: 7, title: 'Deposit', description: '', purpose: 'deposit', amount_cents: 157500, currency: 'usd', status: 'open', late_fee_cents: 7500, late_fee_waived_at: null, client_says_paid: null, said_paid_refused: 0,
  lines: [{ label: 'Deposit', qty: 1, amount_cents: 150000 }, { label: 'Late fee (added 2026-12-01)', qty: 1, amount_cents: 7500 }], stripe_url: 'https://pay.example/old', stripe_payment_link_id: 'plink_old', link_gen: 0, first_sent_at: '2026-11-10T18:00:00Z', processing_since: null, due_date: '2026-11-20', payment_for: null, send_on_due: false, deleted_at: null, created_at: '2026-11-10T18:00:00Z', ...over });
{
  seed({ invoices: [deposit()] });
  const r = await quiet(async () => res(await IC.handleInvoiceEdit(req('PATCH', `/sales/invoices/${INV}?today=2026-12-13`, { amount_cents: 150000, lines: [{ label: 'Deposit', qty: 1, amount_cents: 150000 }] }), site, owner, INV, cors)));
  const inv = db.tables.presence_invoices[0];
  ok('04 #4: Change takes the Late fee line off: the invoice is $1,500', r.status === 200 && inv.amount_cents === 150000, JSON.stringify(r.body));
  ok('04 #4: …and the stored fee goes with it, waived as Waive would (was left at $75)', inv.late_fee_cents === 0 && !!inv.late_fee_waived_at, JSON.stringify({ fee: inv.late_fee_cents, waived: inv.late_fee_waived_at }));
  ok('04 #4: so a $3,000 job’s balance is $1,500, not $1,575', leftToBill(300000, [inv]).left_cents === 150000, JSON.stringify(leftToBill(300000, [inv])));
  const w = await quiet(async () => res(await IC.handleInvoiceWaiveLateFee(req('POST', `/sales/invoices/${INV}/waive-late-fee`, {}), site, owner, INV, cors)));
  ok('04 #4: and Waive can’t take a second $75 off (was down to $1,425)', db.tables.presence_invoices[0].amount_cents === 150000, JSON.stringify({ status: w.status, body: w.body, amount: db.tables.presence_invoices[0].amount_cents }));
}
{
  // the fee line changed, not taken off: the stored fee follows it
  seed({ invoices: [deposit()] });
  await quiet(async () => IC.handleInvoiceEdit(req('PATCH', `/sales/invoices/${INV}?today=2026-12-13`, { amount_cents: 155000, lines: [{ label: 'Deposit', qty: 1, amount_cents: 150000 }, { label: 'Late fee (added 2026-12-01)', qty: 1, amount_cents: 5000 }] }), site, owner, INV, cors));
  ok('04 #4: a late fee lowered to $50 in Change is kept as $50 (Waive then takes $50, not $75)', db.tables.presence_invoices[0].late_fee_cents === 5000 && !db.tables.presence_invoices[0].late_fee_waived_at, JSON.stringify(db.tables.presence_invoices[0]));
}

// ═══ 04 #3 · the late fee email's words ═══
{
  const m = lateFeeEmailCopy({ first: 'Riley', what: 'invoice', no: '#0012', title: 'Balance', dueLabel: 'December 1', feeCents: 7500, wasCents: 150000, nowCents: 157500, studio: 'Test Studio' });
  ok('04 #3: the email no longer claims "As agreed with Test Studio" (the agreement names 1.5% after 30 days, or there is none)', !/As agreed/i.test(m.html) && /A late fee of <strong>\$75\.00<\/strong> was added today/.test(m.html), m.html);
}

// ═══ 04 #5 · a voided invoice's part payment on the statement ═══
{
  const inv = [
    { id: 'v1', number: 12, status: 'void', amount_cents: 60000, created_at: '2026-11-01T10:00:00Z', first_sent_at: '2026-11-01T10:00:00Z', link_gen: 1 },
    { id: 'vp', status: 'paid', amount_cents: 40000, payment_for: 'v1', paid_method: 'check', paid_at: '2026-11-05T12:00:00Z', created_at: '2026-11-05T12:00:00Z', link_gen: 0 },
    { id: 'o1', number: 13, status: 'open', amount_cents: 100000, created_at: '2026-12-01T10:00:00Z', first_sent_at: '2026-12-01T10:00:00Z', stripe_url: 'x', link_gen: 0, not_sent: false },
  ];
  const st = statementRows({ invoices: inv, charges: [], returned: [] }, { from: '2026-11-01', to: '2026-12-13' });
  ok('04 #5: $400 paid toward a $1,000 invoice whose rest was voided is not a credit: they owe $1,000 now (was $600)', st.owed_now === 100000, `owed now ${st.owed_now}`);
  ok('04 #5: …the voided invoice reads billed for exactly the part paid, so it ends at zero', st.lines.some((l) => /the part paid/.test(l.what) && l.owed === '$400.00') && !st.lines.some((l) => /^-|−/.test(l.balance)), JSON.stringify(st.lines));
}

// ═══ 04 #6 · the Paid total after money given back on an invoice paid in parts ═══
{
  const main = { id: 'i1', status: 'paid', amount_cents: 60000, paid_method: 'check', refunded_cents: 80000, parts_cents: 40000, paid_at: '2026-12-02T12:00:00Z' };
  const part = { id: 'p1', status: 'paid', amount_cents: 40000, payment_for: 'i1', paid_method: 'check', paid_at: '2026-12-01T12:00:00Z' };
  ok('04 #6: $1,000 paid as $400 then $600, $800 given back: Paid is $200 (was $400)', moneyBuckets([main, part], '2026-12-13').paid.cents === 20000, JSON.stringify(moneyBuckets([main, part], '2026-12-13').paid));
  ok('04 #6: all of it given back: Paid is $0 (was $400)', moneyBuckets([{ ...main, refunded_cents: 100000 }, part], '2026-12-13').paid.cents === 0);
  ok('04 #6: the portal’s list, with the parts nested and not beside it, is as before', moneyBuckets([main], '2026-12-13').paid.cents === 0 && moneyBuckets([{ ...main, refunded_cents: 0 }], '2026-12-13').paid.cents === 60000);
}

// ═══ 04 #8 · a monthly-only proposal on Documents ═══
{
  const monthly = proposal(PA, '2026-12-01T18:00:00Z', { line_items: [{ __meta__: { recurring: { label: 'Care plan', cents: 15000, every: 'month' } } }], subtotal_cents: 0 });
  seed({ proposals: [monthly] });
  const r = await quiet(async () => res(await handleDocumentsList(req('GET', '/sales/documents'), site, cors)));
  const row = (r.body?.data?.items || []).find((d) => d.id === PA);
  ok('04 #8: the monthly-only proposal’s row carries its plan, $150 a month (was only $0)', !!row && row.amount_cents === 0 && row.plan?.cents === 15000 && row.plan?.every === 'month', JSON.stringify(row));
  ok('04 #8: …and its first-year value, $1,800, for the band', row?.value_cents === 180000, JSON.stringify(row));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`\n════ MONEY FIXES DEC 13, PART 4 (documents, late fees, statement, totals): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
