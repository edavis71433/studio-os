// ── A payment recorded by hand is taken once, and whole, whatever answer gets lost (sales item 580) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/payment_once_580_test.mjs
// $400 of $1,000 was recorded, the database kept it, and its answer never came. The page said "try again", and the second press
// took $400 once more: two payments, $200 left, a receipt and a pay link for the wrong amount. All of an invoice: the second press
// was refused, and the receipt, the line in the deal's history and the deal's move to Won never came. Undo had the same hole.
// Here every question of each press goes wrong in turn, and then the person does what the page says.
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, deal, everyWay, events, fault, inv, invoice, iso, links, mail, me, press, req, rows, sentOn, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const P = await import('../../supabase/functions/presence/routes/invoice_payments.ts');
const MIN = 60_000, DAY = 86_400_000, T = Date.parse('2026-12-03T18:00:00Z'), DUE = 100000;
const box = (k) => `58058058-0000-4000-8000-${String(k).padStart(12, '0')}`;   // the number an opened box sends
let last = null;

const record = async (x, cents, more = {}) => (last = await press(() => P.handleInvoicePayment(req({ amount_cents: cents, paid_on: '2026-12-03', method: 'check', note: 'Check #1042', private_note: '', email_receipt: true, due_cents: DUE, press: box(1), ...more }, 'POST', 'https://fn.test/x?today=2026-12-03'), siteOf(x), me(x), x.INV, {})));
const undo = async (x, id) => (last = await press(() => P.handleInvoicePaymentUndo(req({}), siteOf(x), me(x), id, {})));
const well = () => last?.status === 200;
const open = (over = {}) => (x) => ({ presence_invoices: [invoice(x, { title: 'Website', amount_cents: DUE, ...sentOn(iso(T - DAY)), ...over })], presence_deals: [deal(x, { stage: 'contract', created_project_id: x.REC })], presence_contracts: [{ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'Agreement', status: 'signed', signed_at: iso(T - DAY), deleted_at: null }],
  presence_projects: [{ id: x.REC, site_id: x.SITE, name: 'Website', status: 'active', deleted_at: null }], presence_tasks: [{ id: x.INV2, site_id: x.SITE, project_id: x.REC, title: 'Deposit paid', source: 'checklist:deposit_paid', status: 'todo', client_visible: false, completed_at: null, deleted_at: null }] });
const parts = () => rows('presence_invoices').filter((v) => v.payment_for && !v.deleted_at);
const receipts = () => mail.filter((m) => /^Receipt/.test(m.subject));
const kept = () => rows('email_outbox').filter((r) => r.status === 'queued').length;
const live = () => [...links.values()].filter((l) => l.on).map((l) => l.cents);

// what has to be so after a part payment of $400, whichever answer got lost
const partRight = (x) => {
  const i = inv(x), said = last?.body?.data;
  if (!well()) return `the second press says ${last?.status} ${last?.body?.message}`;
  if (parts().length !== 1 || parts()[0].amount_cents !== 40000) return `payments: ${JSON.stringify(parts().map((p) => p.amount_cents))}`;
  if (i.amount_cents !== 60000 || i.status !== 'open') return `the invoice reads ${i.amount_cents}`;
  if (events('invoice_paid').length !== 1) { if (events('invoice_paid').length > 1) return 'two lines in the history'; }
  if (receipts().length > 1) return 'two receipts';
  if (!receipts().length && !kept() && said.receipt_emailed !== false) return 'no receipt, and it says there was one';
  if (receipts()[0] && !/\$400\.00/.test(receipts()[0].html)) return 'a receipt for another amount';
  if (live().some((c) => c !== 60000)) return `a pay link for ${live()}`;
  return said.left_cents === 60000 && said.part === true ? '' : `it answers ${JSON.stringify(said)}`;
};
const again = (f) => async (x) => { if (!well()) await f(x); };

