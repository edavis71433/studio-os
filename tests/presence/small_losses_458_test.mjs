// ── Small money, and small words, that got lost with an answer (sales item 458) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/small_losses_458_test.mjs
//
//   A  a cost paid for a customer is billed once, whatever answer gets lost, and once again after a void
//   B  they accept, pass or sign: the studio hears of it, once, and the deal has the value they agreed to
//   C  money that went back: the client is written to, and the studio told, once
//   D  a dispute: the studio reads of it in time, once
//   E  a retainer's new price is told to the client once
//   F  "I paid it" never pauses the reminders without the studio knowing
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, clock, cutOff, deal, events, everyWay, fault, inv, invoice, iso, lines, mail, me, person, press, quiet, req, rows, sentOn, settings, siteOf, stripeAnswers, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const C = await import('../../supabase/functions/presence/routes/costs.ts');
const CR = await import('../../supabase/functions/presence/commerce/charge_returns.ts');
const RC = await import('../../supabase/functions/presence/commerce/retainer_change.ts');
const IC = await import('../../supabase/functions/presence/routes/invoice_changes.ts');
const { signDocToken } = await import('../../supabase/functions/presence/lib/documents.ts');
const E = await import('../../supabase/functions/presence/routes/estimates.ts');
const OB = await import('../../supabase/functions/presence/lib/email_outbox.ts');
const { packLineItems } = await import('../../supabase/functions/presence/lib/sales_lifecycle.ts');
const MIN = 60_000, DAY = 86_400_000, T = Date.parse('2026-12-03T18:00:00Z');
const last = {};   // what the press answered, for the checks

