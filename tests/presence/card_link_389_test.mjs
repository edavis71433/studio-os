// ── Sales 389: a card link is never left asking for an old amount ───────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/card_link_389_test.mjs
// Send makes the card link at Stripe, then saves it. A payment recorded (or the amount changed) in that moment left a $1,000.00
// link on an invoice with $600.00 left, and emailed it. Now the link is kept only while the amount is still the one it was made
// for; if not, it is switched off and nothing goes. And a payment recorded just after a link was saved sees that link.
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_389'); Deno.env.set('RESEND_KEY', 'test-resend-key'); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T20:00:00Z', { ticking: true });
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']], email_outbox: [['id']], presence_deal_events: [['id']] } });   // the last two: their primary key
let refuse = false, mails = 0, off = [], prices = {}, meanwhile = null, n = 0; const byKey = {}, inner = globalThis.fetch;
const jres = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  if (u.hostname === 'api.resend.com' && refuse) return jres({ name: 'validation_error', message: 'Invalid `to` field.' }, 422);
  if (u.hostname === 'api.resend.com') { mails++; return jres({ id: 'm' }); }
  if (u.pathname.endsWith('/rpc/rate_hit')) return jres(true);
  if (u.hostname !== 'api.stripe.com') return inner(input, init);
  const body = String(init.body || ''), p = new URLSearchParams(body), path = u.pathname.replace('/v1/', ''), key = new Headers(init.headers).get('idempotency-key') || '';
  if (path.startsWith('payment_links/')) { const id = path.split('/')[1], on = p.get('active') === 'true'; off = off.filter((x) => x !== id); if (!on) off.push(id); return jres({ id, active: on }); }
  // Stripe's own rule: the same key answers the same thing, and is refused with other details
  if (byKey[key]) return byKey[key].body === body ? new Response(JSON.stringify(byKey[key].answer), { headers: { 'content-type': 'application/json', 'Idempotent-Replayed': 'true' } }) : jres({ error: { type: 'idempotency_error', message: 'Keys for idempotent requests can only be used with the same parameters they were first used with.' } }, 400);
  let answer;
  if (path === 'prices') { answer = { id: 'price_' + (++n) }; prices[answer.id] = Number(p.get('unit_amount')); }
  else { answer = { id: 'plink_' + (++n), url: 'https://pay.example/' + n }; answer.cents = prices[p.get('line_items[0][price]')]; }
  byKey[key] = { body, answer };
  if (path === 'payment_links' && meanwhile) { const f = meanwhile; meanwhile = null; await f(); }
  return jres(answer);
};
let pass = 0, fail = 0;
const ok = (t, c, note = '') => { if (c) { pass++; console.log('PASS ', t); } else { fail++; console.log('FAIL ', t, typeof note === 'string' ? note : JSON.stringify(note)); } };
const P = '../../supabase/functions/presence';
const [S, PAY, CH] = await Promise.all(['sales', 'invoice_payments', 'invoice_changes'].map((x) => import(`${P}/routes/${x}.ts`)));
const SITE = '11111111-1111-4111-8111-111111111111', DEAL = 'dddddddd-0000-4000-8000-000000000001', PERSON = 'eeeeeeee-0000-4000-8000-000000000001', INV = 'ffffffff-0000-4000-8000-000000000001', PART = 'ffffffff-0000-4000-8000-000000000002';
const site = { id: SITE, client_id: 'c0000000-0000-4000-8000-000000000001' }, me = { kind: 'staff', userId: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@studio.test', jwt: 'j', requestId: 't' };
const seed = (over = {}) => { mails = 0; off = []; for (const k of Object.keys(byKey)) delete byKey[k]; meanwhile = null; db.reset({
  presence_sites: [{ ...site }], presence_settings: [{ site_id: SITE }], presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Corner Café', stage: 'won', contact_id: PERSON, converted_client_id: null, deleted_at: null }],
  presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Sam Lee', email: 'sam@client.test', deleted_at: null }],
  presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, title: 'Website', description: 'Website', number: 12, amount_cents: 100000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: null, stripe_payment_link_id: null, link_gen: 0, first_sent_at: null, processing_since: null, payment_for: null, lines: null, late_fee_cents: 0, refunded_cents: 0, deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...over }],
  presence_proposals: [], presence_customer_costs: [], presence_money_returns: [], presence_recurring_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_locations: [], clients: [] }); };