// ═══ A. part of it ═══
{
  const r = await everyWay({ seed: () => { last = null; return studio(open()); }, steps: [[T, (x) => record(x, 40000)], [T + MIN, again((x) => record(x, 40000))]], check: partRight });
  ok(`A1 whichever of the ${r.requests} questions of a $400 part payment goes wrong, it is taken once: one receipt, $600 left`, r.tried > 30 && !r.bad.length, r.bad);
  // the whole answer got lost on its way to the page: the same box is pressed again
  const s = await everyWay({ seed: () => { last = null; return studio(open()); }, steps: [[T, (x) => record(x, 40000)], [T + MIN, (x) => record(x, 40000)]], check: partRight });
  ok('A2 …and when the page never heard, the same box pressed again takes nothing more', !s.bad.length, s.bad);
}
{
  const x = studio(open(), T); await record(x, 40000); at(T + MIN);
  const r = await record(x, 30000);
  ok('A3 the amount changed between two presses of one box: the first is what stands, and it says so', r.status === 409 && /\$400\.00 is recorded/.test(r.body.message) && parts().length === 1 && inv(x).amount_cents === 60000, r);
  at(T + 2 * MIN);
  await record(x, 40000, { press: box(2), due_cents: 60000 });
  ok('A4 a box opened anew records another $400: that is a second payment', well() && parts().length === 2 && inv(x).amount_cents === 20000, [last, inv(x).amount_cents]);
}
{
  const x = studio(open(), T); await record(x, 20000); at(T + MIN);
  const r = await record(x, 40000, { press: box(2) });
  ok('A5 a box that shows $1,000 when $800 is due records nothing, and says what is due', r.status === 409 && /\$800\.00 is due/.test(r.body.message) && parts().length === 1 && inv(x).amount_cents === 80000, r);
}
{
  // the invoice can't be written at all: the payment's own line comes off again, and the same box works once it can
  const x = studio(open(), T);
  fault({ method: 'PATCH', has: `presence_invoices?id=eq.${x.INV}`, body: '"amount_cents":60000', how: 'never', times: 9 });
  const r = await record(x, 40000);
  ok('A6 nobody can say whether it was saved: it says so, and not that nothing changed', r.status === 502 && /couldn’t tell/.test(r.body.message) && !/[Nn]othing (changed|was saved)/.test(r.body.message), r);
  at(T + MIN); (await import('./lost_answers_world.mjs')).calm(); await record(x, 40000);
  ok('A6 …and the next press finishes it', partRight(x) === '', partRight(x));
}
{
  // a page from before this change sends no number: one lost answer is still looked up
  const old = { press: undefined, due_cents: undefined };
  for (const [what, body] of [['its own line', 'Part payment'], ['the invoice', '"amount_cents":60000']]) {
    const x = studio(open(), T);
    fault({ method: body === 'Part payment' ? 'POST' : 'PATCH', has: 'presence_invoices', body, how: 'lost' });
    await record(x, 40000, old);
    ok(`A7 an older page, and the answer about ${what} gets lost: it says it is recorded, and it is`, partRight(x) === '', partRight(x));
  }
}