// ═══ A ═══
{
  const COST = 4000, line = { label: 'Cost: Stock photos', qty: 1, amount_cents: COST };
  const cost = (x, over = {}) => ({ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, customer_client_id: null, label: 'Stock photos', amount_cents: COST, spent_on: '2026-12-01', receipt_media_id: null, bill: true, invoice_id: null, note: '', deleted_at: null, created_at: iso(T - 2 * DAY), updated_at: iso(T - 2 * DAY), ...over });
  const live = () => rows('presence_invoices').filter((v) => v.status !== 'void' && !v.deleted_at);
  const billed = () => live().reduce((n, v) => n + (v.lines || []).filter((l) => l.label === line.label).length, 0);
  // the form: it shows what waits, and sends the number it showed
  const bill = async (x, cents) => {
    const w = await C.dealCosts(x.SITE, x.DEAL), newest = live().sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
    last.r = await press(() => S.handleSalesInvoice(req({ amount_cents: cents, expect_cents: cents + (w?.waiting_cents || 0), ...(newest ? { force: true, newest_id: newest.id } : {}) }), siteOf(x), me(x), x.DEAL, {}));
    return last.r;
  };
  const seed = () => studio((x) => ({ presence_customer_costs: [cost(x)] }));
  // a person presses again only when it didn't work, and on the form as it is by then
  const again = async (x) => { if (![200, 201].includes(last.r.status)) await press(() => S.handleSalesInvoice(req({ amount_cents: 100000 }), siteOf(x), me(x), x.DEAL, {})).then((r) => (last.r = r)); };
  const r = await everyWay({ seed, steps: [[T, (x) => bill(x, 100000)], [T + 5 * MIN, again], [T + DAY, (x) => bill(x, 50000)]], check: () => {
    const n = billed(), sum = live().reduce((a, v) => a + v.amount_cents, 0), want = 150000 + COST;
    if (n !== 1) return `the cost is on ${n} invoices: ${JSON.stringify(live().map((v) => v.amount_cents))}`;
    return sum !== want ? `${sum} was asked for, not ${want}` : new Set(mail.map((m) => m.subject + m.html.match(/\$[\d,.]+/)?.[0])).size !== mail.length ? 'the same email twice' : '';
  } });
  ok(`A1 whichever of the ${r.requests} questions of + Invoice gets no answer, the cost is billed once, and never on the next one too`, r.tried > 25 && !r.bad.length, r.bad);

  // the mark can't be written at all, not even on the second try
  {
    const x = studio((q) => ({ presence_customer_costs: [cost(q)] }), T);
    fault({ method: 'PATCH', has: 'presence_customer_costs', how: 'refused', times: 2 });
    await bill(x, 100000);
    const w = await C.dealCosts(x.SITE, x.DEAL);
    ok('A2 its mark can’t be written: the invoice goes, and the deal says that nothing waits', last.r.status === 201 && mail.length === 1 && w.waiting_cents === 0 && w.on.get(live()[0].id) === COST, [last.r.status, [...(w?.on || [])], w?.waiting_cents]);
    const list = await press(() => C.handleDealCosts(req(null, 'GET'), siteOf(x), me(x), x.DEAL, {}));
    ok('A2 …the list of costs says which invoice it is on', list.body.data.items[0].invoice_id === live()[0].id && list.body.data.unbilled_cents === 0, list.body);
    const off = await press(() => C.handleCost(req({ amount_cents: 100 }, 'PATCH'), siteOf(x), me(x), x.DOC, {}));
    ok('A2 …and its amount can’t be changed any more', off.status === 409 && rows('presence_customer_costs')[0].amount_cents === COST, off);
  }

  // a void, and the next invoice asks for the cost again
  const out = () => studio((x) => ({ presence_invoices: [invoice(x, { title: 'Invoice', amount_cents: 100000 + COST, lines: [{ label: 'Invoice', qty: 1, amount_cents: 100000 }, line], ...sentOn(iso(T - DAY)) })], presence_customer_costs: [cost(x, { invoice_id: x.INV })] }));
  const v = await everyWay({ seed: out, steps: [[T, (x) => press(() => S.handleSalesInvoiceVoid(siteOf(x), me(x), x.INV, {}))], [T + 5 * MIN, (x) => press(() => S.handleSalesInvoiceVoid(siteOf(x), me(x), x.INV, {}))], [T + DAY, (x) => bill(x, 50000)]], check: () => {
    const n = billed(); return n === 1 && live().length === 1 && live()[0].amount_cents === 50000 + COST ? '' : `the cost is on ${n} invoices: ${JSON.stringify(live().map((q) => q.amount_cents))}`;
  } });
  ok(`A3 whichever of the ${v.requests} questions of Void gets no answer, the next invoice asks for the cost`, v.tried > 10 && !v.bad.length, v.bad);
  {
    const x = out(); at(T);
    fault({ method: 'PATCH', has: 'presence_customer_costs', how: 'refused', times: 2 });
    await press(() => S.handleSalesInvoiceVoid(siteOf(x), me(x), x.INV, {}));
    const gone = await press(() => C.handleCost(req(null, 'DELETE'), siteOf(x), me(x), x.DOC, {}));
    ok('A4 a cost left on a voided invoice can be removed', gone.status === 200 && !!rows('presence_customer_costs')[0].deleted_at, gone);
  }
  // Change takes its line off
  {
    const change = (x) => press(() => IC.handleInvoiceEdit(req({ lines: [{ label: 'Invoice', qty: 1, amount_cents: 100000 }], amount_cents: 100000, was_amount_cents: 100000 + COST }, 'PATCH'), siteOf(x), me(x), x.INV, {})).then((q) => (last.r = q));
    let x = out(); at(T);
    fault({ has: `presence_customer_costs?site_id=eq.${x.SITE}&invoice_id=eq.`, times: 1 }); await change(x);
    ok('A5 which costs ride on it can’t be read: nothing changes, and it says so', last.r.status === 502 && /so nothing changed/.test(last.r.body.message) && live()[0].amount_cents === 100000 + COST, last.r);
    fault({ method: 'PATCH', has: 'presence_customer_costs', how: 'lost' }); await change(x);
    ok('A5 the cost was let go and only the answer got lost: it says that it waits', last.r.status === 200 && last.r.body.costs_freed === 1 && last.r.body.words.some((w) => /so it waits for the next invoice/.test(w)), last.r);
    x = out(); at(T);
    fault({ method: 'PATCH', has: 'presence_customer_costs', how: 'refused', times: 2 }); await change(x);
    ok('A6 it couldn’t be let go: the studio reads what to do, there and in the deal’s history', last.r.status === 200 && last.r.body.words.some((w) => /cost “Stock photos” taken off, but we couldn’t set it to wait/.test(w)) && /Add it to the deal again/.test(JSON.stringify(events('invoice_changed'))), last.r);
  }
  // what only looks the same
  {
    const inv = (id, over) => ({ id, status: 'open', lines: [line], ...over }), k = (id, invoice_id = null, over = {}) => ({ id, label: 'Stock photos', amount_cents: COST, bill: true, invoice_id, ...over });
    const said = (costs, invoices) => JSON.stringify([...C.costsAstray(costs, invoices)]);
    ok('A7 the same cost once more next month waits for its own invoice', said([k('a', 'one'), k('b')], [inv('one')]) === '[]');
    ok('A7 …one whose words were changed after it was billed is still that one', said([k('a', 'one', { label: 'Photos' }), k('b')], [inv('one')]) === '[]');
    ok('A7 …one that isn’t to be billed stays off', said([k('a', null, { bill: false })], [inv('one')]) === '[]');
    ok('A7 …another amount isn’t it', said([k('a', null, { amount_cents: 4100 })], [inv('one')]) === '[]');
    ok('A7 …a voided one holds nothing, and the new one that took its place has it', said([k('a', 'one')], [inv('one', { status: 'void' }), inv('two')]) === '[["a","two"]]' && said([k('a', 'one')], [inv('one', { status: 'void' })]) === '[["a",null]]');
  }
}

