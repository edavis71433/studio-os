// ── Sales items 236 and 234: six small money slips, and two of three money truths ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_slips_236_test.mjs
//
// 236  a retainer charge is recorded once even when two messages about it land together (the
//      database guard, APPLY-0450); the Tax column takes only a tax line; the bookkeeper words
//      for a part quantity print the price it was sold at; a late fee on a part-paid invoice keeps
//      its line on the document; Extra work approved at $0 says no invoice was made; the receipt
//      and the thank-you page say what was paid
// 234  "Refunded" compares what went back with the whole invoice, part payments included; a line
//      changed in Change keeps its price each, and a price each alone is no change
// Stripe, the mail service and the database are fakes. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_slips');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('SUPABASE_URL', 'https://db.test');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-slips');
const chargeKey = (r) => `${r.deal_id}|${r.detail && r.detail.stripe_invoice}`;
const db = installFakePostgrest({ notNull: true,   /* builder item 681: the database's NOT NULL rules */ unique: {
  presence_plan_notices: [['client_id', 'kind', 'period']],
  // APPLY-0450: presence_deal_events_charge_once, (deal_id, detail->>'stripe_invoice') where kind = 'invoice_paid' and detail ? 'stripe_invoice'
  presence_deal_events: [{ cols: [], where: (r) => r.kind === 'invoice_paid' && !!r.detail && typeof r.detail === 'object' && 'stripe_invoice' in r.detail, key: chargeKey }],
} });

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
    if (method === 'POST' && path === 'payment_links') { linkN++; return jres(200, { id: `plink_new_${linkN}`, url: `https://pay.example/new-${linkN}` }); }
    if (method === 'POST' && path === 'prices') return jres(200, { id: `price_${linkN + 1}` });
    if (method === 'POST' && path.startsWith('payment_links/')) return jres(200, { id: path.split('/')[1], active: false });
    if (method === 'GET') return jres(200, { object: 'list', data: [] });
    return jres(404, { error: { message: `unplanned Stripe call ${method} ${path}` } });
  }
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); world.mail.push({ to: String(b.to), subject: String(b.subject), html: String(b.html) }); return jres(200, { id: 'm' }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  return fakeDb(input, init);
};

const restoreClock = pinClock('2026-11-18T20:00:00Z');   // noon in Burbank
const P = '../../supabase/functions/presence';
const RET = await import(`${P}/commerce/retainers.ts`);
const AX = await import(`${P}/lib/accounting_export.ts`);
const B = await import(`${P}/lib/invoice_billing.ts`);
const DOC = await import(`${P}/lib/documents.ts`);
const LC = await import(`${P}/commerce/lifecycle.ts`);
const C = await import(`${P}/routes/invoice_changes.ts`);
const IC = await import(`${P}/lib/invoice_changes.ts`);
const ES = await import(`${P}/routes/estimates.ts`);
const CM = await import(`${P}/routes/commerce.ts`);
const PT = await import(`${P}/routes/pay_thanks.ts`);
const IL = await import(`${P}/routes/invoices_list.ts`);
const CD = await import(`${P}/routes/client_delivery.ts`);
const MS = await import(`${P}/lib/money_state.ts`);
const IP = await import(`${P}/routes/invoice_payments.ts`);

