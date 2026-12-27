// ── A Change form left open never puts an old amount back (sales item 405) ──────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/change_left_open_405_test.mjs
// Changing only the title sent the amount and the lines the form opened with, so a late fee added since came off
// for good and the client was emailed the old amount. The page now says what it opened with. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T20:00:00Z', { ticking: true });
const db = installFakePostgrest({ columns: true });
const { validateInvoiceEdit } = await import('../../supabase/functions/presence/lib/invoice_changes.ts');
const { handleInvoiceEdit } = await import('../../supabase/functions/presence/routes/invoice_changes.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const L = (label, amount_cents, o = {}) => ({ label, qty: 1, amount_cents, ...o });
const FEE = L('Late fee (added 2026-12-20)', 1500);
const two = [L('Design', 10000), L('Photos', 5000)];
const row = (o = {}) => ({ status: 'open', title: 'December', description: '', due_date: '2026-12-10', amount_cents: 16500, late_fee_cents: 1500, lines: [...two, FEE], ...o });
const opened = { title: 'December', amount_cents: 15000, lines: two };
const edit = (b, i = row(), parts = 0) => validateInvoiceEdit(b, i, parts, '2026-12-21');

// ── the rule ──
let e = edit({ title: 'December work', amount_cents: 15000, lines: two, opened });
ok('only the title changed: it saves, and the late fee added since stays', e.ok && same(e.changes.map((c) => c.field), ['title']) && !('amount_cents' in e.patch) && !('lines' in e.patch) && !('late_fee_cents' in e.patch), e);
e = edit({ title: 'December', description: 'Thank you', due_date: '2026-12-31', amount_cents: 15000, lines: two, opened });
ok('only the note and the due date: the same', e.ok && same(e.changes.map((c) => c.field), ['description', 'due_date']), e);
e = edit({ title: 'December', amount_cents: 17000, lines: [L('Design', 12000), two[1]], opened });
ok('a line changed as well: refused, saying both amounts', !e.ok && e.error === 'invoice_moved' && /\$165\.00 now, not \$150\.00/.test(e.message) && /Nothing was saved/.test(e.message), e);
e = edit({ title: 'December', amount_cents: 17000, lines: [L('Design', 12000), two[1]] });
ok('a page from before the release says nothing of what it opened with: as today', e.ok && e.patch.amount_cents === 17000, e);
e = edit({ title: 'December', amount_cents: 17000, lines: [L('Design', 12000), two[1]], opened }, row({ amount_cents: 15000, late_fee_cents: 0, lines: two }));
ok('nothing moved: the new amount saves', e.ok && e.patch.amount_cents === 17000, e);
e = edit({ title: 'December', amount_cents: 15000, lines: [L('Design', 9000), L('Photos', 6000)], opened }, row({ amount_cents: 15000, late_fee_cents: 0, lines: [L('Design', 8000), L('Photos', 7000)] }));
ok('the same amount in other lines has moved too', !e.ok && e.error === 'invoice_moved' && /lines/.test(e.message), e);
e = edit({ title: 'New name', amount_cents: 15000, lines: two, opened }, row({ amount_cents: 11500 }), 5000);
ok('part of it was paid since: the title still saves', e.ok && same(e.changes.map((c) => c.field), ['title']), e);

ok('…in words short enough for Pipeline to show (under 160 characters)', edit({ title: 'December', amount_cents: 1, opened: { title: 'December', amount_cents: 123456789 } }, row({ amount_cents: 987654321 })).message.length < 160);

// one amount, no lines kept: a late fee writes two
const plain = { title: 'Logo', amount_cents: 15000, lines: null };
const moved1 = row({ title: 'Logo', lines: [L('Logo', 15000), FEE] });
e = edit({ title: 'Logo and card', amount_cents: 15000, lines: null, opened: plain }, moved1);
ok('one plain amount, the title changed: saved, and its line follows with the fee under it', e.ok && !('amount_cents' in e.patch) && same(e.patch.lines?.map((l) => [l.label, l.amount_cents]), [['Logo and card', 15000], [FEE.label, 1500]]), e);
e = edit({ title: 'Logo and card', amount_cents: 15000, lines: [L('Logo and card', 15000, { taxed: false })], opened: { ...plain, lines: [L('Logo', 15000)] } }, moved1);
ok('…and the same from a page that sends the one line', e.ok && !('amount_cents' in e.patch) && e.patch.lines?.[0]?.label === 'Logo and card' && e.patch.lines.length === 2, e);
e = edit({ title: 'Logo', amount_cents: 15000, opened: { title: 'Logo', amount_cents: 15000 }, description: 'Hi' }, moved1);
ok('Pipeline’s form knows only the amount: a note alone saves', e.ok && same(e.changes.map((c) => c.field), ['description']), e);
e = edit({ title: 'Logo', amount_cents: 20000, opened: { title: 'Logo', amount_cents: 15000 } }, moved1);
ok('…and a new amount is refused', !e.ok && e.error === 'invoice_moved', e);

// tax worked out here rides the stored lines only
const tl = [L('Design', 10000, { taxed: true }), L('Tax (10%)', 1000, { tax_pct: 10 })];
e = edit({ title: 'Renamed', amount_cents: 11000, tax_pct: 10, lines: [L('Design', 10000, { taxed: true })], opened: { title: 'December', amount_cents: 11000, lines: tl } }, row({ amount_cents: 12500, lines: [...tl, FEE] }));
ok('with tax: the title alone saves, tax and fee as they are', e.ok && same(e.changes.map((c) => c.field), ['title']) && !('lines' in e.patch), e);
e = edit({ title: 'December', amount_cents: 10000, lines: [L('Design', 10000, { taxed: false })], opened: { title: 'December', amount_cents: 11000, lines: tl } }, row({ amount_cents: 12500, lines: [...tl, FEE] }));
ok('…the tax unticked is a change of money: refused', !e.ok && e.error === 'invoice_moved', e);
// its fee line rides along when the form opened with one
e = edit({ title: 'Renamed', amount_cents: 16500, lines: [...two, FEE], opened: { title: 'December', amount_cents: 16500, lines: [...two, FEE] } }, row({ amount_cents: 15000, late_fee_cents: 0, late_fee_waived_at: '2026-12-21T00:00:00Z', lines: two }));
ok('a fee waived since stays waived when only the title changed', e.ok && same(e.changes.map((c) => c.field), ['title']), e);

// ── the route ──
const SITE = 'a0000000-0000-4000-8000-000000000001', INV = 'c0000000-0000-4000-8000-000000000001';
const site = { id: SITE, client_id: null, status: 'live', edition: 'presence' }, me = { kind: 'client', userId: 'f0000000-0000-4000-8000-000000000001', email: 'owner@studio.test', requestId: 't' };
const seed = (o = {}) => db.reset({ presence_sites: [site], presence_deal_events: [], presence_settings: [], presence_deal_costs: [], presence_invoices: [{ ...row(o), id: INV, site_id: SITE, deal_id: null, customer_client_id: null, currency: 'usd', purpose: 'service', stripe_url: null, stripe_payment_link_id: null, paid_at: null, paid_method: null, paid_note: null, payment_for: null, processing_since: null, number: 12, link_gen: 0, first_sent_at: null, refunded_cents: 0, dispute_status: null, late_fee_waived_at: null, client_says_paid: null, said_paid_refused: 0, send_on_due: false, deleted_at: null, created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-20T00:00:00Z' }] });
const patch = async (b) => { const r = await handleInvoiceEdit(new Request('https://fn.test/x?today=2026-12-21', { method: 'PATCH', body: JSON.stringify(b) }), site, me, INV, {}); return { status: r.status, body: await r.json(), row: db.tables.presence_invoices[0] }; };
seed();
let r = await patch({ title: 'December work', amount_cents: 15000, lines: two, opened });
ok('route: the title saves; the amount, its lines and the late fee are as they were', r.status === 200 && r.row.title === 'December work' && r.row.amount_cents === 16500 && r.row.lines.length === 3 && r.row.late_fee_cents === 1500 && !r.row.late_fee_waived_at, [r.status, r.body, r.row]);
seed();
r = await patch({ title: 'X', amount_cents: 17000, lines: [L('Design', 12000), two[1]], opened });
ok('route: a new amount is refused, nothing is saved, and it answers what the invoice is now', r.status === 409 && r.body.error === 'invoice_moved' && r.body.now?.amount_cents === 16500 && r.body.now?.lines?.length === 3 && r.row.title === 'December', r.body);
// a late fee landing between the read and the write of a change of words on a line
seed({ amount_cents: 15000, late_fee_cents: 0, lines: two });
const inner = globalThis.fetch; let once = true;
globalThis.fetch = async (u, i = {}) => { if (once && (i.method || '') === 'PATCH' && String(u).includes('presence_invoices')) { once = false; Object.assign(db.tables.presence_invoices[0], { amount_cents: 16500, late_fee_cents: 1500, lines: [...two, FEE] }); } return inner(u, i); };
r = await patch({ title: 'December', amount_cents: 15000, lines: [L('Design work', 10000), two[1]], opened });
globalThis.fetch = inner;
ok('route: a fee landing inside the save keeps its line: the change is refused', r.status === 409 && r.row.lines.length === 3, [r.status, r.row.lines]);

console.log(`\n════ A CHANGE FORM LEFT OPEN (sales 405): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