// ═══ B ═══
{
  const items = packLineItems([{ label: 'Website', qty: 1, unit_cents: 300000 }], {}), HASH = 'a'.repeat(64);
  const proposal = (x, over = {}) => ({ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'New website', status: 'sent', version: 1, currency: 'usd', subtotal_cents: 300000, terms: '', page: null, line_items: items, created_at: iso(T - 3 * DAY), sent_at: iso(T - 2 * DAY), decided_at: null, decided_note: '', decided_name: '', decided_reason: '', expires_at: null, first_viewed_at: null, deleted_at: null, updated_at: iso(T - 2 * DAY), ...over });
  const d = () => rows('presence_deals')[0], bell = (re) => lines(/./, 'active').filter((l) => re.test(l.headline)), toStudio = (re) => mail.filter((m) => m.to === 'hello@studio.example' && re.test(m.subject));
  const token = (x, t, id) => S.signSalesToken({ t, id, site_id: x.SITE, exp: Math.floor(T / 1000) + 30 * 86400 }, S.linkSecret());
  const outbox = () => OB.runEmailOutbox();
  // the client's own page: it takes the button away once an answer stands, and offers it again when it didn't work
  const decide = async (x, decision, more = {}) => { last.r = await press(async () => S.handleSalesProposalDecide(req({ token: await token(x, 'proposal', x.DOC), decision, ...(decision === 'accepted' ? { name: 'Jordan Ellis' } : {}), ...more }), x.DOC, {})); return last.r; };
  const again = (f) => async (x) => { if (last.r.status !== 200) await f(x); };
  const yes = (x) => decide(x, 'accepted'), no = (x) => decide(x, 'declined', { reason: 'price', note: 'A little less' });

  const seed = () => studio((x) => ({ presence_deals: [deal(x, { stage: 'proposal', expected_value_cents: 100000 })], presence_proposals: [proposal(x)] }));
  const heard = (l) => l.length !== 1 ? `${l.length} lines on Home` : '';
  let r = await everyWay({ seed, steps: [[T, yes], [T + MIN, again(yes)]], check: () => {
    if (last.r.status !== 200 || rows('presence_proposals')[0].status !== 'accepted') return `they pressed twice and it is ${rows('presence_proposals')[0].status}, ${last.r.status}`;
    const l = bell(/^Proposal accepted — New website$/), hist = events('proposal_decided').length;
    if (d().expected_value_cents !== 300000 && !/We couldn’t change the deal’s value/.test(l[0]?.body || '')) return `the deal says ${d().expected_value_cents}, and nobody was told`;
    return heard(l) || (hist !== 1 ? `${hist} lines in its history` : '');
  } });
  ok(`B1 they accept: whichever of the ${r.requests} questions gets no answer, the studio hears of it once, and the deal has its value`, r.tried > 30 && !r.bad.length, r.bad);
  r = await everyWay({ seed, steps: [[T, no], [T + MIN, again(no)], [T + 30 * MIN, outbox]], check: () => {
    const m = toStudio(/^They passed on the proposal/).length;
    return heard(bell(/^They passed on the proposal — New website$/)) || (m !== 1 ? `${m} emails` : '') || (events('proposal_decided').length !== 1 ? `${events('proposal_decided').length} lines in its history` : '');
  } });
  ok(`B2 they pass: whichever of the ${r.requests} questions gets no answer, one line and one email`, r.tried > 20 && !r.bad.length, r.bad);
  {
    let x = seed(); at(T);
    const stopped = await cutOff({ method: 'PATCH', has: 'presence_proposals?id=eq.', after: true }, () => yes(x));
    ok('B3 the server stops right after the yes is saved: nobody knows', stopped && rows('presence_proposals')[0].status === 'accepted' && !bell(/./).length);
    at(T + 5 * MIN); await yes(x);
    ok('B3 …the next look at the same link tells the studio, and sets the value', bell(/^Proposal accepted/).length === 1 && d().expected_value_cents === 300000 && last.r.body.already === undefined, [last.r, d().expected_value_cents]);
    await yes(x);
    ok('B3 …and one more changes nothing', last.r.body.already === true && events('proposal_decided').length === 1 && bell(/./).length === 1, last.r);
    x = seed(); at(T);
    const two = await quiet(() => Promise.all([yes(x), yes(x)]));
    ok('B4 two presses at once: one line in its history, one on Home', two.every((q) => q.status === 200 || q.status === 409) && events('proposal_decided').length === 1 && bell(/./).length === 1, two);
    // an answer from before, whose history line is there under a number of its own
    x = studio((q) => ({ presence_proposals: [proposal(q, { status: 'accepted', decided_at: iso(T - DAY), decided_name: 'Jordan Ellis' })], presence_deal_events: [{ id: q.WHERE, deal_id: q.DEAL, site_id: q.SITE, kind: 'proposal_decided', actor: 'proposal-link', actor_kind: 'public', detail: { proposal_id: q.DOC, decision: 'accepted' }, created_at: iso(T - DAY) }] }), T);
    await yes(x);
    ok('B4 a yes the studio already knows of is not told again', last.r.body.already === true && !bell(/./).length && events('proposal_decided').length === 1, last.r);
    x = seed(); at(T);
    fault({ has: 'presence_proposals?deal_id=eq.', skip: 1, times: 9 }); await yes(x);
    ok('B5 what else they agreed to stays unread: the value is left, and the line on Home says to check it', last.r.status === 200 && d().expected_value_cents === 100000 && /check it on the deal\.$/.test(bell(/^Proposal accepted/)[0]?.body || ''), [last.r, bell(/./)]);
  }

  const agreement = (x) => ({ id: x.REC, site_id: x.SITE, deal_id: x.DEAL, proposal_id: null, title: 'Service agreement', body: 'The work.', content_hash: HASH, terms_snapshot: {}, status: 'sent', created_at: iso(T - 2 * DAY), sent_at: iso(T - DAY), signed_at: null, deleted_at: null, updated_at: iso(T - DAY) });
  const out = () => studio((x) => ({ presence_deals: [deal(x, { stage: 'contract' })], presence_contracts: [agreement(x)] }));
  const sign = async (x) => { last.r = await press(async () => S.handleSalesContractSign(req({ token: await token(x, 'flow', x.DEAL), presented_hash: HASH, signer_name: 'Jordan Ellis', signer_email: 'jordan@client.example' }), x.REC, {})); };
  r = await everyWay({ seed: out, steps: [[T, sign], [T + MIN, again(sign)], [T + 30 * MIN, outbox]], check: () => {
    const m = toStudio(/^Signed — /).length, own = mail.filter((q) => q.to === 'jordan@client.example').length;
    return heard(bell(/^Agreement signed/)) || (m !== 1 ? `${m} emails to the studio` : '') || (own !== 1 ? `${own} copies to them` : '');
  } });
  ok(`B6 they sign: whichever of the ${r.requests} questions gets no answer, the studio has its line and its email, once`, r.tried > 40 && !r.bad.length, r.bad);

  const est = (x) => ({ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'Estimate', line_items: items, subtotal_cents: 300000, currency: 'usd', terms: '', status: 'sent', sent_at: iso(T - DAY), expires_at: null, first_viewed_at: null, decided_at: null, decided_note: '', decided_name: '', proposal_id: null, invoice_id: null, created_at: iso(T - 2 * DAY), version: 1, withdrawn_at: null, number: null, updated_at: iso(T - DAY), extra_work: false, project_id: null, deleted_at: null });
  const approve = async (x) => { last.r = await press(async () => E.handleEstimateDecide(req({ token: await token(x, 'estimate', x.DOC), decision: 'approved', name: 'Jordan Ellis' }), x.DOC, {})); };
  r = await everyWay({ seed: () => studio((x) => ({ presence_estimates: [est(x)] })), steps: [[T, approve], [T + MIN, again(approve)]], check: () =>
    rows('presence_estimates')[0].status !== 'approved' ? 'not approved' : heard(bell(/^Estimate approved/)) || (events('estimate_decided').length !== 1 ? `${events('estimate_decided').length} lines in its history` : '') });
  ok(`B7 they approve an estimate: whichever of the ${r.requests} questions gets no answer, the studio hears of it once`, r.tried > 20 && !r.bad.length, r.bad);
}