// ═══ B. all of it, and a deposit on a signed deal ═══
const wholeRight = (x) => {
  const i = inv(x), said = last?.body?.data;
  if (!well()) return `the second press says ${last?.status} ${last?.body?.message}`;
  if (i.status !== 'paid' || i.amount_cents !== DUE || parts().length) return `the invoice is ${i.status}, ${i.amount_cents}`;
  if (events('invoice_paid').length > 1) return 'two lines in the history';
  if (receipts().length > 1) return 'two receipts';
  if (!receipts().length && !kept() && said.receipt_emailed !== false) return 'no receipt, and it says there was one';
  return '';
};
{
  const r = await everyWay({ seed: () => { last = null; return studio(open({ purpose: 'deposit', title: 'Deposit' })); }, steps: [[T, (x) => record(x, DUE)], [T + MIN, again((x) => record(x, DUE))]], check: wholeRight });
  ok(`B1 whichever of the ${r.requests} questions of a whole payment goes wrong, it is recorded once, with its receipt`, r.tried > 30 && !r.bad.length, r.bad);
  const s = await everyWay({ seed: () => { last = null; return studio(open({ purpose: 'deposit', title: 'Deposit' })); }, steps: [[T, (x) => record(x, DUE)], [T + MIN, (x) => record(x, DUE)]], check: wholeRight });
  ok('B2 …and the same box pressed again isn’t told "already paid", and sends no second receipt', !s.bad.length, s.bad);
}
{
  const x = studio(open({ purpose: 'deposit', title: 'Deposit' }), T);
  fault({ method: 'PATCH', has: 'presence_invoices', body: '"status":"paid"', how: 'lost' });
  await record(x, DUE);
  ok('B3 the answer that it is paid gets lost: the receipt goes, the history has its line, the step is ticked and the deal is won', well() && receipts().length === 1 && events('invoice_paid').length === 1 && rows('presence_tasks')[0].status === 'done' && rows('presence_deals')[0].stage === 'won', [last, receipts().length, events('invoice_paid').length, rows('presence_deals')[0].stage]);
  at(T + MIN);
  const other = await record(x, DUE, { press: box(2), method: 'cash' });
  ok('B4 another box that records it as cash is told that it is paid', other.status === 409 && other.body.error === 'already_paid' && inv(x).paid_method === 'check' && receipts().length === 1, other);
}

// ═══ C. Undo of all of it ═══
const paidDeposit = async () => { const x = studio(open({ purpose: 'deposit', title: 'Deposit' }), T); await record(x, DUE); mail.length = 0; last = null; return x; };
{
  const seeded = async (steps, check) => {   // everyWay seeds without waiting, so the payment is its first step and Undo the one that goes wrong
    return await everyWay({ seed: () => { last = null; return studio(open({ purpose: 'deposit', title: 'Deposit' })); }, steps: [[T, async (x) => { await record(x, DUE); last = null; }], ...steps], check, on: 1 });
  };
  const back = (x) => {
    const i = inv(x);
    if (!well()) return `the second press says ${last?.status} ${last?.body?.message}`;
    if (i.status !== 'open' || i.amount_cents !== DUE || i.paid_method) return `the invoice is ${i.status}`;
    if (events('payment_undone').length > 1) return 'two lines in the history';
    if (!i.stripe_url && last.body.data.fresh_link !== false) return 'no pay link, and nobody says so';
    const d = rows('presence_deals')[0].stage, step = rows('presence_tasks')[0].status;
    return (d === 'contract' && step === 'todo') || last.body.data.note ? '' : `the deal reads ${d}, its step ${step}, and nobody says so`;
  };
  const r = await seeded([[T + MIN, (x) => undo(x, x.INV)], [T + 2 * MIN, again((x) => undo(x, x.INV))]], back);
  ok(`C1 whichever of the ${r.requests} questions of Undo goes wrong, the invoice is open with a pay link, and the deal is back or it says that it isn’t`, r.tried > 20 && !r.bad.length, r.bad);
  const x = await paidDeposit(); at(T + MIN);
  fault({ method: 'PATCH', has: 'presence_invoices', body: '"status":"open"', how: 'lost' });
  await undo(x, x.INV);
  ok('C2 the answer that it is open again gets lost: the line, the link, the step and the deal all follow', well() && events('payment_undone').length === 1 && !!inv(x).stripe_url && rows('presence_deals')[0].stage === 'contract' && rows('presence_tasks')[0].status === 'todo', last);
  at(T + 2 * MIN);
  ok('C3 pressed once more there is nothing to undo', (await undo(x, x.INV)).status === 409 && events('payment_undone').length === 1);
}

