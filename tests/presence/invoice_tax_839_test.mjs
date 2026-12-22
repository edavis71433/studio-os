// ── Builder 839: sales tax on an invoice made by hand and on a recurring one ──
//   deno run --allow-read --allow-env --allow-net tests/presence/invoice_tax_839_test.mjs
// One place does the sum (lib/invoice_tax.ts); the invoice keeps the tax as a line inside its amount, so
// its page, PDF, email, part payments, Owed and the export read the same cents. Drives the real routes on
// the in-memory PostgREST, with stand-ins for Stripe and the mail. Every name and number is made up.
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_839'); Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example'); Deno.env.set('APPROVAL_SECRET', 'approval-secret-839');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-13T18:00:00Z', { ticking: true });
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']], presence_recurring_invoices: [] } });
let linkDown = false; const links = [], mails = []; const inner = globalThis.fetch;
const jres = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url), path = u.pathname.replace('/v1/', '');
  if (u.hostname === 'api.stripe.com') {
    const body = init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : {};
    if (path === 'prices') { links.push(Number(body.unit_amount)); return jres({ id: 'price_1' }); }
    if (path === 'payment_links' && linkDown) return jres({ error: { message: 'down' } }, 500);
    if (path === 'payment_links') { const inline = body['line_items[0][price_data][unit_amount]']; if (inline) links.push(Number(inline)); return jres({ id: 'plink_' + links.length, url: 'https://pay.example/' + links.length }); }
    return jres({ id: 'x', active: false });
  }
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); mails.push({ subject: b.subject, html: b.html, attachments: (b.attachments || []).length }); return jres({ id: 'm' }); }
  if (u.pathname.endsWith('/rpc/rate_hit')) return jres(true);
  return inner(input, init);
};
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const P = '../../supabase/functions/presence';
const T = await import(`${P}/lib/invoice_tax.ts`), S = await import(`${P}/routes/sales.ts`), C = await import(`${P}/routes/invoice_changes.ts`), R = await import(`${P}/routes/recurring_invoices.ts`);
const X = await import(`${P}/lib/accounting_export.ts`), D = await import(`${P}/lib/documents.ts`), B = await import(`${P}/lib/invoice_billing.ts`), V = await import(`${P}/lib/invoice_changes.ts`);

// ═══ the sum ═══
const L = (amount_cents, taxed, label = 'Work') => ({ label, qty: 1, amount_cents, ...(taxed ? { taxed: true } : {}) });
ok('9.5% of $100 is $9.50, on the ticked line only', same(T.withTax([L(10000, true), L(5000, false)], 9.5).at(-1), { label: 'Tax (9.5%)', qty: 1, amount_cents: 950, tax_pct: 9.5 }));
ok('rounded once on the total, not line by line', T.taxOn([L(33, true), L(33, true), L(33, true)], 10) === 10 && T.taxOn([L(1000, true)], 7.375) === 74 && T.taxOn([L(100, true)], 0.5) === 1);
ok('a discount that is ticked comes off before the tax', T.taxOn([L(10000, true), L(-2000, true)], 10) === 800 && T.taxOn([L(1000, true), L(-1000, true)], 10) === 0);
ok('no rate, a rate over 30 or words are no tax', [0, '', null, -1, 31, 'abc'].every((r) => T.taxRate(r) === null && T.withTax([L(100, true)], r).length === 1));
ok('done twice it is the same: the old tax line comes off first', same(T.withTax(T.withTax([L(10000, true)], 9.5), 9.5), T.withTax([L(10000, true)], 9.5)));
ok('it goes before a late fee, which it never covers', same(T.withTax([L(10000, true), L(500, false, 'Late fee (added 2026-12-13)')], 10).map((l) => l.amount_cents), [10000, 1000, 500]));