const call = async (fn, b, method = 'POST') => { const r = await fn(new Request('https://fn.test/x?today=2026-12-21', { method, body: JSON.stringify(b) }), site, me, INV, {}); return { status: r.status, body: await r.json() }; };
const send = () => call(S.handleSalesInvoiceSend, {}), record = (dollars) => call(PAY.handleInvoicePayment, { amount_cents: dollars * 100, method: 'check', paid_on: '2026-12-21', email_receipt: false });
const voidIt = async () => { const x = await S.handleSalesInvoiceVoid(site, me, INV, {}); return { status: x.status, body: await x.json() }; };
const row = () => db.tables.presence_invoices.find((i) => i.id === INV);
const linkCents = () => { const a = Object.values(byKey).find((x) => x.answer.id === row().stripe_payment_link_id); return a ? a.answer.cents : null; };

seed(); let rec; meanwhile = async () => { rec = await record(400); };
let r = await send();
ok('a $400.00 check recorded while Send makes the link: $600.00 is left, and one nobody was sent has no link yet', rec.status < 300 && row().amount_cents === 60000 && !row().stripe_url, [rec.status, row().amount_cents, linkCents()]);
ok('…the $1,000.00 link is switched off, nothing is emailed, and it says so', off.length === 1 && mails === 0 && r.status === 409 && /Nothing was sent/.test(r.body.message || ''), [off, mails, r]);
r = await send();
ok('…pressed again it sends the $600.00', r.status === 200 && mails === 1 && r.body.data.amount_cents === 60000 && linkCents() === 60000, r);

seed(); meanwhile = async () => { rec = await call(CH.handleInvoiceChange || CH.handleInvoiceEdit, { amount_cents: 80000 }, 'PATCH'); };
r = await send();
ok('the amount changed to $800.00 while it was being sent: refused, and nothing sent', rec.status === 200 && r.status === 409 && mails === 0 && row().stripe_url === null, [rec, r, row().stripe_url]);
r = await send();
ok('…pressed again it sends the $800.00 (Stripe refuses the old key with a new amount)', r.status === 200 && r.body.warning !== 'link_failed' && mails === 1 && linkCents() === 80000, [r, linkCents()]);

seed(); meanwhile = async () => { await voidIt(); };
r = await send();
ok('voided while it was being sent: the link is switched off and nothing goes', row().status === 'void' && r.status === 409 && mails === 0 && off.length === 1 && !row().stripe_url, [row().status, r, off]);

// Stripe answers the same key with the same link, so a link switched off above came back, was saved and was emailed, dead
const works = () => !!row().stripe_url && !off.includes(row().stripe_payment_link_id) && linkCents() === row().amount_cents;
const edit = (dollars) => call(CH.handleInvoiceChange || CH.handleInvoiceEdit, { amount_cents: dollars * 100 }, 'PATCH');
seed(); meanwhile = async () => { await edit(800); };
await send(); await edit(1000); r = await send();
ok('changed to $800.00 while it was sent, then back to $1,000.00: the link that goes out works', r.status === 200 && mails === 1 && works(), [r.status, mails, off, row().stripe_payment_link_id]);
seed(); meanwhile = async () => { await record(1000); };
await send(); { const x = await PAY.handleInvoicePaymentUndo(new Request('https://fn.test/x', { method: 'DELETE' }), site, me, INV, {}); rec = x.status; }
r = await send();
ok('paid by check while it was sent, then that undone: the link that goes out works', rec === 200 && r.status === 200 && mails === 1 && works(), [rec, r, mails, off]);