// ═══ D. Undo of part of it ═══
{
  const r = await everyWay({ seed: () => { last = null; return studio(open()); }, on: 1,
    steps: [[T, async (x) => { await record(x, 40000); x.PART = parts()[0].id; last = null; }], [T + MIN, (x) => undo(x, x.PART)], [T + 2 * MIN, again((x) => undo(x, x.PART))]], check: (x) => {
      if (!well()) return `the second press says ${last?.status} ${last?.body?.message}`;
      if (parts().length || inv(x).amount_cents !== DUE) return `payments ${parts().length}, the invoice reads ${inv(x).amount_cents}`;
      if (events('payment_undone').length > 1) return 'two lines in the history';
      if (live().some((c) => c !== DUE) && !/old card link may still be live/.test(last.body.data.note || '')) return `a pay link for ${live()}`;
      return inv(x).stripe_url || last.body.data.fresh_link === false ? '' : 'no pay link, and nobody says so';
    } });
  ok(`D1 whichever of the ${r.requests} questions of taking a part payment out goes wrong, its $400 is due again, once`, r.tried > 15 && !r.bad.length, r.bad);
}
{
  // the payment was written down, and nobody could say whether it came off the invoice: instead of pressing again, they undo its line
  const x = studio(open(), T);
  fault({ method: 'PATCH', has: `presence_invoices?id=eq.${x.INV}`, body: '"amount_cents":60000', how: 'never', times: 9 });
  await record(x, 40000); (await import('./lost_answers_world.mjs')).calm(); at(T + 5 * MIN);
  await undo(x, parts()[0].id);
  ok('D2 a part payment that never came off its invoice, undone: $1,000 is due, as before', well() && last.body.data.never_off === true && !parts().length && inv(x).amount_cents === DUE && /no sign that it had come off the invoice, so \$1,000\.00 is due/.test(last.body.data.note || ''), [last, inv(x).amount_cents]);
}
// ═══ E. did it come off? Its own row says so, or its own line in the history: never the invoice's time, nor another part's line ═══
const MARK = /^\{"updated_at":"[^"]*"\}$/;   // the save that says on the payment's own row that it came off
const calmly = async () => (await import('./lost_answers_world.mjs')).calm();
const neverOff = async (x, cents, k, due) => { fault({ method: 'PATCH', has: `presence_invoices?id=eq.${x.INV}`, body: `"amount_cents":${due - cents}`, how: 'never', times: 9 }); await record(x, cents, { press: box(k), due_cents: due }); await calmly(); return parts().at(-1).id; };
const stripeLate = (x) => { inv(x).updated_at = iso(T - 20 * MIN); };   // a message about an earlier moment, delivered now
const due = (x) => inv(x).amount_cents;
{
  const x = studio(open(), T); await record(x, 40000); at(T + MIN); stripeLate(x); at(T + 5 * MIN);
  await undo(x, parts()[0].id);
  ok('E1 a late message from Stripe, then Undo: the $400 is due again', well() && !('never_off' in last.body.data) && !parts().length && due(x) === DUE, [last, due(x)]);
  await undo(x, rows('presence_invoices').find((v) => v.payment_for).id);
  ok('E2 …and Undo pressed once more puts nothing more on', !well() && due(x) === DUE, [last, due(x)]);
}
for (const late of [false, true]) {
  const x = studio(open(), T), first = await neverOff(x, 40000, 1, DUE); at(T + 2 * MIN);
  await record(x, 40000, { press: box(2) }); const second = parts().find((p) => p.id !== first).id; at(T + 4 * MIN); if (late) stripeLate(x); at(T + 6 * MIN);
  await undo(x, first);
  ok(`E3 one that never came off, then another $400 that did${late ? ', and a late message' : ''}: undoing the first puts nothing on`, well() && parts().length === 1 && due(x) === 60000 && /Check that this is right/.test(last.body.data.note || ''), [last, due(x)]);
  await undo(x, second);
  ok('E4 …and undoing the second makes its $400 due again', well() && !parts().length && due(x) === DUE, [last, due(x)]);
}
{
  const x = studio(open(), T); await record(x, 40000); at(T + 20_000); await undo(x, parts()[0].id); at(T + 40_000);
  const id = await neverOff(x, 40000, 2, DUE); at(T + 60_000); await undo(x, id);
  ok('E5 one undone, then the same amount that never came off, all in a minute: Undo puts nothing on', well() && !parts().length && due(x) === DUE, [last, due(x)]);
}
{
  const x = studio(open({ deal_id: null }), T); await record(x, 40000); at(T + MIN); stripeLate(x); at(T + 5 * MIN);
  await undo(x, parts()[0].id);
  ok('E6 an invoice with no deal, and so no history: the $400 is due again', well() && !parts().length && due(x) === DUE, [last, due(x)]);
}
for (const [what, one, both] of [['its line in the history was never saved', 'line'], ['its own row was never marked', 'mark'], ['neither was saved', 'line', true]]) {
  const x = studio(open(), T);
  if (one === 'line') fault({ method: 'POST', has: 'presence_deal_events', how: 'never', times: 9 });
  if (one === 'mark' || both) fault({ method: 'PATCH', has: 'presence_invoices', body: MARK, how: 'never', times: 9 });
  await record(x, 40000); await calmly(); at(T + MIN); stripeLate(x); at(T + 5 * MIN);
  await undo(x, parts()[0].id);
  ok(both ? 'E8 neither of the two was saved: it says what is due, and to check it' : `E7 ${what}: the $400 is due again all the same`, well() && !parts().length && (both ? /\$600\.00 is due.*Check that this is right/.test(last.body.data.note || '') : due(x) === DUE), [last, due(x)]);
}
{
  // recorded before this change: the database numbered it, and its line in the history too
  const x = studio(open(), T); await record(x, 40000); at(T + MIN);
  Object.assign(parts()[0], { id: crypto.randomUUID(), updated_at: iso(T + 300) }); events('invoice_paid')[0].id = crypto.randomUUID(); stripeLate(x); at(T + 5 * MIN);
  await undo(x, parts()[0].id);
  ok('E9 a payment from before this change: undone as it always was', well() && !parts().length && due(x) === DUE, [last, due(x)]);
}
{
  const x = studio(open(), T); await record(x, 40000); at(T + MIN); stripeLate(x); at(T + 2 * MIN);
  await record(x, 40000);
  ok('E10 the same box pressed again after a late message: still one payment, and $600 due', well() && parts().length === 1 && due(x) === 60000, [last, due(x)]);
}
{
  const x = studio(open(), T); await neverOff(x, 40000, 1, DUE); at(T + 2 * MIN); await record(x, 30000, { press: box(2) }); at(T + 4 * MIN);
  const r = await record(x, 40000);
  ok('E11 one that never came off, pressed again after another payment: it says what is due, and takes nothing by itself', r.status === 409 && /\$700\.00 is due on it now/.test(r.body.message) && due(x) === 70000, [r, due(x)]);
}
for (const deal_id of [undefined, null]) {
  // a page opened before the release sends no number with its press, so the payment gets one like an old payment's
  const x = studio(open(deal_id === null ? { deal_id } : {}), T), older = { press: undefined, due_cents: undefined };
  fault({ method: 'PATCH', has: `presence_invoices?id=eq.${x.INV}`, body: '"amount_cents":60000', how: 'never', times: 9 });
  await record(x, 40000, older); await calmly(); at(T + 5 * MIN);
  await undo(x, parts()[0].id);
  ok(`E12 from an older page${deal_id === null ? ', with no deal' : ''}, and it never came off: Undo puts nothing on`, well() && !parts().length && due(x) === DUE && /Check that this is right/.test(last.body.data.note || ''), [last, due(x)]);
  await record(x, 40000, older); at(T + 6 * MIN); stripeLate(x); at(T + 7 * MIN);
  await undo(x, parts()[0].id);
  ok('E13 …and one from that page that did come off: its $400 is due again', well() && !parts().length && due(x) === DUE && !last.body.data.note, [last, due(x)]);
}
{
  const x = studio(open(), T), id = await neverOff(x, 40000, 1, DUE); at(T + MIN); Object.assign(inv(x), { status: 'void', updated_at: iso(T + MIN) }); at(T + 5 * MIN);
  await undo(x, id);
  ok('E14 the invoice was voided since: it never says that money is due on it', well() && due(x) === DUE && /stays at \$1,000\.00/.test(last.body.data.note || '') && !/is due/.test(last.body.data.note), [last, due(x)]);
}
done();