const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const CUSTOMER_CLIENT = '99999999-2222-4222-8222-999999999999';
const DEAL = '33333333-3333-4333-8333-333333333333';
const CONTACT = '44444444-4444-4444-8444-444444444444';
const PROJ = '88888888-8888-4888-8888-888888888888';
const INV = '55555555-5555-4555-8555-555555555555';
const INV2 = '55555555-5555-4555-8555-555555555556';
const INV3 = '55555555-5555-4555-8555-555555555557';
const EST = '66666666-6666-4666-8666-666666666661';
const site = { id: STUDIO.id, client_id: STUDIO.client_id, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333339', email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const cors = {};
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const NOW = Date.parse('2026-11-18T20:00:00Z');
const TODAY = '2026-11-18';

const invoice = (over = {}) => ({ id: INV, site_id: STUDIO.id, deal_id: DEAL, customer_client_id: CUSTOMER_CLIENT, number: 12, title: 'Balance at launch', description: 'Balance', amount_cents: 100000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: null, stripe_payment_link_id: null, processing_since: null, paid_at: null, paid_method: '', paid_note: '', payment_for: null, link_gen: 0, first_sent_at: null, due_date: null, lines: null, refunded_cents: 0, dispute_status: null, client_says_paid: null, late_fee_cents: 0, late_fee_waived_at: null, said_paid_refused: 0, paid_ref: '', receipt_sent_at: null, deleted_at: null, created_at: '2026-10-01T18:00:00Z', updated_at: '2026-10-01T18:00:00Z', ...over });
const sent = (over = {}) => invoice({ stripe_url: 'https://pay.example/sent', stripe_payment_link_id: 'plink_sent', first_sent_at: '2026-10-02T18:00:00Z', ...over });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id }],
    presence_deals: [{ id: DEAL, site_id: STUDIO.id, title: 'Website build', stage: 'won', contact_id: CONTACT, expected_value_cents: 300000, converted_client_id: CUSTOMER_CLIENT, retainer: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z' }],
    presence_contacts: [{ id: CONTACT, site_id: STUDIO.id, name: 'Jordan Ellis', email: 'jordan@client.example', phone: '', company: 'Maple & Rye', deleted_at: null }],
    presence_identity: [{ site_id: STUDIO.id, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_locations: [{ site_id: STUDIO.id, timezone: 'America/Los_Angeles' }],
    presence_settings: o.settings || [],
    presence_invoices: o.invoices || [],
    presence_deal_events: o.events || [],
    presence_money_returns: o.returns || [],
    presence_estimates: o.estimates || [],
    presence_tasks: [], presence_proposals: [], presence_contracts: [], presence_plan_notices: o.notices || [], presence_stripe_checks: [],
    stripe_payments: o.payments || [],
    clients: [{ id: CUSTOMER_CLIENT, name: 'Maple & Rye', email: 'jordan@client.example' }], presence_media: [],
  });
  Object.assign(world, { stripe: [], mail: [] });
}
const inv = (id = INV) => db.tables.presence_invoices.find((x) => x.id === id);
const notices = (pred = () => true) => db.tables.presence_plan_notices.filter(pred);

// ═══ 236. a retainer charge is recorded once, even when two messages land together ═══
{
  seed();
  const stripeInvoice = { id: 'in_charge_1', amount_paid: 50000, status_transitions: { paid_at: Math.floor(NOW / 1000) } };
  const x = { dealId: DEAL, siteId: STUDIO.id, interval: 'month', fallbackCents: 50000 };
  // both messages look before either writes, as two listeners in the same second would
  const [a, b] = await quiet(() => Promise.all([RET.recordRetainerCharge(stripeInvoice, x), RET.recordRetainerCharge(stripeInvoice, x)]));
  const charges = db.tables.presence_deal_events.filter((e) => e.kind === 'invoice_paid' && e.detail.stripe_invoice === 'in_charge_1');
  ok('236: two messages about one charge at once: one row on the deal', charges.length === 1, JSON.stringify(charges));
  ok('236: …one receipt to the client', world.mail.filter((m) => /retainer payment/.test(m.subject)).length === 1, JSON.stringify(world.mail.map((m) => m.subject)));
  ok('236: …and both answer ok, one of them "already recorded", so Stripe is not asked to send it again', a.ok && b.ok && [a.recorded, b.recorded].sort().join(',') === 'false,true', JSON.stringify([a, b]));
  const again = await quiet(() => RET.recordRetainerCharge(stripeInvoice, x));
  ok('236: a third message later is "already recorded" by the look, as before', again.ok && !again.recorded && world.mail.length === 1);
  ok('236: chargeTwice reads only the unique-key refusal', RET.chargeTwice({ ok: false, status: 409, json: { code: '23505' } }) && !RET.chargeTwice({ ok: false, status: 409, json: { code: '23503' } }) && !RET.chargeTwice({ ok: false, status: 500, json: null }) && !RET.chargeTwice(null));
  // a write that fails for any other reason still asks Stripe to send it again
  const realPost = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => { const u = new URL(typeof input === 'string' ? input : input.url); if (u.pathname.endsWith('/presence_deal_events') && (init.method || 'GET') === 'POST') return jres(503, { message: 'down' }); return realPost(input, init); };
  const failed = await quiet(() => RET.recordRetainerCharge({ ...stripeInvoice, id: 'in_charge_2' }, x));
  globalThis.fetch = realPost;
  ok('236: a write that failed for another reason is not taken as recorded', failed.ok === false && failed.recorded === false);
}

// ═══ 236. the Tax column takes only a tax line ═══
{
  const tax = ['Tax', 'Tax (8.5%)', 'tax (10%)', 'Sales tax', 'Sales tax (9.5%)', 'TAX 7.25%'];
  const notTax = ['Tax form page design', 'Taxi company logo', 'Taxes page copy', 'Tax season landing page', 'Late fee (added 2026-11-18)', 'Design hours'];
  ok('236: the words Studio OS writes for tax are tax', tax.every((l) => AX.isTaxLine(l)), tax.filter((l) => !AX.isTaxLine(l)).join(' | '));
  ok('236: a line that only starts with "Tax" is income, not tax', notTax.every((l) => !AX.isTaxLine(l)), notTax.filter((l) => AX.isTaxLine(l)).join(' | '));
  const rows = AX.invoiceExportRows([{ id: INV, number: 12, title: 'Site', amount_cents: 46500, status: 'open', issued_at: '2026-11-10T18:00:00Z', due_date: null, business: 'Maple & Rye',
    lines: [{ label: 'Tax form page design', qty: 1, amount_cents: 40000 }, { label: 'Hosting', qty: 1, amount_cents: 2500 }, { label: 'Tax (10%)', qty: 1, amount_cents: 4000 }] }], { from: '2026-11-01', to: '2026-11-30' }, 0).rows;
  ok('236: in invoices.csv the design line is a Services line and only the tax line fills the Tax column', rows.length === 2 && rows[0][6] === 'Tax form page design' && rows[0][9] === '400.00' && rows[0][12] === '40.00' && rows[1][6] === 'Hosting' && rows[1][12] === '', JSON.stringify(rows));
}

// ═══ 236. the bookkeeper words for a part quantity print the price it was sold at ═══
{
  const lines = B.linesFromProposal([{ label: 'Copy edits', qty: 0.25, unit_cents: 99 }, { label: 'Design hours', qty: 2, unit_cents: 10000 }, { label: 'Site check', qty: 0.75, unit_cents: 8333 }], { discount_cents: 0, tax_cents: 0 }, {}, []);
  ok('236: a part quantity billed from a proposal keeps its price each; a whole one is as before', JSON.stringify(lines) === JSON.stringify([{ label: 'Copy edits', qty: 0.25, amount_cents: 25, unit_cents: 99 }, { label: 'Design hours', qty: 2, amount_cents: 20000 }, { label: 'Site check', qty: 0.75, amount_cents: 6250, unit_cents: 8333 }]), JSON.stringify(lines));
  ok('236: 0.25 × $0.99 reads (0.25 × $0.99), not (0.25 × $1.00)', AX.wholeQtyLine({ label: 'Copy edits', qty: 0.25, amount_cents: 25, unit_cents: 99 }).label === 'Copy edits (0.25 × $0.99)');
  ok('236: a line saved before it carried a price each still works one back', AX.wholeQtyLine({ label: 'Copy edits', qty: 0.25, amount_cents: 25 }).label === 'Copy edits (0.25 × $1.00)' && AX.wholeQtyLine({ label: 'Hours', qty: 2.5, amount_cents: 25000 }).label === 'Hours (2.5 × $100.00)');
  ok('236: a price each that doesn’t make the total is not trusted', AX.wholeQtyLine({ label: 'Hours', qty: 2.5, amount_cents: 25000, unit_cents: 9999 }).label === 'Hours (2.5 × $100.00)');
  const rows = AX.invoiceExportRows([{ id: INV, number: 12, title: 'Site', amount_cents: 26275, status: 'open', issued_at: '2026-11-10T18:00:00Z', due_date: null, business: 'Maple & Rye', lines }], { from: '2026-11-01', to: '2026-11-30' }, 0).rows;
  ok('236: end to end, invoices.csv says what each part quantity was sold at', rows.length === 3 && rows[0][6] === 'Copy edits (0.25 × $0.99)' && rows[0][7] === '1' && rows[0][9] === '0.25' && rows[2][6] === 'Site check (0.75 × $83.33)' && rows[2][9] === '62.50', JSON.stringify(rows.map((r) => r.slice(6, 10))));
  ok('236: the invoice page reads the price each back from stored lines', DOC.invoiceLines({ lines }, 26275)[0].unit_cents === 99 && DOC.invoiceLines({ lines: [{ label: 'X', qty: 0.25, amount_cents: 25, unit_cents: 7 }] }, 25)[0].unit_cents === undefined);
}

// ═══ 236. a late fee on a part-paid invoice keeps its line on the document ═══
{
  const settings = [{ site_id: STUDIO.id, invoice_reminders: false, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 }];
  // $1,000 for two lines; $400 paid by check, $600 left and overdue since Nov 1
  const whole = [{ label: 'Website design', qty: 1, amount_cents: 80000 }, { label: 'Launch support', qty: 2, amount_cents: 20000 }];
  seed({ settings, invoices: [
    sent({ amount_cents: 60000, due_date: '2026-11-01', lines: whole }),
    invoice({ id: INV2, number: null, title: 'Part payment — Balance at launch', amount_cents: 40000, status: 'paid', paid_at: '2026-11-05T12:00:00Z', paid_method: 'check', payment_for: INV }),
  ] });
  await quiet(() => LC.runInvoiceReminders(20, NOW));
  const got = inv();
  const sum = (got.lines || []).reduce((n, l) => n + l.amount_cents, 0);
  ok('236: the fee is added once, as before', got.late_fee_cents === 2500 && got.amount_cents === 62500, JSON.stringify({ fee: got.late_fee_cents, amount: got.amount_cents }));
  ok('236: its lines are the whole invoice’s, then the fee: they add up to what was billed, parts included', sum === 102500 && got.lines.length === 3 && got.lines[0].label === 'Website design' && got.lines[2].label === 'Late fee (added 2026-11-18)', JSON.stringify(got.lines));
  const ctx = { payments: [{ amount_cents: 40000, paid_at: '2026-11-05T12:00:00Z', paid_method: 'check' }] };
  const html = DOC.renderInvoiceDocument(got, null, ctx);
  ok('236: the document shows the Late fee line and the design lines, not one summed line', html.includes('Late fee (added 2026-11-18)') && html.includes('Website design') && html.includes('Launch support'), html.slice(html.indexOf('<table'), html.indexOf('<table') + 600));
  // a whole invoice (no parts) lists its fee as before
  seed({ settings, invoices: [sent({ due_date: '2026-11-01', lines: whole })] });
  await quiet(() => LC.runInvoiceReminders(20, NOW));
  ok('236: an invoice with no parts still lists its fee, and its lines add up', inv().late_fee_cents === 2500 && (inv().lines || []).reduce((n, l) => n + l.amount_cents, 0) === 102500 && inv().lines.some((l) => /^Late fee/.test(l.label)));
  // Sales item 406: the hourly run landing inside the save of a part payment. The payment's own row is written first,
  // then the invoice drops by it, and that write is refused because the fee moved the amount, so the payment is taken back
  const saving = invoice({ id: INV2, number: null, title: 'Part payment — Balance at launch', amount_cents: 40000, status: 'paid', paid_at: '2026-11-18T20:00:00Z', paid_method: 'check', payment_for: INV, created_at: '2026-11-18T19:59:59Z' });
  const total = () => (inv().lines || []).reduce((n, l) => n + l.amount_cents, 0);
  seed({ settings, invoices: [sent({ due_date: '2026-11-01', lines: whole }), saving] });
  await quiet(() => LC.runInvoiceReminders(20, NOW));
  ok('406: the fee goes on the lines as they are stored, never counting a payment that is still being saved', inv().late_fee_cents === 2500 && inv().amount_cents === 102500 && total() === 102500 && inv().lines.length === 3 && inv().lines[0].label === 'Website design', JSON.stringify(inv().lines));
  seed({ settings, invoices: [sent({ due_date: '2026-11-01', lines: null }), saving] });
  await quiet(() => LC.runInvoiceReminders(20, NOW));
  ok('406: one plain amount has no lines to say what it was, so the fee waits for the next run', inv().late_fee_cents === 0 && inv().amount_cents === 100000 && !inv().lines, JSON.stringify(inv().lines));
  db.tables.presence_invoices.find((x) => x.id === INV2).deleted_at = '2026-11-18T20:00:01Z';
  await quiet(() => LC.runInvoiceReminders(20, NOW + 3_600_000));
  ok('406: …an hour later it goes on, and the lines add up', inv().late_fee_cents === 2500 && total() === 102500 && inv().lines.length === 2, JSON.stringify(inv().lines));
  // Sales item 428: the hourly run landing inside the undo of a part payment. The payment's row goes first, then its money goes
  // back on the invoice, and that write is refused when the fee moved the amount: the fee must not write lines without it
  const paidPart = (o) => invoice({ id: INV2, number: null, title: 'Part payment — Balance at launch', amount_cents: 10000, status: 'paid', paid_at: '2026-11-05T12:00:00Z', paid_method: 'check', payment_for: INV, created_at: '2026-11-05T12:00:00Z', ...o });
  const within = async (lines, when = 'the payment has gone') => {
    // (the part came off it, so it was changed then, as the app writes it: an invoice last changed before its part never lost it, sales item 580)
    seed({ settings, invoices: [sent({ amount_cents: 90000, due_date: '2026-11-01', lines, updated_at: '2026-11-05T12:00:01Z' }), paidPart()] });
    const real = globalThis.fetch; let done = false;
    globalThis.fetch = async (input, init = {}) => {
      const u = String(typeof input === 'string' ? input : input.url), goes = !done && init.method === 'PATCH' && u.includes(`id=eq.${INV2}`);
      if (!goes) return real(input, init);
      done = true;
      if (when === 'just before') await quiet(() => LC.runInvoiceReminders(20, NOW));
      const r = await real(input, init);
      if (when !== 'just before') await quiet(() => LC.runInvoiceReminders(20, NOW));
      return r;
    };
    const r = await res(await quiet(() => IP.handleInvoicePaymentUndo(req('POST', `/sales/invoices/${INV2}/payment/undo`, {}), site, owner, INV2, cors)));
    globalThis.fetch = real;
    const part = db.tables.presence_invoices.find((x) => x.id === INV2);
    return { status: r.status, done, amount: inv().amount_cents, fee: inv().late_fee_cents, lines: inv().lines, owed: part.deleted_at ? 0 : part.amount_cents };
  };
  for (const [what, lines] of [['one plain amount', null], ['two lines', whole]]) {
    let g = await within(lines);
    ok(`428: ${what}, undone as the late fee runs: the payment comes off, $1,000 is owed, and the fee waits`, g.done && g.status === 200 && g.amount === 100000 && g.owed === 0 && g.fee === 0 && JSON.stringify(g.lines) === JSON.stringify(lines), JSON.stringify(g));
    await quiet(() => LC.runInvoiceReminders(20, Date.now() + 3_600_000));   // an hour after the undo, in the evening run too
    ok('428: …the next run adds it, and the lines add up to all of it', inv().late_fee_cents === 2500 && inv().amount_cents === 102500 && total() === 102500, JSON.stringify(inv().lines));
    g = await within(lines, 'just before');
    ok(`428: ${what}, the fee just before the payment goes: the undo is refused, and the lines still count what was paid`, g.done && g.status === 409 && g.amount === 92500 && g.owed === 10000 && total() === 102500, JSON.stringify(g));
  }
  // waived: the fee's line goes and the rest still add up to the whole invoice
  seed({ settings, invoices: [
    sent({ amount_cents: 62500, late_fee_cents: 2500, due_date: '2026-11-01', lines: [...whole, { label: 'Late fee (added 2026-11-08)', qty: 1, amount_cents: 2500 }] }),
    invoice({ id: INV2, number: null, title: 'Part payment — Balance at launch', amount_cents: 40000, status: 'paid', paid_at: '2026-11-05T12:00:00Z', paid_method: 'check', payment_for: INV }),
  ] });
  const w = await res(await quiet(() => C.handleInvoiceWaiveLateFee(req('POST', `/sales/invoices/${INV}/waive-late-fee`, {}), site, owner, INV, cors)));
  ok('236: waived on a part-paid invoice, the lines are the whole invoice again', w.status === 200 && inv().amount_cents === 60000 && JSON.stringify(inv().lines) === JSON.stringify(whole), JSON.stringify({ w: w.body, lines: inv().lines }));
  ok('236: a price each survives a waive', JSON.stringify(C.linesWithoutFee([{ label: 'Copy edits', qty: 0.25, amount_cents: 25, unit_cents: 99 }, { label: 'Hours', qty: 1, amount_cents: 100 }, { label: 'Late fee (added 2026-11-08)', qty: 1, amount_cents: 2500 }], 2500)) === JSON.stringify([{ label: 'Copy edits', qty: 0.25, amount_cents: 25, unit_cents: 99 }, { label: 'Hours', qty: 1, amount_cents: 100 }]));
}

// ═══ 236. Extra work approved at $0 says no invoice was made ═══
{
  const est = (over) => ({ id: EST, site_id: STUDIO.id, deal_id: DEAL, title: 'Extra work: Homepage draft', line_items: [{ label: 'Bigger logo', qty: 1, unit_cents: 0 }], subtotal_cents: 0, currency: 'usd', terms: '', status: 'approved', extra_work: true, approval_id: null, project_id: PROJ, invoice_id: null, proposal_id: null, deleted_at: null, ...over });
  seed({ estimates: [est({})] });
  await quiet(() => ES.extraWorkApproved(STUDIO.id, EST));
  const line = notices((n) => n.period === `extradone:${EST}`)[0];
  ok('236: approved at $0: no invoice is made', db.tables.presence_invoices.length === 0);
  ok('236: …and the studio’s line says so, never that an invoice is written', !!line && /approved it at \$0\.00, so there is nothing to bill and no invoice was made/.test(line.body) && !/written but not sent yet/.test(line.body) && /A to-do is on the project/.test(line.body), JSON.stringify(line));
  seed({ estimates: [est({ line_items: [{ label: 'Gallery page', qty: 1, unit_cents: 45000 }], subtotal_cents: 45000 })] });
  await quiet(() => ES.extraWorkApproved(STUDIO.id, EST));
  const priced = notices((n) => n.period === `extradone:${EST}`)[0];
  ok('236: approved at a price: the invoice is made and the line says so, in the words every page uses (builder item 818)', db.tables.presence_invoices.length === 1 && priced.body === 'They approved it. A to-do is on the project. Its invoice is written but not sent yet: press Send on it when the work is done.', JSON.stringify(priced));
  ok('236: the words, each case', ES.extraWorkDoneWords(0, false, false) === 'They approved it at $0.00, so there is nothing to bill and no invoice was made. If it should be paid for, send them a priced estimate or an invoice.'
    && ES.extraWorkDoneWords(45000, true, false) === 'They approved it. Its invoice is written but not sent yet: press Send on it when the work is done.'
    && ES.extraWorkDoneWords(45000, false, true) === 'They approved it. A to-do is on the project. Its invoice couldn’t be made just now: open the estimate on the deal and press Bill it as an invoice.');
}

// ═══ 236. the receipt and the thank-you page say what was paid ═══
{
  // a late fee made it $1,025, but the client paid $1,000 through the page they already had open
  const paid = sent({ status: 'paid', paid_at: '2026-11-18T19:00:00Z', amount_cents: 102500, late_fee_cents: 2500, paid_ref: 'pi_older_page' });
  seed({ invoices: [paid], payments: [{ id: 'sp1', stripe_payment_intent: 'pi_older_page', amount: 1000, currency: 'usd', status: 'paid', email: 'jordan@client.example', invoice_id: INV, created_at: '2026-11-18T19:00:00Z' }] });
  await quiet(() => CM.invoicePaidEcho(INV));
  const receipt = world.mail.find((m) => m.to === 'jordan@client.example' && /Payment received/.test(m.subject));
  ok('236: the receipt says the $1,000.00 that was paid, not the invoice’s $1,025.00', !!receipt && /Amount paid/.test(receipt.html) && receipt.html.includes('$1,000.00') && !receipt.html.includes('$1,025.00'), receipt ? receipt.html.slice(0, 600) : JSON.stringify(world.mail.map((m) => m.subject)));
  const line = notices((n) => n.kind === 'invoice_paid')[0];
  ok('236: the studio’s line says it too', !!line && /\(\$1,000\.00\)/.test(line.headline), JSON.stringify(line));
  const t = await res(await PT.handlePayThanks(req('GET', `/public/pay/thanks?paid=${INV}`), cors));
  ok('236: the thank-you page says $1,000.00', t.status === 200 && t.body.data.amount === '$1,000.00', JSON.stringify(t.body));
  // no record of the payment (the daily check found it, or before paid_ref): the invoice's amount, as before
  seed({ invoices: [sent({ status: 'paid', paid_at: '2026-11-18T19:00:00Z', amount_cents: 102500, paid_ref: '' })] });
  await quiet(() => CM.invoicePaidEcho(INV));
  ok('236: with no record of the payment, the receipt says the invoice’s amount, as before', world.mail.some((m) => /Payment received/.test(m.subject) && m.html.includes('$1,025.00')));
  const t2 = await res(await PT.handlePayThanks(req('GET', `/public/pay/thanks?paid=${INV}`), cors));
  ok('236: …and so does the thank-you page', t2.body.data.amount === '$1,025.00');
}

// ═══ 234. "Refunded" compares with the whole invoice ═══
{
  // $1,000: $400 by check, then $600 online, and the $600 given back. $400 was kept.
  const parent = sent({ status: 'paid', paid_at: '2026-11-12T19:00:00Z', amount_cents: 60000, refunded_cents: 60000, paid_method: '' });
  const part = invoice({ id: INV2, number: null, title: 'Part payment — Balance at launch', amount_cents: 40000, status: 'paid', paid_at: '2026-11-05T12:00:00Z', paid_method: 'check', payment_for: INV });
  const whole = sent({ id: INV3, number: 13, status: 'paid', paid_at: '2026-11-10T19:00:00Z', amount_cents: 50000, refunded_cents: 50000 });
  seed({ invoices: [parent, part, whole] });
  const r = await res(await IL.handleSalesInvoicesList(req('GET', `/sales/invoices?today=${TODAY}`), site, cors));
  const by = (id) => (r.body?.data?.items || []).find((i) => i.id === id);
  ok('234: the Invoices list: paid in parts with the last part given back reads paid, with what the parts came to', r.status === 200 && by(INV).state === 'paid' && by(INV).parts_cents === 40000, JSON.stringify(by(INV)));
  ok('234: …and one given back in full still reads refunded; a row with no parts carries no parts_cents', by(INV3).state === 'refunded' && !('parts_cents' in by(INV3)) && by(INV2).state === 'paid');
  ok('234: partsCentsById adds only paid part payments', JSON.stringify([...MS.partsCentsById([{ payment_for: 'a', status: 'paid', amount_cents: 100 }, { payment_for: 'a', status: 'paid', amount_cents: 50 }, { payment_for: 'a', status: 'void', amount_cents: 999 }, { payment_for: null, status: 'paid', amount_cents: 7 }])]) === JSON.stringify([['a', 150]]));
  // the client's portal reads the same
  const clientSite = { id: '77777777-7777-4777-8777-777777777777', client_id: CUSTOMER_CLIENT, status: 'live', edition: 'presence' };
  const cb = await res(await CD.handleClientBilling(req('GET', '/client/billing'), clientSite, { kind: 'client', userId: 'u', email: 'jordan@client.example' }, cors));
  const mine = (cb.body?.data?.invoices || []).find((i) => i.id === INV);
  ok('234: the client’s portal: the same invoice reads paid, and carries parts_cents for the page’s own copy of the rule', cb.status === 200 && !!mine && mine.state === 'paid' && mine.parts_cents === 40000 && MS.moneyState(mine, TODAY) === 'paid', JSON.stringify(mine));
}

// ═══ 234. a changed line keeps its price each; a price each alone is no change ═══
{
  const c = IC.cleanLines([{ label: 'Design hours', qty: 3, unit_cents: 10000, amount_cents: 30000 }, { label: 'Hours', qty: 2.5, unit_cents: 9999, amount_cents: 25000 }, { label: 'Less deposit #0011', qty: 1, unit_cents: -15000, amount_cents: -15000 }, { label: 'Set-up', qty: 1, amount_cents: 5000 }]);
  ok('234: a line priced as quantity times price each keeps it; one whose price each doesn’t make its total keeps none; a minus line keeps its minus price', c.ok && c.lines[0].unit_cents === 10000 && !('unit_cents' in c.lines[1]) && c.lines[2].unit_cents === -15000 && !('unit_cents' in c.lines[3]), JSON.stringify(c));
  const was = { status: 'open', title: 'Spring changes', description: '', due_date: null, amount_cents: 25000, lines: [{ label: 'Design hours', qty: 2, amount_cents: 20000 }, { label: 'Set-up', qty: 1, amount_cents: 5000 }] };
  const same = IC.validateInvoiceEdit({ title: 'Spring changes', lines: [{ label: 'Design hours', qty: 2, unit_cents: 10000, amount_cents: 20000 }, { label: 'Set-up', qty: 1, unit_cents: 5000, amount_cents: 5000 }], amount_cents: 25000 }, was, 0, TODAY);
  ok('234: the same lines sent back with a price each are no change, so nothing is re-sent', same.ok && same.changes.length === 0, JSON.stringify(same));
  const more = IC.validateInvoiceEdit({ title: 'Spring changes', lines: [{ label: 'Design hours', qty: 3, unit_cents: 10000, amount_cents: 30000 }, { label: 'Set-up', qty: 1, unit_cents: 5000, amount_cents: 5000 }], amount_cents: 35000 }, was, 0, TODAY);
  ok('234: a third design hour is a change of lines and amount, and the price each is kept', more.ok && more.changes.map((x) => x.field).sort().join(',') === 'amount_cents,lines' && more.patch.amount_cents === 35000 && more.patch.lines[0].unit_cents === 10000 && more.patch.lines[0].amount_cents === 30000, JSON.stringify(more));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.log('FAILED:'); for (const r of results.filter((x) => !x.p)) console.log('  ' + r.n); Deno.exit(1); }