seed(); const both = await Promise.all([send(), send()]);
ok('two Sends at once share one link and it stays on', both.every((x) => x.status === 200) && off.length === 0 && linkCents() === 100000, [both.map((x) => x.status), off]);
// sales item 423: its first email goes one time only, whoever writes it
const told = (x) => [x.body.emailed, x.body.double_tap], sentLines = () => db.tables.presence_deal_events.filter((e) => e.kind === 'invoice_sent').length;
ok('…and one email: the second press hears it was sent a moment ago', mails === 1 && both.filter((x) => x.body.emailed === true && !x.body.double_tap).length === 1 && both.filter((x) => x.body.emailed === false && x.body.double_tap === true).length === 1 && sentLines() === 1, [mails, both.map(told), sentLines()]);
row().updated_at = new Date().toISOString(); r = await send();   // as Send wrote it (the stand-in's own clock stands in November)
ok('…a third press right after is a double tap, as it was', mails === 1 && r.body.double_tap === true, [mails, told(r)]);
Object.assign(row(), { updated_at: '2026-12-21T19:00:00Z', first_sent_at: '2026-12-21T19:00:00Z' }); r = await send();   // both an hour old
ok('…an hour later a press sends it again, on purpose', mails === 2 && r.body.emailed === true && r.body.resent === true, [mails, r.body]);
// its first email was refused for good (a typing mistake in the address): the studio puts the address right and presses Send
seed(); refuse = true; r = await send(); refuse = false; const refusedFirst = [r.body.emailed, mails]; Object.assign(row(), { first_sent_at: null, updated_at: '2026-12-21T19:00:00Z' }); r = await send();
ok('its first email was refused, the address is put right: Send sends it', refusedFirst[0] === false && mails === 1 && r.body.emailed === true, [refusedFirst, mails, r.body]);
// it went, and whoever sent it stopped before writing that down: the press says when, writes it down and sends nothing. A second press is on purpose
seed(); await send(); const outbox = () => db.tables.email_outbox; Object.assign(row(), { first_sent_at: null, updated_at: '2026-12-21T18:20:00Z' }); outbox()[0].created_at = '2026-12-21T18:20:00Z'; db.tables.presence_deal_events = []; r = await send();
ok('it went at 10:20 and nobody wrote it down: Send says so and sends nothing more', r.status === 409 && r.body.error === 'already_sent' && r.body.message === 'This already went out at 10:20 AM, so nothing more was sent. Press Send again if they need another copy.' && mails === 1, [mails, r]);
ok('…it is written down now, from the time it went, with its line in the history', Date.parse(row().first_sent_at) === Date.parse('2026-12-21T18:20:00Z') && sentLines() === 1, [row().first_sent_at, sentLines()]);
row().updated_at = '2026-12-21T18:20:00Z'; r = await send();
ok('…and pressed again it sends another copy, with no second line', r.status === 200 && r.body.emailed === true && mails === 2 && sentLines() === 1, [mails, r.body, sentLines()]);
// its link was saved and nothing went, two seconds ago: that is no double tap
seed(); Object.assign(row(), { stripe_url: 'https://pay.example/0', stripe_payment_link_id: 'plink_0', updated_at: new Date().toISOString() }); r = await send();
ok('its link was made a moment ago and nothing went yet: Send sends it, and never says "already sent"', mails === 1 && r.body.emailed === true && r.body.double_tap === false && sentLines() === 1, [mails, r.body, sentLines()]);

// the other order: the link was saved after Record payment read the invoice
for (const [what, press] of [['a part payment', () => record(400)], ['a payment in full', () => record(1000)], ['a change of amount', () => call(CH.handleInvoiceChange || CH.handleInvoiceEdit, { amount_cents: 80000 }, 'PATCH')], ['a void', () => voidIt()]]) {
  seed();
  const real = globalThis.fetch; let done = false;
  globalThis.fetch = async (input, init = {}) => {   // Send lands between their read of the invoice and their save
    const u = String(typeof input === 'string' ? input : input.url);
    if (!done && init.method === 'PATCH' && u.includes('/presence_invoices?id=eq.' + INV)) { done = true; globalThis.fetch = real; await send(); }
    return real(input, init);
  };
  r = await press(); globalThis.fetch = real;
  const live = Object.values(byKey).filter((x) => x.answer.url && !off.includes(x.answer.id)), wrong = live.filter((x) => row().status !== 'open' || x.answer.cents !== row().amount_cents);
  ok(`${what} just after the link was saved never leaves it live at the old amount`, done && wrong.length === 0 && (r.status < 300 || r.status === 409 && !!r.body.message), [r, row().amount_cents, row().status, live.map((x) => x.answer), off]);
}
// sales 389, the two the guard didn't reach: Stripe failed earlier, so the invoice went out and holds no link; Send makes one
// between the read and the save of an Undo or a Waive
for (const [what, press, over, more] of [
  ['Undo of a part payment', async () => { const x = await PAY.handleInvoicePaymentUndo(new Request('https://fn.test/x', { method: 'DELETE' }), site, me, PART, {}); return { status: x.status, body: await x.json() }; }, { amount_cents: 60000, link_gen: 1, first_sent_at: '2026-12-01T10:00:00Z' }, { amount_cents: 40000 }],
  ['Waive the late fee', () => call(CH.handleInvoiceWaiveLateFee, { resend: false }), { amount_cents: 102500, late_fee_cents: 2500, late_fee_waived_at: null, link_gen: 1, first_sent_at: '2026-12-01T10:00:00Z', lines: [{ label: 'Website', qty: 1, amount_cents: 100000 }, { label: 'Late fee (added 2026-12-10)', qty: 1, amount_cents: 2500 }] }, null],
]) {
  seed(); Object.assign(row(), over);
  if (more) db.tables.presence_invoices.push({ ...row(), id: PART, payment_for: INV, status: 'paid', paid_method: 'check', paid_at: '2026-12-10T10:00:00Z', link_gen: 0, lines: null, number: null, ...more });
  const real = globalThis.fetch; let done = false;
  globalThis.fetch = async (input, init = {}) => {
    const u = String(typeof input === 'string' ? input : input.url);
    if (!done && init.method === 'PATCH' && u.includes('/presence_invoices?id=eq.' + INV)) { done = true; globalThis.fetch = real; await send(); }
    return real(input, init);
  };
  r = await press(); globalThis.fetch = real;
  const live = Object.values(byKey).filter((x) => x.answer.url && !off.includes(x.answer.id)), wrong = live.filter((x) => x.answer.cents !== row().amount_cents);
  ok(`${what} while Send saves a link: no link is left asking for the old amount, and it says why`, done && wrong.length === 0 && (r.status < 300 || r.status === 409 && /again|another look/i.test(r.body.message || '')), [r, row().amount_cents, live.map((x) => x.answer), off]);
}