// ═══ C, D ═══
{
  const paid = (x) => invoice(x, { title: 'Website build', amount_cents: 100000, status: 'paid', paid_at: iso(T - 5 * DAY), paid_ref: 'pi_test1aaaa', refunded_cents: 0, dispute_status: null, ...sentOn(iso(T - 9 * DAY)) });
  const S1 = Math.floor(T / 1000), charge = { id: 'ch_test1aaaa', object: 'charge', amount: 100000, amount_captured: 100000, amount_refunded: 100000, refunded: true, currency: 'usd', payment_intent: 'pi_test1aaaa', payment_method_details: { type: 'card' }, metadata: {}, livemode: false, created: S1 - 5 * 86400 };
  const back = { id: 're_test1aaaa', object: 'refund', amount: 100000, charge: charge.id, payment_intent: charge.payment_intent, currency: 'usd', created: S1 - 60, status: 'succeeded', reason: 'requested_by_customer' };
  const open = { id: 'du_test1aaaa', object: 'dispute', amount: 100000, charge: charge.id, payment_intent: charge.payment_intent, currency: 'usd', created: S1, reason: 'product_not_received', status: 'needs_response', evidence_details: { due_by: S1 + 14 * 86400 }, balance_transactions: [{ amount: -100000, fee: 1500 }], payment_method_details: { type: 'card' }, livemode: false, metadata: {} };
  let dispute = open;
  const seed = () => { const x = studio((q) => ({ presence_invoices: [paid(q)] })); dispute = open; stripeAnswers((p) => p === `charges/${charge.id}` ? charge : p === 'refunds' ? { object: 'list', data: [back] } : p.startsWith('disputes/') ? dispute : null); return x; };
  // Stripe sends it again until it hears that it was taken
  const hear = async (x) => { last.r = await quiet(() => CR.syncChargeRefunds(charge.id).catch(() => ({ ok: false }))); }, more = async (x) => { if (!last.r.ok) await hear(x); };
  const home = (re, status = '') => lines(re, status), toThem = () => mail.filter((m) => m.to === 'jordan@client.example'), OB2 = () => OB.runEmailOutbox();
  let r = await everyWay({ seed, steps: [[T, hear], [T + 5 * MIN, more], [T + 60 * MIN, more], [T + 80 * MIN, OB2]], check: (x) => {
    const l = home(/^refund:/), m = toThem();
    if (m.length !== 1) return `${m.length} emails to them`;
    if (l.length !== 1) return `${l.length} lines on Home`;
    if (/There’s no email|didn’t go out/.test(l[0].body)) return `it says: ${l[0].body}`;
    return rows('presence_deal_events').filter((e) => e.kind === 'payment_undone').length !== 1 ? 'its history' : inv(x).refunded_cents !== 100000 ? 'the invoice' : '';
  } });
  ok(`C1 a refund: whichever of the ${r.requests} questions gets no answer, they are written to once, and the studio is told once and truly`, r.tried > 40 && !r.bad.length, r.bad);
  {
    let x = seed(); at(T);
    fault({ has: 'presence_contacts?id=eq.', times: 9 }); await hear(x);
    ok('C2 who they are stays unread: Stripe is asked to send it again, and nothing untrue is said', last.r.ok === false && !home(/^refund:/).length && !mail.length, [last.r, home(/./)]);
    at(T + 5 * MIN); x = seed(); at(T);
    await quiet(() => Promise.all([CR.syncChargeRefunds(charge.id), CR.syncChargeRefunds(charge.id)]));
    ok('C2 two messages from Stripe at once: one email, one line', toThem().length === 1 && home(/^refund:/).length === 1 && rows('presence_deal_events').length === 1, [mail.map((m) => m.to), home(/./).length]);
    x = studio((q) => ({ presence_invoices: [paid(q)], presence_contacts: [person(q, { email: '' })] })); stripeAnswers((p) => p === `charges/${charge.id}` ? charge : p === 'refunds' ? { object: 'list', data: [back] } : null); at(T);
    await hear(x);
    ok('C2 …and somebody who has no email is still said to have none', last.r.ok && /There’s no email for them on the deal/.test(home(/^refund:/)[0]?.body || ''), home(/./));
  }
  const heard = async () => { last.r = await quiet(() => CR.syncDispute(open.id).catch(() => ({ ok: false }))); }, moreD = async () => { if (!last.r.ok) await heard(); };
  r = await everyWay({ seed, steps: [[T, heard], [T + 5 * MIN, moreD], [T + 60 * MIN, moreD], [T + 80 * MIN, OB2]], check: () => {
    const l = home(/^dispute:/), m = mail.filter((q) => /^Disputed: /.test(q.subject)).length;
    return l.length !== 1 ? `${l.length} lines on Home` : m !== 1 ? `${m} emails to the studio` : rows('presence_deal_events').length !== 1 ? `${rows('presence_deal_events').length} lines in its history` : '';
  } });
  ok(`D1 a dispute: whichever of the ${r.requests} questions gets no answer, the studio has its line and its email, once`, r.tried > 40 && !r.bad.length, r.bad);
  r = await everyWay({ seed, on: 1, steps: [[T, heard], [T + DAY, async () => { dispute = { ...open, status: 'lost' }; await heard(); }], [T + DAY + 5 * MIN, moreD], [T + DAY + 60 * MIN, moreD]], check: () => {
    const l = home(/^disputelost:/);
    return l.length !== 1 ? `${l.length} lines about losing it` : home(/^dispute:/, 'active').length ? 'the open one still stands' : '';
  } });
  ok(`D2 …and when it is lost, the studio hears of that once (${r.requests} questions)`, r.tried > 25 && !r.bad.length, r.bad);
}

