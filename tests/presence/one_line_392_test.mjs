// ── An invoice with one line keeps it (sales item 392) ───────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/one_line_392_test.mjs
// One line of 3 at $10 was saved as "Invoice", 1 at $30: the typed words and the 3 were gone. The page's part is
// tests/e2e/one-line-392.spec.ts. "Save without sending" is used, so nothing reaches Stripe. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T20:00:00Z', { ticking: true });
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_392');
const db = installFakePostgrest({ columns: true });
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const { validateInvoiceEdit } = await import('../../supabase/functions/presence/lib/invoice_changes.ts');
const { linesWithoutFee } = await import('../../supabase/functions/presence/routes/invoice_changes.ts');
const { invoiceLines } = await import('../../supabase/functions/presence/lib/documents.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const SITE = 'a0000000-0000-4000-8000-000000000001', DEAL = 'b0000000-0000-4000-8000-000000000001';
const site = { id: SITE, client_id: 'd0000000-0000-4000-8000-000000000001', status: 'live', edition: 'presence' }, me = { kind: 'client', userId: 'f0000000-0000-4000-8000-000000000001', email: 'owner@studio.test', requestId: 't' };
const bill = async (b) => {
  db.reset({ presence_sites: [site], presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'won', deleted_at: null, contact_id: null, converted_client_id: null, converted_site_id: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }], presence_proposals: [], presence_invoices: [], presence_money_returns: [], presence_deal_events: [], presence_plan_notices: [], presence_contracts: [], presence_contacts: [], presence_locations: [], presence_identity: [], presence_settings: [], presence_customer_costs: [] });
  const r = await S.handleSalesInvoice(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ purpose: 'service', send: false, ...b }) }), site, me, DEAL, {});
  return { status: r.status, body: await r.json(), row: db.tables.presence_invoices[0] };
};
const line = { label: 'Photo prints', qty: 3, unit_cents: 1000, amount_cents: 3000 };
let r = await bill({ amount_cents: 3000, title: 'Photo prints', lines: [line] });
ok('one line of 3 at $10 is kept: its words, the 3 and the $10', r.status === 201 && same([r.row?.lines?.length, r.row?.lines?.[0]?.label, r.row?.lines?.[0]?.qty, r.row?.lines?.[0]?.unit_cents, r.row?.lines?.[0]?.amount_cents], [1, 'Photo prints', 3, 1000, 3000]), [r.status, r.row?.lines]);
ok('…and that is what the customer’s invoice prints, never the note', same(invoiceLines({ ...r.row, description: 'Thank you' }, 3000).map((l) => [l.label, l.qty]), [['Photo prints', 3]]));
r = await bill({ amount_cents: 4000, lines: [line] });
ok('a line that isn’t the amount is refused, as with two', r.status === 422 && !r.row, r.body);
r = await bill({ amount_cents: 3000, title: 'Photos' });
ok('an amount with no line stays a plain amount', r.status === 201 && !r.row.lines, r.row?.lines);

// ── Change ──
const inv = (o = {}) => ({ status: 'open', title: 'Photo prints', description: '', due_date: null, amount_cents: 3000, lines: [line], ...o });
const edit = (b, i = inv(), parts = 0) => validateInvoiceEdit(b, i, parts, '2026-12-21');
let e = edit({ title: 'Photo prints', amount_cents: 3000, lines: [line] });
ok('Change with nothing changed: nothing changes', e.ok && e.changes.length === 0 && !('lines' in e.patch), e);
e = edit({ title: 'Prints for the shop' });
ok('a page that changes only the title: the line that was the title follows it, still 3 at $10', e.ok && e.patch.lines?.[0]?.label === 'Prints for the shop' && e.patch.lines[0].qty === 3 && same(e.changes.map((c) => c.field), ['title']), e);
e = edit({ title: 'Prints for the shop' }, inv({ title: 'December' }));
ok('…a line with words of its own keeps them', e.ok && !('lines' in e.patch), e);
e = edit({ title: 'Prints for the shop' }, inv({ amount_cents: 1000 }), 2000);
ok('…and with part of it paid, the title changes and the line stays', e.ok && e.patch.title === 'Prints for the shop' && !('lines' in e.patch) && !('amount_cents' in e.patch), e);
e = edit({ amount_cents: 5000 });
ok('a new amount for 3 of something, from a page without the lines: refused, since the line wouldn’t add up', !e.ok && /lines/.test(e.message), e);
e = edit({ amount_cents: 5000 }, inv({ lines: [{ label: 'Photo prints', qty: 1, unit_cents: 3000, amount_cents: 3000 }] }));
ok('…for one of something, the line follows the amount', e.ok && e.patch.amount_cents === 5000 && same([e.patch.lines?.[0]?.amount_cents, e.patch.lines?.[0]?.unit_cents], [5000, 5000]), e);