// Stripe hands back the link it made before, and asking switches it on again. The reminder run that read the invoice before all
// this, and a plan's part going by itself, save only onto the row they read; a link nobody holds is switched off again
const LINK = await import(`${P}/lib/pay_link.ts`), LC = await import(`${P}/commerce/lifecycle.ts`);
const liveLinks = () => Object.values(byKey).filter((x) => x.answer.url && !off.includes(x.answer.id)).map((x) => x.answer);
const onlyTheirs = () => same2(liveLinks().map((x) => [x.id, x.cents]), row().stripe_payment_link_id ? [[row().stripe_payment_link_id, row().amount_cents]] : []);
const same2 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
seed(); { const before = { ...row() }; await send(); await edit(800); const made = await LINK.mintPayLink(before);
  ok('sent, then changed to $800.00, while the reminder run asked for the first link: that link is off again and the new one works', made === null && works() && onlyTheirs(), [made, liveLinks(), off, row().stripe_payment_link_id]); }
seed(); { const before = { ...row() }; await send(); const made = await LINK.mintPayLink(before);
  ok('…one the invoice holds stays on, and is the one the run goes on with', made === row().stripe_url && works() && onlyTheirs(), [made, off]); }
const byItself = async (press) => { seed(); Object.assign(row(), { send_on_due: true, due_date: '2026-12-22', first_sent_at: null, link_gen: 0, processing_since: null, payment_for: null }); meanwhile = press; await LC.runPlanPartsByThemselves(Date.now()); };
await byItself(() => edit(800));
ok('a plan’s part changed to $800.00 as it was going by itself: the $1,000.00 link is off, and nothing went', Object.keys(byKey).length > 0 && mails === 0 && onlyTheirs(), [mails, liveLinks(), off, row()]);
await byItself(async () => { await send(); });
ok('…sent by hand in that moment: its link stays on, and it goes once', mails === 1 && works() && onlyTheirs(), [mails, off, row().stripe_payment_link_id]);

// sales 394: Send emailed the amount it read when it was pressed. A change or a payment that lands before the email goes stops it
for (const [what, press] of [['changed to $800.00', () => edit(800)], ['part paid', () => record(400)], ['paid in full', () => record(1000)], ['voided', () => voidIt()]]) for (const sent of [false, true]) {
  seed(); if (sent) { await send(); mails = 0; Object.assign(row(), { updated_at: '2026-12-01T10:00:00Z', first_sent_at: '2026-12-01T10:00:00Z' }); }
  const real = globalThis.fetch; let done = false, atSend = 0;
  globalThis.fetch = async (input, init = {}) => {   // once the email is being written (its brand is read), the other press lands
    const u = String(typeof input === 'string' ? input : input.url);
    if (!done && u.includes('/presence_identity')) { done = true; globalThis.fetch = real; const x = await press(); atSend = mails; if (x.status >= 300) console.log('press', x); }
    return real(input, init);
  };
  r = await send(); globalThis.fetch = real;
  ok(`${what} while the email of ${sent ? 'a sent invoice' : 'a draft'} is written: the old amount never goes, and it says so`, done && mails === atSend && r.status === 409 && /Nothing was sent/.test(r.body.message || ''), [done, mails, atSend, r.status, r.body.message || r.body]);
}
console.log(`\n════ CARD LINKS (sales 389): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