// ═══ by hand ═══
const SITE = '11111111-1111-4111-8111-111111111111', DEAL = 'dddddddd-0000-4000-8000-000000000001', PERSON = 'eeeeeeee-0000-4000-8000-000000000001';
const site = { id: SITE, client_id: 'c0000000-0000-4000-8000-000000000001' }, me = { kind: 'staff', userId: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@studio.test', jwt: 'j', requestId: 't' };
const seed = (rate, over = {}) => { links.length = mails.length = 0; db.reset({
  presence_sites: [{ ...site }], presence_settings: [{ site_id: SITE, invoice_tax_rate: rate }], presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Corner Café', stage: 'won', contact_id: PERSON, converted_client_id: null, deleted_at: null }],
  presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Sam Lee', email: 'sam@client.test', deleted_at: null }],
  presence_invoices: [], presence_proposals: [], presence_customer_costs: [], presence_money_returns: [], presence_recurring_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_locations: [], clients: [], ...over }); };
const call = async (fn, id, b, method = 'POST') => { const r = await fn(new Request('https://fn.test/x', { method, body: JSON.stringify(b) }), site, me, id, {}); return { status: r.status, body: await r.json() }; };
const make = (b) => call(S.handleSalesInvoice, DEAL, b);
const invs = () => db.tables.presence_invoices;
const two = [{ label: 'Sign', qty: 1, amount_cents: 10000, taxed: true }, { label: 'Hours', qty: 1, amount_cents: 5000 }];
seed(9.5);
let r = await make({ title: 'Shop sign', lines: two, amount_cents: 15000, tax_pct: 9.5 });
ok('an invoice by hand: $100 taxed and $50 not, at 9.5%, bills $159.50', r.status < 300 && invs()[0]?.amount_cents === 15950 && same(invs()[0].lines.map((l) => [l.label, l.amount_cents, !!l.taxed]), [['Sign', 10000, true], ['Hours', 5000, false], ['Tax (9.5%)', 950, false]]), { r, rows: invs() });
ok('…the pay link and the email ask for the same', links[0] === 15950 && /\$159\.50/.test(mails[0]?.subject || '') && /\$159\.50/.test(mails[0].html) && mails[0].attachments === 1, { links, m: mails[0]?.subject });
const page = D.renderInvoiceDocument(invs()[0], { name: 'Bright Studio' }, {});
ok('…its page draws the tax line and the total', /Tax \(9\.5%\)/.test(page) && /\$9\.50/.test(page) && /\$159\.50/.test(page));
const exp = X.invoiceExportRows([{ ...invs()[0], issued_at: '2026-12-13T18:00:00Z' }], { from: '2026-12-01', to: '2026-12-31' });
ok('…the export puts $9.50 in Tax, never among the income lines', exp.cents === 15950 && exp.rows.length === 2 && exp.rows[0].at(-1) === '9.50' && !exp.rows.some((x) => x.includes('Tax (9.5%)')), exp.rows);
ok('…a part paid toward it leaves the lines whole', D.invoiceLines({ ...invs()[0], amount_cents: 5950 }, 5950 + 10000).length === 3);
ok('…and a late fee keeps what the tax covers', (() => { const l = D.invoiceLines(invs()[0], 15950); return l[0].taxed === true && l[2].tax_pct === 9.5; })());
seed(9.5); await make({ title: 'Shop sign', amount_cents: 10000, lines: [{ label: 'Shop sign', qty: 1, amount_cents: 10000, taxed: true }], tax_pct: 9.5 });
ok('one line can be taxed too', invs()[0]?.amount_cents === 10950 && invs()[0].lines.length === 2, invs());
seed(9.5); await make({ title: 'Shop sign', amount_cents: 15000, lines: two.map(({ taxed: _t, ...l }) => l) });
ok('nothing ticked: no tax, and the row is what it was before', invs()[0]?.amount_cents === 15000 && same(invs()[0].lines, two.map(({ taxed: _t, ...l }) => l)), invs());
seed(10); r = await make({ title: 'Shop sign', lines: two, amount_cents: 15000, tax_pct: 9.5 });
ok('the rate changed since the form opened: said, and nothing made', r.status === 409 && r.body.error === 'rate_changed' && !invs().length, r);
seed(0); r = await make({ title: 'Shop sign', lines: two, amount_cents: 15000, tax_pct: 9.5 });
ok('no rate in Settings: it says to set one, and nothing is made', r.status === 422 && /Settings/.test(r.body.message) && !invs().length, r);
seed(9.5); db.fail?.add?.('presence_settings'); r = await make({ title: 'Shop sign', lines: two, amount_cents: 15000, tax_pct: 9.5 }); db.fail?.delete?.('presence_settings');
ok('a rate that can’t be read bills nothing', r.status === 502 && !invs().length, r);

// a failed pay link pressed again finishes the same invoice, with its tax and the costs that rode on it
const cost = { id: 'eeeeeeee-0000-4000-8000-000000000061', site_id: SITE, deal_id: DEAL, customer_client_id: null, label: 'Domain', amount_cents: 1800, spent_on: '2026-12-10', receipt_media_id: null, bill: true, invoice_id: null, note: '', deleted_at: null, created_at: '2026-12-01T00:00:00Z' };
seed(9.5, { presence_customer_costs: [cost] }); linkDown = true;
const again = { title: 'Shop sign', amount_cents: 50000, lines: [{ label: 'Shop sign', qty: 1, amount_cents: 50000, taxed: true }], tax_pct: 9.5, expect_cents: 56550 };
r = await make(again); linkDown = false; const r2 = await make(again);
ok('$500 plus $47.50 tax and $18 of costs: the link fails, and pressed again the same $565.50 invoice is finished', r.body.warning === 'link_failed' && r2.status < 300 && invs().length === 1 && invs()[0].amount_cents === 56550 && !!invs()[0].stripe_url && links.at(-1) === 56550, [r, r2, invs().map((x) => x.amount_cents)]);

// ═══ what is left of the proposal ═══
const job = (o) => ({ id: 'a', status: 'paid', amount_cents: 54750, ...o });
ok('tax on top of a proposal without any doesn’t eat into what is left', B.leftToBill(100000, [job({ tax_extra_cents: 4750 })]).left_cents === 50000 && B.leftToBill(100000, [job({})]).left_cents === 45250);

// Dec 21 review: what came back is shared between the price and the tax, as each is of the invoice
const crmSrc = Deno.readTextFileSync(new URL('../../crm.html', import.meta.url));
const fnOf = (name) => { const i = crmSrc.indexOf(`\nfunction ${name}(`); let d = 0; for (let k = crmSrc.indexOf('{', i); k < crmSrc.length; k++) { if (crmSrc[k] === '{') d++; else if (crmSrc[k] === '}' && --d === 0) return crmSrc.slice(i + 1, k + 1); } return ''; };
const pageLeft = new Function('DEAL', 'COSTS', ['billedGroupsOnDeal', 'billedOnDeal', 'moneyBackWords'].map(fnOf).join('\n') + '\nreturn { billed: billedOnDeal(), words: moneyBackWords() };');
for (const [n, o, left] of [
  ['$500 plus $47.50 tax, $100 given back: $591.32 is left of $1,000 (was $552.50)', { refunded_cents: 10000 }, 59132],
  ['…all of it given back: the whole $1,000', { refunded_cents: 54750 }, 100000],
  ['…nothing given back: $500', {}, 50000],
  ['…with a $25 late fee, $100 back: the fee first, then the rest is shared', { amount_cents: 57250, late_fee_cents: 2500, refunded_cents: 10000 }, 50000 + 6849],
  ['…a dispute lost for all of it: the whole $1,000', { dispute_status: 'lost' }, 100000],
]) {
  const i = job({ number: 12, tax_extra_cents: 4750, ...o }), l = B.leftToBill(100000, [i]), pg = pageLeft({ invoices: [i], returns: [], studio_tz: 'America/Los_Angeles' }, { items: [] });
  ok(n, l.left_cents === left, l);
  ok('…and the page says the same, in the same words', pg.billed === l.billed_cents && same(pg.words, B.moneyBackWords([i], [], 'America/Los_Angeles')), [pg, l]);
}
ok('…and the words say it is the price that is left to bill, not all that went back', /^\$91\.32 of the price on invoice #0012 was refunded, so it is left to bill again\./.test(B.moneyBackWords([job({ number: 12, tax_extra_cents: 4750, refunded_cents: 10000 })], []).join(' ')), B.moneyBackWords([job({ number: 12, tax_extra_cents: 4750, refunded_cents: 10000 })], []));
ok('…an open dispute puts the price at stake, not the tax', B.leftToBill(100000, [job({ tax_extra_cents: 4750, dispute_status: 'open' })]).at_stake_cents === 50000);

// Second read, Dec 21: part of it paid, then voided. What was paid keeps its own share of the tax and the late fee
for (const [n, o, paid, left] of [
  ['$500 plus $50 tax, $275 of it paid, the rest voided: $750 is left of $1,000 (was $725)', { tax_extra_cents: 5000 }, [27500], 75000],
  ['…a $50 late fee in place of the tax: the same', { late_fee_cents: 5000 }, [27500], 75000],
  ['…both, paid in two parts', { tax_extra_cents: 5000, late_fee_cents: 5000 }, [10000, 20000], 75000],
  ['…with neither: the whole part counts', {}, [27500], 72500],
]) {
  const whole = 50000 + (o.tax_extra_cents || 0) + (o.late_fee_cents || 0), sum = paid.reduce((a, b) => a + b, 0);
  const list = [job({ status: 'void', number: 12, amount_cents: whole - sum, ...o }), ...paid.map((c, k) => job({ id: 'p' + k, payment_for: 'a', amount_cents: c }))];
  const l = B.leftToBill(100000, list), pg = pageLeft({ invoices: list, returns: [], studio_tz: 'America/Los_Angeles' }, { items: [] });
  ok(n, l.left_cents === left, l);
  ok('…and the page says the same', pg.billed === l.billed_cents, [pg.billed, l.billed_cents]);
}
// Last read, Dec 21: a late fee is shared only over what was paid after the day on its own line; the tax over the rest, as before
const feeLine = (c) => [{ label: 'Website', qty: 1, amount_cents: 50000 }, { label: 'Late fee (added 2026-12-05)', qty: 1, amount_cents: c }];
for (const [n, o, paid, left] of [
  ['$250 of $500 paid, then a $25 late fee, then voided: $750 is left (was $761.90)', { late_fee_cents: 2500 }, [[25000, '2026-12-02']], 75000],
  ['…$400 paid first: $600', { late_fee_cents: 2500 }, [[40000, '2026-12-02']], 60000],
  ['…a $100 fee: $750', { late_fee_cents: 10000 }, [[25000, '2026-12-02']], 75000],
  ['…$275 of $550 with 10% tax, then a $25 fee: $750', { late_fee_cents: 2500, tax_extra_cents: 5000 }, [[27500, '2026-12-02']], 75000],
  ['…paid the day the fee came: the price’s too', { late_fee_cents: 2500 }, [[25000, '2026-12-05']], 75000],
  ['the fee first, then the payment: the payment keeps its share of it', { late_fee_cents: 2500 }, [[26250, '2026-12-07']], 75000],
  ['…with 10% tax as well', { late_fee_cents: 2500, tax_extra_cents: 5000 }, [[28750, '2026-12-07']], 75000],
  ['$250 before the fee and half of what was due after it: $125 of that is the price’s', { late_fee_cents: 5000 }, [[25000, '2026-12-02'], [15000, '2026-12-07']], 62500],
]) {
  const whole = 50000 + (o.tax_extra_cents || 0) + o.late_fee_cents, sum = paid.reduce((a, b) => a + b[0], 0);
  const list = [job({ status: 'void', number: 12, amount_cents: whole - sum, lines: feeLine(o.late_fee_cents), ...o }), ...paid.map(([c, day], k) => job({ id: 'p' + k, payment_for: 'a', amount_cents: c, paid_at: day + 'T12:00:00Z' }))];
  const l = B.leftToBill(100000, list), pg = pageLeft({ invoices: list, returns: [], studio_tz: 'America/Los_Angeles' }, { items: [] });
  ok(n, l.left_cents === left, l);
  ok('…and the page says the same', pg.billed === l.billed_cents, [pg.billed, l.billed_cents]);
}
ok('…one voided with nothing paid counts for nothing', B.leftToBill(100000, [job({ status: 'void', tax_extra_cents: 4750 })]).left_cents === 100000);

// Dec 21 review: one proposal with tax and one without, and an invoice by hand with tax: which one it was for can't be told
const prop = (n, items, over) => ({ id: 'eeeeeeee-0000-4000-8000-00000000004' + n, site_id: SITE, deal_id: DEAL, status: 'accepted', title: 'P' + n, line_items: items, subtotal_cents: 100000, deleted_at: null, created_at: `2026-12-0${n}T00:00:00Z`, decided_at: `2026-12-0${n}T12:00:00Z`, ...over });
const withRate = [{ label: 'Website', qty: 1, unit_cents: 100000 }, { __meta__: { tax_pct: 9.5 } }], plain = [{ label: 'Logo', qty: 1, unit_cents: 100000 }];
const byHand = { id: 'eeeeeeee-0000-4000-8000-000000000051', site_id: SITE, deal_id: DEAL, number: 12, status: 'paid', title: 'Logo', amount_cents: 109500, currency: 'usd', purpose: 'service', lines: T.withTax([L(100000, true, 'Logo')], 9.5), late_fee_cents: 0, refunded_cents: 0, deleted_at: null, created_at: '2026-12-10T00:00:00Z' };
const dealNow = async () => (await (await S.handleSalesDeal(new Request('https://fn.test/sales/deals/' + DEAL), site, me, DEAL, {})).json()).data;
seed(9.5, { presence_proposals: [prop(1, withRate), prop(2, plain)], presence_invoices: [byHand] });
r = await make({}); let dl = await dealNow();
ok('A is $1,095.00 with tax, B $1,000.00 without and billed by hand with tax: a blank amount bills nothing, it asks (it billed $1,000.00, $95.00 too little)', r.status === 422 && r.body.error === 'tax_unclear' && /#0012/.test(r.body.message) && /type the amount/i.test(r.body.message) && invs().length === 1, r);
ok('…and the deal says so, so the form can', /#0012/.test(dl.tax_unclear || '') && !dl.invoices[0].tax_extra_cents, dl.tax_unclear);
r = await make({ amount_cents: 109500, title: 'Website' });
ok('…an amount typed bills', r.status < 300 && invs().at(-1).amount_cents === 109500, r);
seed(9.5, { presence_proposals: [prop(1, withRate), prop(2, plain)], presence_invoices: [{ ...byHand, amount_cents: 100000, lines: null }] });
r = await make({}); dl = await dealNow();
ok('…with no tax on the invoice there is nothing to ask: $1,095.00', r.status < 300 && invs().at(-1).amount_cents === 109500 && !dl.tax_unclear, r);
seed(9.5, { presence_proposals: [prop(1, withRate), prop(2, plain)], presence_invoices: [{ ...byHand, status: 'void' }] });
r = await make({});
ok('…nor when that invoice was voided: $2,095.00', r.status < 300 && invs().at(-1).amount_cents === 209500, r);
{
  const gone = { ...byHand, status: 'void', amount_cents: 27500, lines: T.withTax([L(50000, true, 'Logo')], 10) }, part = { ...byHand, id: 'eeeeeeee-0000-4000-8000-000000000052', number: null, payment_for: byHand.id, amount_cents: 27500, lines: null };
  seed(9.5, { presence_proposals: [prop(2, plain)], presence_invoices: [gone, part] });
  dl = await dealNow(); r = await make({});
  ok('part paid, then voided, on the real routes: the deal says $750.00 and a blank amount bills $750.00', dl.left_to_bill_cents === 75000 && r.status < 300 && invs().at(-1).amount_cents === 75000, [dl.left_to_bill_cents, r]);
  const late = { ...gone, amount_cents: 27500, late_fee_cents: 2500, lines: feeLine(2500) }, early = { ...part, amount_cents: 25000, paid_at: '2026-12-02T12:00:00Z' };
  seed(9.5, { presence_proposals: [prop(2, plain)], presence_invoices: [late, early] });
  dl = await dealNow(); r = await make({});
  ok('…and with a late fee that came after the part payment: $750.00 on the deal and on the bill', dl.left_to_bill_cents === 75000 && r.status < 300 && invs().at(-1).amount_cents === 75000, [dl.left_to_bill_cents, invs().at(-1).amount_cents, r]);
  seed(9.5, { presence_proposals: [prop(1, withRate), prop(2, plain)], presence_invoices: [gone, part] });
  r = await make({});
  ok('…and beside a proposal with tax of its own, it asks', r.status === 422 && r.body.error === 'tax_unclear' && invs().length === 2, r);
}
seed(9.5, { presence_proposals: [prop(1, [withRate[0], { __meta__: { tax_pct: 9.5, superseded_by: 'eeeeeeee-0000-4000-8000-000000000042' } }]), prop(2, plain)], presence_invoices: [{ ...byHand, amount_cents: 54750, lines: T.withTax([L(50000, true, 'Logo')], 9.5) }] });
dl = await dealNow(); r = await make({});
ok('…a taxed version that was replaced by an untaxed one is not one of the two: $500.00 is left, on the deal and billed', !dl.tax_unclear && dl.invoices[0].tax_extra_cents === 4750 && r.status < 300 && invs().at(-1).amount_cents === 50000, [dl.tax_unclear, dl.invoices, r]);

// ═══ changing one ═══
const stored = { status: 'open', title: 'Shop sign', amount_cents: 15950, lines: T.withTax(two, 9.5) };
let v = V.validateInvoiceEdit({ lines: [{ ...two[0], amount_cents: 20000 }, two[1]] }, stored, 0, '2026-12-13', 11);
ok('a change does the sum again at the invoice’s own rate, not the new one', v.ok && v.patch.amount_cents === 26900 && v.patch.lines.at(-1).label === 'Tax (9.5%)', v);
v = V.validateInvoiceEdit({ lines: two.map((l) => ({ ...l, taxed: false })) }, stored, 0, '2026-12-13', 9.5);
ok('unticking takes the tax off', v.ok && v.patch.amount_cents === 15000 && v.patch.lines.length === 2 && v.patch.lines.every((l) => !('taxed' in l)), v);
// Dec 21 review: a tab open since before the update knows nothing of tax: it sends the tax line back as a line like any other
const one$ = { status: 'open', title: 'Sign', amount_cents: 10950, lines: T.withTax([L(10000, true, 'Sign')], 9.5) };
v = V.validateInvoiceEdit({ lines: [L(20000, false, 'Sign'), { label: 'Tax (9.5%)', qty: 1, amount_cents: 950 }], amount_cents: 20950 }, one$, 0, '2026-12-13', 9.5);
ok('an old tab changing $100 to $200 saves nothing and says to reload (it billed $209.50, not $219.00)', !v.ok && v.error === 'reload' && /[Rr]eload/.test(v.message), v);
v = V.validateInvoiceEdit({ lines: null, amount_cents: 20000 }, one$, 0, '2026-12-13', 9.5);
ok('…nor does one that sends no lines at all', !v.ok && v.error === 'reload', v);
v = V.validateInvoiceEdit({ lines: [L(20000, true, 'Sign')], amount_cents: 21900, tax_pct: 9.5 }, one$, 0, '2026-12-13', 9.5);
ok('…reloaded, it is $219.00', v.ok && v.patch.amount_cents === 21900, v);
v = V.validateInvoiceEdit({ lines: [{ label: 'Sign', qty: 1, amount_cents: 20000, taxed: false }], amount_cents: 20000 }, one$, 0, '2026-12-13', 9.5);
ok('…and unticked, one line is a plain amount again', v.ok && v.patch.amount_cents === 20000 && v.patch.lines === null, v);
v = V.validateInvoiceEdit({ title: 'New name', due_date: '2026-12-30' }, one$, 0, '2026-12-13', 9.5);
ok('…its title and date still change from any tab', v.ok && v.patch.title === 'New name', v);
v = V.validateInvoiceEdit({ lines: [{ label: 'A', qty: 1, amount_cents: 1000, taxed: true }, { label: 'Tax (8.5%)', qty: 1, amount_cents: 85 }] }, { status: 'open', amount_cents: 1085 }, 0, '2026-12-13', 9.5);
ok('never tax on top of a proposal’s own tax line', !v.ok && /already has a tax line/.test(v.message), v);
v = V.validateInvoiceEdit({ title: 'Shop sign' }, stored, 0, '2026-12-13', 11);
ok('nothing changed is nothing changed', v.ok && !v.changes.length);
seed(9.5, { presence_invoices: [{ id: 'eeeeeeee-0000-4000-8000-000000000009', site_id: SITE, deal_id: DEAL, status: 'open', title: 'Shop sign', description: '', amount_cents: 10000, currency: 'usd', purpose: 'service', lines: null, stripe_url: null, link_gen: 0, late_fee_cents: 0, deleted_at: null, processing_since: null, payment_for: null, created_at: '2026-12-10T00:00:00Z' }] });
r = await call(C.handleInvoiceChange || C.handleInvoiceEdit, 'eeeeeeee-0000-4000-8000-000000000009', { lines: [{ label: 'Shop sign', qty: 1, amount_cents: 10000, taxed: true }] }, 'PATCH');
ok('tax can be put on an unpaid one through Change', r.status === 200 && invs()[0].amount_cents === 10950 && invs()[0].lines.length === 2, r);

// ═══ recurring ═══
seed(9.5);
r = await call(R.handleRecurringStart, DEAL, { title: 'Website care', amount_cents: 10000, every: 'month', first_on: '2026-12-13', taxed: true });
ok('a recurring one with tax: each invoice adds it; the schedule keeps the price before tax', r.status === 201 && invs()[0]?.amount_cents === 10950 && links[0] === 10950 && db.tables.presence_recurring_invoices[0].amount_cents === 10000 && invs()[0].lines.at(-1).amount_cents === 950, { r, i: invs() });
seed(9.5); await call(R.handleRecurringStart, DEAL, { title: 'Website care', amount_cents: 10000, every: 'month', first_on: '2026-12-13' });
ok('without the tick it goes out as it does today, with no lines', invs()[0]?.amount_cents === 10000 && !('lines' in invs()[0] && invs()[0].lines), invs());
seed(0); r = await call(R.handleRecurringStart, DEAL, { title: 'Website care', amount_cents: 10000, every: 'month', first_on: '2026-12-13', taxed: true });
ok('no rate: it can’t be started with tax', r.status === 422 && !db.tables.presence_recurring_invoices.length, r);
const sched = { id: 'eeeeeeee-0000-4000-8000-000000000071', site_id: SITE, deal_id: DEAL, title: 'Website care', amount_cents: 10000, currency: 'usd', every: 'month', anchor_day: 13, next_on: '2026-12-13', due_days: 14, times: null, sent_count: 1, status: 'active', paused_reason: '', taxed: true, deleted_at: null };
seed(0, { presence_recurring_invoices: [sched] });
r = await R.sendRecurringNow(sched, { localYmd: '2026-12-13', clientId: site.client_id });
ok('the rate was taken off later: it pauses and says why, and bills nothing', r.result === 'paused' && r.reason === 'no_tax_rate' && !invs().length && /no tax rate/.test(JSON.stringify(db.tables.presence_plan_notices)), r);

// Second read, Dec 21: the heads-up three days before showed the total without tax once the rate was gone
seed(0, { presence_recurring_invoices: [{ ...sched, next_on: '2026-12-16' }] });
await R.runRecurringInvoices();
const up = () => db.tables.presence_plan_notices.find((x) => x.kind === 'invoice_upcoming') || {};
ok('the heads-up with no rate in Settings says it won’t go out, and how to put it right', /^Won’t go out Dec 16/.test(up().headline || '') && /plus tax/.test(up().headline || '') && /no tax rate in Settings/.test(up().body || ''), up());
seed(9.5, { presence_recurring_invoices: [{ ...sched, next_on: '2026-12-16' }] });
await R.runRecurringInvoices();
const settings = () => db.tables.presence_settings[0];
settings().invoice_tax_rate = 0; await R.runRecurringInvoices();
ok('the rate goes after the heads-up: the same line now says it won’t go out', /^Won’t go out Dec 16/.test(up().headline || '') && /pause instead/.test(up().body || ''), up());
settings().invoice_tax_rate = 9.5; await R.runRecurringInvoices();
ok('…and the rate is back: “Won’t go out” is gone, it goes out (a second one sent by hand would bill them twice)', /^Goes out Dec 16/.test(up().headline || '') && /sends itself/.test(up().body || '') && db.tables.presence_plan_notices.filter((x) => x.kind === 'invoice_upcoming').length === 1, up());
up().status = 'dismissed'; settings().invoice_tax_rate = 0; await R.runRecurringInvoices();
ok('…one they put away stays away', up().status === 'dismissed', up()); up().status = 'active'; settings().invoice_tax_rate = 9.5; await R.runRecurringInvoices();
ok('…with one, it says the total with tax', /^Goes out Dec 16/.test(up().headline || '') && /\$109\.50/.test(up().headline || ''), up());

// Dec 21 review: Start and Resume said yes with no rate in Settings, and on the day it paused and nothing went out
for (const [word, over] of [['Start', { paused_reason: 'not_started', sent_count: 0 }], ['Resume', { paused_reason: 'manual' }]]) {
  const act = async () => { const x = await R.handleRecurringAction(new Request('https://fn.test/x', { method: 'POST' }), site, me, sched.id, 'resume', {}); return { status: x.status, body: await x.json() }; };
  seed(0, { presence_recurring_invoices: [{ ...sched, status: 'paused', next_on: '2027-01-13', ...over }] });
  r = await act();
  ok(`${word}, taxed, with no rate in Settings: refused, says to set the rate, and stays as it was`, r.status === 422 && /Set your tax rate in Settings/.test(r.body.message) && db.tables.presence_recurring_invoices[0].status === 'paused', r);
  seed(9.5, { presence_recurring_invoices: [{ ...sched, status: 'paused', next_on: '2027-01-13', ...over }] });
  ok('…with a rate it goes on', (await act()).status === 200 && db.tables.presence_recurring_invoices[0].status === 'active');
  seed(0, { presence_recurring_invoices: [{ ...sched, taxed: false, status: 'paused', next_on: '2027-01-13', ...over }] });
  ok('…and one without tax needs none', (await act()).status === 200);
}

// ═══ what the pages show before saving is the same sum (shell-kit.js ddsTax, run as the page runs it) ═══
const kit = Deno.readTextFileSync(new URL('../../shell-kit.js', import.meta.url)), at = kit.indexOf('window.ddsTax = {');
const page$ = new Function(`const window = {}; ${kit.slice(at, kit.indexOf('\n  };', at) + 5)} return window.ddsTax;`)();
let off = 0;
for (let i = 0; i < 4000; i++) {
  const ls = Array.from({ length: 1 + (i % 4) }, (_, k) => L(((i * 7919 + k * 104729) % 250000) - 9000, (i + k) % 3 !== 0)), pct = ((i * 37) % 30000 + 1) / 1000;
  if (page$.on(ls, pct) !== T.taxOn(ls, pct)) off++;
}
ok('the pages’ sum and the server’s agree on 4,000 made-up invoices', off === 0, String(off));
ok('…and on which rate an invoice has, which line is its tax, and which is a proposal’s own', page$.rateOf(stored.lines) === 9.5 && page$.bare(stored.lines).length === 2 && !page$.own(stored.lines) && page$.own([{ label: 'Tax (8.5%)' }]) && !page$.own([{ label: 'Tax form page design' }]));
v = V.validateInvoiceEdit({ lines: two, tax_pct: 11 }, stored, 0, '2026-12-13', 9.5);
ok('a change that showed another rate is refused, and says so', !v.ok && v.error === 'rate_changed', v);

// Second read, Dec 21: a one-line invoice's words are its title, so new words on the line are kept as the title
ok('a one-line invoice: new words on its line become its title', page$.one('Logo', 'Logo', 'New logo') === 'New logo' && page$.one('Sign', 'Logo', 'Logo') === 'Sign' && page$.one('Logo', 'Logo', 'Logo') === 'Logo' && page$.one('X', '', 'Invoice') === 'X');
ok('…changed in both places, it asks which', page$.one('Sign', 'Logo', 'New logo') === null && page$.one('Sign', 'Logo', 'Sign') === 'Sign');

// ═══ the deal's page ═══
seed(9.5, { presence_invoices: [{ id: 'eeeeeeee-0000-4000-8000-000000000009', site_id: SITE, deal_id: DEAL, status: 'open', title: 'Shop sign', amount_cents: 15950, currency: 'usd', purpose: 'service', lines: stored.lines, late_fee_cents: 0, refunded_cents: 0, deleted_at: null, created_at: '2026-12-10T00:00:00Z' }],
  presence_proposals: [{ id: 'eeeeeeee-0000-4000-8000-000000000031', site_id: SITE, deal_id: DEAL, status: 'accepted', title: 'Sign', line_items: [{ label: 'Sign', qty: 1, unit_cents: 30000 }], subtotal_cents: 30000, deleted_at: null, created_at: '2026-12-01T00:00:00Z', decided_at: '2026-12-02T00:00:00Z' }] });
r = await S.handleSalesDeal(new Request('https://fn.test/sales/deals/' + DEAL), site, me, DEAL, {}); r = { status: r.status, body: await r.json() };
ok('the deal says the rate, and which of an invoice is tax on top of the price', r.status === 200 && r.body.data.tax_rate === 9.5 && r.body.data.invoices[0].tax_extra_cents === 950, r.body?.data?.invoices || r);
seed(9.5, { presence_invoices: db.tables.presence_invoices.map((x) => ({ ...x, status: 'paid' })), presence_proposals: db.tables.presence_proposals });
r = await make({ title: 'Balance' });
ok('…and a blank amount bills the rest of the price, the tax left out: $300 less $150', r.status < 300 && invs().at(-1).amount_cents === 15000, { r, i: invs().at(-1) });
db.fail.add('presence_settings');
dl = await dealNow(); const list$ = await (await (await import(`${P}/routes/invoices_list.ts`)).handleSalesInvoicesList(new Request('https://fn.test/x?today=2026-12-13'), site, {})).json(); db.fail.delete('presence_settings');
ok('a rate that couldn’t be read is said on the deal and on Invoices, never taken for no rate', dl.tax_unread === true && dl.tax_rate === null && list$.data?.tax_unread === true, [dl.tax_unread, list$.data?.tax_unread]);
seed(9.5, { presence_proposals: db.tables.presence_proposals });
r = await make({ lines: [{ label: 'Rest', qty: 1, amount_cents: 0, taxed: true }] });
ok('a tick with the amount left blank is said, never quietly dropped', r.status === 422 && !invs().length, r);

console.log(`\n════ SALES TAX ON AN INVOICE (builder 839): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