// ═══ E ═══
{
  const RUNNING = { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', created_at: iso(T - 90 * DAY), updated_at: iso(T - 90 * DAY) };
  const seed = () => studio((x) => ({ presence_deals: [deal(x, { retainer: RUNNING, updated_at: iso(T - DAY) })] }));
  const ask = async (x) => { last.r = await press(async () => S.handleSalesRetainerAmount(req({ amount_cents: 35000, starts_on: '2026-12-20' }), siteOf(x), me(x), x.DEAL, {})); };
  const day = () => RC.runRetainerChanges(iso(clock())), told = () => mail.filter((m) => /retainer is \$350 a month from December 20/.test(m.subject));
  const r = await everyWay({ seed, steps: [[T, ask], [T + 30 * MIN, () => OB.runEmailOutbox()], [T + DAY, day], [T + 2 * DAY, day]], check: () => {
    const c = rows('presence_deals')[0].retainer.change;
    if (last.r.status !== 200) return c || told().length ? `it said it didn’t save, and ${c ? 'it stands' : 'they were told'}` : '';
    return told().length !== 1 ? `${told().length} emails to them` : !c?.told_at ? 'told isn’t written down' : '';
  } });
  ok(`E1 a retainer’s new price: whichever of the ${r.requests} questions gets no answer, the client reads of it once, and “didn’t save” is true`, r.tried > 50 && !r.bad.length, r.bad);
  // a change for later on: the daily step tells them on its day
  const later = () => { const x = seed(); rows('presence_deals')[0].retainer = { ...RUNNING, change: { amount_cents: 35000, starts_on: '2026-12-20', asked_at: iso(T - 40 * DAY), by: null, told_at: null, applied_at: null, tries: 0, last_error: null } }; return x; };
  const r2 = await everyWay({ seed: later, steps: [[T, day], [T + 30 * MIN, () => OB.runEmailOutbox()], [T + DAY, day], [T + 2 * DAY, day]], check: () => told().length !== 1 ? `${told().length} emails to them` : '' });
  ok(`E1 …and when the daily step tells them (${r2.requests} questions), once too`, r2.tried > 15 && !r2.bad.length, r2.bad);
  const x = seed(); at(T);
  fault({ method: 'PATCH', has: 'presence_deals?id=eq.', skip: 1, times: 9 }); await ask(x);
  at(T + DAY); await quiet(day);
  ok('E2 “told” can’t be written down for a day: they aren’t told a second time', told().length === 1, mail.map((m) => m.subject));
}

// ═══ F ═══
{
  const PAID_ON = '2026-12-02', seed = (over = {}, on = true) => studio((x) => ({ presence_invoices: [invoice(x, { due_date: '2026-12-01', ...sentOn(iso(T - 9 * DAY)), said_paid_refused: 0, ...over })], presence_settings: [settings(x, { invoice_reminders: on })] }));
  const say = async (x) => { last.r = await press(async () => IC.handleSaidPaid(req({ method: 'zelle', on: PAID_ON }), await signDocToken({ t: 'doc', k: 'invoice', id: x.INV, site_id: x.SITE, exp: Math.floor(T / 1000) + 90 * 86400, e: 1 }, S.linkSecret()), {})); };
  const stands = () => lines(/^saidpaid:/, 'active');
  let r = await everyWay({ seed: () => seed(), steps: [[T, say]], check: (x) => {
    const claim = inv(x).client_says_paid, l = stands();
    if (last.r.status === 200) return !claim ? 'they read thank you, and nothing was saved' : l.length !== 1 || !l[0].period.endsWith(claim.at) ? `${l.length} lines on Home` : '';
    return claim && !l.length ? 'reminders are paused, and the studio doesn’t know' : last.r.status !== 502 ? `they read ${last.r.status}: ${last.r.body?.message}` : '';
  } });
  ok(`F1 “I paid it”: whichever of the ${r.requests} questions gets no answer, it never pauses the reminders without the studio knowing`, r.tried > 30 && !r.bad.length, r.bad);
  r = await everyWay({ seed: () => seed(), steps: [[T, say], [T + MIN, async (x) => { if (last.r.status !== 200) await say(x); }]], check: (x) => last.r.status !== 200 ? `pressed again, and it is ${last.r.status}` : stands().length !== 1 || !stands()[0].period.endsWith(inv(x).client_says_paid?.at || '-') ? `${stands().length} lines on Home` : '' });
  ok('F2 …and pressed again, it is there once', !r.bad.length, r.bad);
  let x = seed(); at(T); await say(x);
  ok('F3 with reminders on, the line says they are paused', /carry on reminding them\. Reminders are paused meanwhile\.$/.test(stands()[0]?.body || ''), stands());
  x = seed({}, false); at(T); await say(x);
  ok('F3 …with reminders off, it promises none', stands()[0]?.body === 'Check your bank. On the invoice, press Confirm to record the payment, or Not received if it isn’t there.', stands());
  x = seed({ status: 'paid', paid_at: iso(T) }); at(T); await say(x);
  ok('F4 an invoice paid meanwhile raises nothing', last.r.status === 200 && !stands().length, last.r);
  x = seed(); at(T); fault({ has: 'presence_contacts?id=eq.', times: 9 });
  last.r = await press(async () => IC.handleInvoiceRemindNow(req({}), siteOf(x), me(x), x.INV, {}));
  ok('F5 Remind now, and who it goes to stays unread: it says so, never “There’s no email”', last.r.status === 502 && /couldn’t read who this goes to/.test(last.r.body.message) && !mail.length, last.r);
}
done();
