// ── Two invoices for one deposit can both be paid (sales item 398) ───────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/invoice_replace_398_test.mjs
// The question about a second invoice said "both links stay payable until one is paid". Nothing switches the other one off,
// so a client could pay twice. It says both can be paid now, names every open one, and offers Replace it: the old one is
// voided with its link, and the new one goes in its place, for the number that was shown. Stripe, the mail service and the
// database are stand-ins. Every name is made up.
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_398'); Deno.env.set('RESEND_KEY', 'test-resend-key'); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T20:00:00Z', { ticking: true });
const db = installFakePostgrest({ columns: true, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
let mails = [], on = new Set(), n = 0, prices = {}, cents = {}, stripeOff = false, onLink = null; const inner = globalThis.fetch;
const jres = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url), p = new URLSearchParams(String(init.body || ''));
  if (u.hostname === 'api.resend.com') { mails.push(JSON.parse(String(init.body)).subject); return jres({ id: 'm' }); }
  if (u.pathname.endsWith('/rpc/rate_hit')) return jres(true);
  if (u.hostname !== 'api.stripe.com') return inner(input, init);
  const path = u.pathname.replace('/v1/', '');
  if (path.startsWith('payment_links/')) { const x = path.split('/')[1]; if (stripeOff) return jres({ error: { message: 'down' } }, 500); if (p.get('active') === 'true') on.add(x); else on.delete(x); return jres({ id: x }); }
  if (path === 'prices') { const x = 'price_' + (++n); prices[x] = Number(p.get('unit_amount')); return jres({ id: x }); }
  const x = 'plink_' + (++n); on.add(x); cents[x] = prices[p.get('line_items[0][price]')]; if (onLink) { const f = onLink; onLink = null; await f(); }
  return jres({ id: x, url: 'https://pay.example/' + x });
};
let pass = 0, fail = 0;
const ok = (t, c, note = '') => { if (c) { pass++; console.log('PASS ', t); } else { fail++; console.log('FAIL ', t, typeof note === 'string' ? note : JSON.stringify(note)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const id = (p, k) => `${p}0000000-0000-4000-8000-${String(k).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), OLD = id('c', 1), WHO = id('d', 2);
const site = { id: SITE, client_id: id('d', 1), status: 'live', edition: 'presence' }, ME = { kind: 'staff', userId: id('f', 1), email: 'owner@studio.test', jwt: 'j', requestId: 't' };
const inv = (k, o) => ({ id: id('c', k), site_id: SITE, deal_id: DEAL, customer_client_id: null, title: 'Deposit', description: 'Deposit', number: k, amount_cents: 5000, currency: 'usd', purpose: 'deposit', status: 'open', due_date: null, link_gen: 0, stripe_url: 'https://pay.example/plink_old' + k, stripe_payment_link_id: 'plink_old' + k, payment_for: null, recurring_id: null, processing_since: null, paid_at: null, first_sent_at: '2026-12-10T00:00:00Z', refunded_cents: 0, late_fee_cents: 0, lines: null, deleted_at: null, created_at: `2026-12-1${k}T00:00:00Z`, updated_at: '2026-12-10T00:00:00Z', ...o });
const cost = (o) => ({ id: id('7', 1), site_id: SITE, deal_id: DEAL, customer_client_id: null, label: 'Domain', amount_cents: 1800, spent_on: '2026-12-10', receipt_media_id: null, bill: true, invoice_id: null, note: '', deleted_at: null, created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z', ...o });
const seed = ({ invoices = [inv(1)], costs = [], proposals = [] } = {}) => { mails = []; stripeOff = false; onLink = null; on = new Set(invoices.map((i) => i.stripe_payment_link_id).filter(Boolean)); db.reset({
  presence_sites: [site], presence_settings: [], presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }], presence_locations: [],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Corner Café', stage: 'won', contact_id: WHO, converted_client_id: null, converted_site_id: null, deleted_at: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }],
  presence_contacts: [{ id: WHO, site_id: SITE, name: 'Sam Lee', email: 'sam@client.test', deleted_at: null }],
  presence_invoices: invoices, presence_proposals: proposals, presence_customer_costs: costs, presence_money_returns: [], presence_deal_events: [], presence_plan_notices: [], presence_contracts: [], clients: [] }); };
const bill = async (b, me = ME) => { const r = await S.handleSalesInvoice(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ purpose: 'deposit', ...b }) }), site, me, DEAL, {}); return { status: r.status, body: await r.json() }; };
const all = () => db.tables.presence_invoices.filter((i) => !i.deleted_at), open = () => all().filter((i) => i.status === 'open'), old = () => all().find((i) => i.id === OLD);
const untouched = () => all().length === 1 && old().status === 'open' && on.has('plink_old1') && on.size === 1 && !mails.length;

// ═══ what the question says ═══
seed();
let r = await bill({ amount_cents: 11333 });
ok('a second deposit: it says both can be paid, never that paying one closes the other', r.status === 409 && /both can be paid/.test(r.body.message) && !/until one is paid/.test(r.body.message), r.body);
r = await bill({ amount_cents: 5000 });
ok('…the same for one of the same amount', r.status === 409 && r.body.error === 'already_open' && /both can be paid/.test(r.body.message), r.body);
r = await bill({ amount_cents: 11333, send: false });
ok('…and for one saved without sending', r.status === 409 && /both can be paid/.test(r.body.message), r.body);
seed({ invoices: [inv(1), inv(2, { amount_cents: 7500 }), inv(3, { status: 'void' }), inv(4, { purpose: 'service', amount_cents: 9900 })] });
r = await bill({ amount_cents: 11333 });
ok('two open: both are named, and all of them can be paid', /2 open deposit requests/.test(r.body.message) && /\$75\.00/.test(r.body.message) && /\$50\.00/.test(r.body.message) && /all 3 can be paid/.test(r.body.message), r.body.message);
ok('…and both are handed to the page, the newest first', same((r.body.open_invoices || []).map((i) => [i.id, i.amount_cents]), [[id('c', 2), 7500], [OLD, 5000]]) && r.body.open_invoice.id === id('c', 2), r.body.open_invoices);

// ═══ Replace it ═══
seed();
r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD });
ok('Replace it first says what happens, with both numbers, and changes nothing', r.status === 409 && r.body.error === 'replace_check' && r.body.amount_cents === 11333 && /\$50\.00/.test(r.body.message) && /\$113\.33/.test(r.body.message) && /voided/.test(r.body.message) && untouched(), [r, all().length]);
r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD, expect_cents: 11333 });
ok('yes: the old one is voided and its link is off', r.status === 201 && old().status === 'void' && !on.has('plink_old1'), [r, [...on]]);
ok('…the new one is the only one open, with the only live link, for $113.33', open().length === 1 && open()[0].amount_cents === 11333 && open()[0].purpose === 'deposit' && same([...on], [open()[0].stripe_payment_link_id]) && cents[[...on][0]] === 11333, [open(), [...on]]);
ok('…it is emailed once, and the answer says what it replaced', mails.length === 1 && r.body.emailed === true && r.body.replaced?.id === OLD && r.body.replaced?.link_live === false, [mails, r.body.replaced]);
ok('…the deal’s history has both', same(db.tables.presence_deal_events.map((e) => e.kind).sort(), ['invoice_sent', 'invoice_voided']), db.tables.presence_deal_events.map((e) => e.kind));
r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD, expect_cents: 11333 });
ok('the same yes again, its answer lost: asked, and nothing more is made or sent', r.status === 409 && open().length === 1 && mails.length === 1, [r.body, open().length]);

seed(); stripeOff = true;
r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD, expect_cents: 11333 });
ok('Stripe wouldn’t switch the old link off: it says so', old().status === 'void' && r.body.replaced?.link_live === true, [r.status, r.body.replaced]);

seed({ invoices: [inv(1), inv(2, { amount_cents: 7500 })] });
r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: id('c', 2), expect_cents: 11333 });
ok('two open: only the one picked goes', r.status === 201 && old().status === 'void' && open().length === 2, open().map((i) => i.amount_cents));
seed({ invoices: [inv(1), inv(2, { amount_cents: 11333 })] });
r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD, expect_cents: 11333 });
ok('one made since the form was read, for the same $113.33: asked about first, or the client gets two', r.status === 409 && r.body.error === 'already_open' && r.body.newest_id === id('c', 2) && all().length === 2 && open().length === 2 && on.size === 2 && !mails.length, [r, all().length, mails]);

// ═══ the sums ═══
const accepted = [{ id: id('e', 1), site_id: SITE, deal_id: DEAL, title: 'Website', status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 60000 }], subtotal_cents: 60000, decided_at: '2026-11-20T12:00:00Z', created_at: '2026-11-18T12:00:00Z', deleted_at: null }];
seed({ invoices: [inv(1, { purpose: 'service', title: 'Invoice', amount_cents: 11800 })], costs: [cost({ invoice_id: OLD })], proposals: accepted });
r = await bill({ purpose: 'service', replace_id: OLD, newest_id: OLD });
ok('left blank: what the old one billed is free again, and the cost on it comes along ($600.00 and $18.00)', r.body.amount_cents === 61800 && /\$618\.00/.test(r.body.message) && /\$18\.00 in costs/.test(r.body.message), r.body);
r = await bill({ purpose: 'service', replace_id: OLD, newest_id: OLD, expect_cents: 61800 });
ok('…and that is what is billed, the cost on the new one', r.status === 201 && open()[0]?.amount_cents === 61800 && same(open()[0].lines.map((l) => l.amount_cents), [60000, 1800]) && db.tables.presence_customer_costs[0].invoice_id === open()[0].id, [open(), db.tables.presence_customer_costs]);

// ═══ what can't be replaced ═══
for (const [what, o, extra, says] of [
  ['a bank payment on its way', { processing_since: '2026-12-20T00:00:00Z' }, [], /on its way/],
  ['part of it paid', {}, [inv(2, { payment_for: OLD, status: 'paid', amount_cents: 2000, stripe_url: null, stripe_payment_link_id: null })], /\$20\.00/],
  ['already paid', { status: 'paid', paid_at: '2026-12-20T00:00:00Z' }, [], /isn’t open/],
  ['the other kind', { purpose: 'service' }, [], /isn’t open/],
]) {
  seed({ invoices: [inv(1, o), ...extra] }); const before = all().length;
  r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD, expect_cents: 11333 });
  ok(`${what}: refused, said, and nothing made or voided`, r.status === 409 && says.test(r.body.message || '') && all().length === before && old().status !== 'void' && !mails.length, r);
}
seed(); r = await bill({ amount_cents: 11333, replace_id: id('c', 9), newest_id: OLD, expect_cents: 11333 });
ok('one that isn’t this deal’s: refused', r.status === 409 && untouched(), r);

// ═══ the right to void (Dec 22: a seat that may only make invoices could void one from here) ═══
const seat = (role) => ({ kind: 'client', userId: id('f', 2), email: 'pat@studio.test', jwt: 'j', requestId: 't', member: { site_id: SITE, role, cleared: false } });
seed(); const from = db.log.length;
r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD, expect_cents: 11333 }, seat('business_staff'));
const gate = await (await (await import('../../supabase/functions/presence/lib/member_gate.ts')).memberWriteGate(new Request('https://fn.test/x', { method: 'POST' }), `/sales/invoices/${OLD}/void`, 'POST', seat('business_staff').member, {})).json();
ok('a seat that can’t void can’t replace: the words Void gives, and nothing changes', r.status === 403 && same(r.body, gate) && untouched(), r);
ok('…said before anything of the old invoice is read', !JSON.stringify(db.log.slice(from)).includes(OLD), db.log.slice(from));
r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD }, seat('business_staff'));
ok('…and the first press, before any yes, tells it nothing of the old one', r.status === 403 && !/50/.test(r.body.message), r);
r = await bill({ amount_cents: 11333, force: true, newest_id: OLD, expect_cents: 11333 }, seat('business_staff'));
ok('…it can still send another', r.status === 201 && open().length === 2, r);
seed(); r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD, expect_cents: 11333 }, seat('business_owner'));
ok('the business’s owner can replace', r.status === 201 && old().status === 'void', r);

// ═══ which one, by name ═══
const page = { purpose: 'service', title: 'Extra page', amount_cents: 30000, number: 42 };
seed({ invoices: [inv(1, page)] });
r = await bill({ purpose: 'service', amount_cents: 32500 });
ok('the button has its number, title and sum', r.body.open_invoices?.[0]?.name === 'invoice #0042, Extra page, $300.00' && r.body.open_invoices[0].can_replace === true, r.body.open_invoices);
r = await bill({ purpose: 'service', amount_cents: 32500, replace_id: OLD, newest_id: OLD });
ok('…and so does the question', r.body.message === 'Invoice #0042, Extra page, $300.00, is voided, its link stops working, and this one for $325.00 takes its place.', r.body.message);
seed({ invoices: [inv(1, { ...page, number: null, stripe_url: null, stripe_payment_link_id: null, first_sent_at: null })] });
r = await bill({ purpose: 'service', amount_cents: 32500, replace_id: OLD, newest_id: OLD });
ok('one never sent has no number: its sum and title', r.body.message === 'Invoice for $300.00, Extra page, was never sent. It is voided, and this one for $325.00 takes its place.', r.body.message);

// ═══ never a repeating invoice or a plan's part ═══
const at = '2026-12-05T10:00:00.123456+00:00';
for (const [what, o, extra, says] of [
  ['a monthly invoice', { title: 'Website care', number: 7, amount_cents: 15000, recurring_id: id('9', 1), recurring_for: '2026-12-01' }, [], 'Invoice #0007, Website care, $150.00, is a repeating invoice, so use Change or Void on that invoice itself. Nothing was sent.'],
  ['a part signing made', { title: 'Part 2 of 3', number: 8, created_by: 'payment-plan' }, [], 'Invoice #0008, Part 2 of 3, $50.00, is part of a payment plan, so use Change or Void on that invoice itself. Nothing was sent.'],
  ['…one renamed since', { title: 'Second half', number: 8, created_by: 'payment-plan' }, [], /is part of a payment plan/],
  ['a part set to go by itself', { title: 'Balance', number: 8, send_on_due: true }, [], /is part of a payment plan/],
  ['a part of a plan set up on the deal (its parts are saved together)', { title: 'Balance', number: 8, created_at: at }, [inv(2, { title: 'Deposit', created_at: at, status: 'paid', paid_at: at })], /is part of a payment plan/],
  ['…its other part voided since', { title: 'Balance', number: 8, created_at: at }, [inv(2, { title: 'Deposit', created_at: at, status: 'void' })], /is part of a payment plan/],
]) {
  seed({ invoices: [inv(1, { purpose: 'service', ...o }), ...extra] }); const before = all().length;
  r = await bill({ purpose: 'service', amount_cents: 30000, title: 'Extra page' });
  ok(`${what}: the page isn’t offered Replace for it`, r.status === 409 && r.body.open_invoices?.find((i) => i.id === OLD)?.can_replace === false, r.body);
  for (const expect_cents of [undefined, 30000]) {
    r = await bill({ purpose: 'service', amount_cents: 30000, title: 'Extra page', replace_id: OLD, newest_id: OLD, expect_cents });
    ok(`…and refused if asked for anyway${expect_cents ? ', with the yes' : ''}`, r.status === 409 && r.body.error === 'conflict' && (typeof says === 'string' ? r.body.message === says : says.test(r.body.message)) && old().status === 'open' && all().length === before && !mails.length, r.body);
  }
}
seed(); const real = globalThis.fetch; let done = false;
globalThis.fetch = async (input, init = {}) => {   // paid between the look and the void
  const u = String(typeof input === 'string' ? input : input.url);
  if (!done && init.method === 'POST' && u.includes('/presence_invoices')) { done = true; const x = await real(input, init); Object.assign(old(), { status: 'paid', paid_at: '2026-12-21T20:00:00Z' }); return x; }
  return real(input, init);
};
r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD, expect_cents: 11333 }); globalThis.fetch = real;
ok('paid in that very moment: the new one is taken back before it has a link, and nothing goes', done && r.status === 409 && open().length === 0 && old().status === 'paid' && !mails.length && [...on].every((x) => x === 'plink_old1'), [r, open(), [...on]]);
for (const table of ['presence_customer_costs', 'presence_invoices']) { seed(); db.fail.add(table); r = await bill({ amount_cents: 11333, replace_id: OLD, newest_id: OLD, expect_cents: 11333 }); db.fail.clear(); ok(`${table} can’t be read: nothing is sent or voided`, r.status === 502 && untouched(), r); }

console.log(`\n════ REPLACE AN INVOICE (sales 398): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