// Dec 22: Pipeline changed $500.00 to $400.00 before the line followed it, so the line still says $500.00
const cut = inv({ title: 'Website', amount_cents: 40000, lines: [{ label: 'Website', qty: 1, amount_cents: 50000 }] }), opened = { title: cut.title, amount_cents: 40000, lines: cut.lines };
e = edit({ title: 'New website', amount_cents: 50000, lines: [{ label: 'New website', qty: 1, amount_cents: 50000, taxed: false }], opened }, cut);
ok('only the title changed, from a page that shows the old line: the amount stays $400.00', e.ok && e.patch.title === 'New website' && !('amount_cents' in e.patch) && same(e.changes.map((c) => c.field), ['title']), e);
ok('…and the line comes down to it', e.patch.lines?.[0]?.amount_cents === 40000, e.patch.lines);
e = edit({ title: 'New website', opened }, cut);
ok('…the same from a page that says nothing of the money', e.ok && !('amount_cents' in e.patch) && e.patch.lines?.[0]?.amount_cents === 40000, e);
e = edit({ title: 'Website', amount_cents: 45000, lines: null, opened }, cut);
ok('a new amount is still taken', e.ok && e.patch.amount_cents === 45000 && e.patch.lines === null, e);
e = edit({ title: 'Website', amount_cents: 60000, lines: [{ label: 'Website', qty: 1, amount_cents: 60000, taxed: false }], opened }, cut);
ok('…and a new amount on the line', e.ok && e.patch.amount_cents === 60000, e);
e = edit({ title: 'Website', opened }, cut);
ok('…and nothing changed changes nothing', e.ok && !e.changes.length, e);

const taxed = [{ ...line, taxed: true }, { label: 'Tax (10%)', qty: 1, amount_cents: 300, tax_pct: 10 }];
e = edit({ title: 'Photo prints', amount_cents: 3000, lines: [{ ...line, taxed: false }] }, inv({ amount_cents: 3300, lines: taxed }));
ok('taking the tax off 3 of something leaves the 3', e.ok && e.patch.amount_cents === 3000 && e.patch.lines?.[0]?.qty === 3, e);

// ── a late fee taken off ──
const fee = { label: 'Late fee (added 2026-12-20)', qty: 1, amount_cents: 500 };
ok('waiving a late fee leaves the one line as it was', same(linesWithoutFee([line, fee], 500)?.map((l) => [l.label, l.qty, l.unit_cents]), [['Photo prints', 3, 1000]]), linesWithoutFee([line, fee], 500));
const only = { label: 'Cost: Domain renewal', qty: 1, amount_cents: 1323 };
ok('427: waiving it leaves a cost’s own line, which says the cost is billed', same(linesWithoutFee([only, fee], 500)?.map((l) => [l.label, l.amount_cents]), [['Cost: Domain renewal', 1323]]), linesWithoutFee([only, fee], 500));
ok('…and a plain amount goes back to being one', linesWithoutFee([{ label: 'Invoice', qty: 1, amount_cents: 3000 }, fee], 500) === null);

console.log(`\n════ ONE LINE IS KEPT (sales 392): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
