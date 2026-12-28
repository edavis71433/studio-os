// ── A deal's money is never worked out from a question that got no answer (sales item 456) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/deal_money_456_test.mjs
//
// Every question of a press goes wrong once (lost_answers_world.mjs), and the press is made again:
//   A  an agreement paid 40, 30 and 30 percent of $3,000 goes out asking for $1,200, or it doesn't go
//   B  …sent in one press with its proposal: both in one email, or neither
//   C  the deposit can't be made after all: the studio is told
//   D  a payment plan is never made beside an open invoice, over a guessed total, or twice
//   E  the customer signs: the later parts are there once, or the studio is told
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, cutOff, deal, events, everyWay, fault, invoice, iso, lines, links, mail, me, press, quiet, req, rows, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const OB = await import('../../supabase/functions/presence/lib/email_outbox.ts');
const { packLineItems } = await import('../../supabase/functions/presence/lib/proposal_schedule.ts').then((m) => m.packLineItems ? m : import('../../supabase/functions/presence/lib/sales_lifecycle.ts'));
const MIN = 60_000, DAY = 86_400_000, T = Date.parse('2026-12-03T18:00:00Z');
const PARTS = [{ pct: 40, when: 'sign' }, { pct: 30, when: 'days', days: 30 }, { pct: 30, when: 'done' }], HASH = 'a'.repeat(64);
const prop = (x, over = {}) => ({ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'New website', status: 'accepted', version: 1, currency: 'usd', subtotal_cents: 300000, terms: '', page: null, line_items: packLineItems([{ label: 'Website', qty: 1, unit_cents: 300000 }], { schedule: PARTS }), created_at: iso(T - 5 * DAY), sent_at: iso(T - 4 * DAY), decided_at: iso(T - 3 * DAY), expires_at: null, decided_note: '', withdrawn_at: null, updated_at: iso(T - 3 * DAY), deleted_at: null, ...over });
const agreement = (x, over = {}) => ({ id: x.REC, site_id: x.SITE, deal_id: x.DEAL, proposal_id: null, title: 'Service agreement', body: 'A $1,200.00 deposit is due when you sign.', content_hash: HASH, terms_snapshot: {}, status: 'draft', created_at: iso(T - 2 * DAY), sent_at: null, signed_at: null, voided_at: null, signer_name: '', signer_email: '', updated_at: iso(T - 2 * DAY), deleted_at: null, ...over });
const world = (tables) => () => studio((x) => tables(x));
const con = () => rows('presence_contracts')[0], pro = () => rows('presence_proposals')[0], bills = () => rows('presence_invoices').filter((v) => v.status !== 'void');
const bell = () => lines(/./, 'active'), told = (re) => bell().filter((l) => re.test(l.headline)).length;
const on = () => [...links.values()].filter((l) => l.on).map((l) => l.cents);
const last = {};   // what the press answered, for the checks
const send = (x) => press(() => S.handleSalesContractSend(req({}), siteOf(x), me(x), x.REC, {})).then((r) => (last.r = r));
const both = (x) => press(() => S.handleSalesDealSend(req({}), siteOf(x), me(x), x.DEAL, {})).then((r) => (last.r = r));

// ═══ A ═══
/** What the customer finds, and what the studio knows, after a press and one more. */
const asked = () => {
  const d = bills();
  if (con().status === 'draft') return mail.length || d.length ? 'something went while the agreement is a draft' : last.r.status === 200 ? 'it said sent' : '';
  if (d.length > 1) return `${d.length} deposits`;
  if (!d.length) return told(/^The deposit isn’t ready to pay: New website$/) ? '' : 'no deposit, and nobody was told';
  if (d[0].amount_cents !== 120000) return `it asks for ${d[0].amount_cents}`;
  if (!d[0].stripe_url) return told(/^The deposit isn’t ready to pay: New website$/) ? '' : 'nothing to pay, and nobody was told';
  return on().some((c) => c !== 120000) ? `a link for ${on()}` : mail.length > 1 ? `${mail.length} emails` : '';
};
{
  const seed = world((x) => ({ presence_proposals: [prop(x)], presence_contracts: [agreement(x)] }));
  const r = await everyWay({ seed, steps: [[T, send], [T + 5 * MIN, send]], check: asked });
  ok(`A1 whichever of the ${r.requests} questions gets no answer, it asks for $1,200, or it stays a draft, or the studio is told`, r.tried > 25 && !r.bad.length, r.bad);
  // before it goes: what can't be read stops it, and the page says so
  for (const [what, has, method] of [['the proposal’s parts', 'status=in.(accepted,sent,draft)', 'GET'], ['the deposits', 'purpose=eq.deposit', 'GET'], ['the deal', 'presence_deals?id=eq.', 'GET'], ['whether they choose first', 'status=in.(sent,accepted)', 'GET']]) {
    seed(); fault({ method, has }); at(T); await send({ ...ids() });
    ok(`A2 ${what} can’t be read: nothing is sent, and it says so`, last.r.status === 503 && /so nothing was sent\. Try again/.test(last.r.body.message) && con().status === 'draft' && !mail.length && !bills().length, [last.r, con().status]);
  }
  // a corrected agreement, after the first was taken back with its deposit: whether it was can't be read
  const x = studio((q) => ({ presence_proposals: [prop(q)], presence_contracts: [agreement(q), agreement(q, { id: q.INV2, status: 'voided' })], presence_invoices: [invoice(q, { purpose: 'deposit', title: 'Deposit', status: 'void', amount_cents: 150000 })] }), T);
  fault({ has: 'status=eq.voided' }); await send(x);
  ok('A3 a corrected agreement doesn’t go out asking for nothing', last.r.status === 503 && con().status === 'draft' && !mail.length, last.r);
  await send(x);
  ok('A3 …and with an answer it asks for its new deposit', last.r.status === 200 && bills().length === 1 && bills()[0].amount_cents === 120000 && mail.length === 1, [last.r, bills().length]);
  // two presses at the same moment
  seed(); at(T); const y = ids();
  const two = await quiet(() => Promise.all([send(y), send(y)]));
  ok('A4 two presses at once: one email, one deposit', mail.length === 1 && bills().length === 1 && two.some((r2) => r2.status === 200), two);
}
/** The ids of the studio made last. */
function ids() { const c = con(), d = rows('presence_deals')[0]; return { SITE: d.site_id, DEAL: d.id, REC: c?.id, CLIENT: rows('clients')[0].id, WHERE: rows('presence_locations')[0].id, DOC: pro()?.id }; }

// ═══ B ═══
{
  const draft = (x) => prop(x, { status: 'draft', sent_at: null, decided_at: null });
  const seed = world((x) => ({ presence_deals: [deal(x, { stage: 'qualified' })], presence_proposals: [draft(x)], presence_contracts: [agreement(x)] }));
  const again = async (x) => { if (last.r.status !== 200) await both(x); };
  const check = () => {
    if (mail.length > 1) return `${mail.length} emails`;
    if (mail.length && !/proposal and agreement/.test(mail[0].subject)) return `“${mail[0].subject}”`;
    if (con().status === 'sent' && pro().status === 'draft') return 'the agreement went alone';
    if (mail.length && (con().status !== 'sent' || pro().status !== 'sent')) return 'an email about one that isn’t out';
    if (!mail.length && last.r.status === 200 && last.r.body.emailed) return 'it said emailed';
    return asked();
  };
  const r = await everyWay({ seed, steps: [[T, both], [T + 5 * MIN, again], [T + 60 * MIN, () => OB.runEmailOutbox()]], check });   // the outbox sends what the service didn't take
  ok(`B1 whichever of the ${r.requests} questions gets no answer, the two go in one email, with $1,200 to pay when they sign`, r.tried > 30 && !r.bad.length, r.bad);
  // an older proposal that is out already: the one in this press decides, as it did once it was marked
  const x = studio((q) => ({ presence_proposals: [draft(q), prop(q, { id: q.INV2, status: 'sent', created_at: iso(T - 20 * DAY), decided_at: null, line_items: packLineItems([{ label: 'Website', qty: 1, unit_cents: 900000 }], {}) })], presence_contracts: [agreement(q)] }), T);
  await both(x);
  ok('B2 the deposit follows the proposal in this press, not an older one', bills().length === 1 && bills()[0].amount_cents === 120000 && mail.length === 1, [last.r, bills().map((v) => v.amount_cents)]);
  studio((q) => ({ presence_proposals: [draft(q)], presence_contracts: [agreement(q)] }), T); fault({ has: 'presence_contracts?deal_id' });
  await both(ids());
  ok('B3 the agreement can’t be read: the proposal doesn’t go alone (sales item 458)', last.r.status === 503 && !mail.length && pro().status === 'draft', last.r);
}

// ═══ C ═══
{
  const one = () => studio((q) => ({ presence_proposals: [prop(q)], presence_contracts: [agreement(q)] }), T);
  let x = one(); fault({ method: 'POST', has: 'presence_invoices', times: 2 }); await send(x);
  ok('C1 the deposit can’t be saved: the agreement is out, and Needs you says what to do', con().status === 'sent' && mail.length === 1 && last.r.body.deposit.warning === 'not_made' && bell().length === 1 && /couldn’t be saved, so they’d find nothing to pay\. Press Copy link/.test(bell()[0].body), [last.r, bell()]);
  await send(x);
  ok('C1 …Copy link makes it, and the line goes', bills().length === 1 && bills()[0].amount_cents === 120000 && !!bills()[0].stripe_url && !bell().length && mail.length === 1, [last.r, bell()]);
  x = one(); fault({ method: 'PATCH', has: 'presence_invoices' }); await send(x);
  ok('C2 its pay link can’t be saved: the studio is told to press Send on it', bills().length === 1 && !bills()[0].stripe_url && bell().length === 1 && /Press Send on the deposit/.test(bell()[0].body), bell());
  await press(() => S.handleSalesInvoiceSend(req({}), siteOf(x), me(x), bills()[0].id, {}));
  ok('C2 …Send on it finishes that deposit, and the line goes', bills().length === 1 && !!bills()[0].stripe_url && !bell().length, [bills(), bell()]);
}

// ═══ D ═══
{
  const plan = (x) => press(() => S.handleSalesSchedule(req({ total_cents: last.total ?? null, stages: [{ label: 'First half', percent: 50 }, { label: 'Second half', percent: 50, due_date: '2027-01-15' }], send_on_date: true }), siteOf(x), me(x), x.DEAL, {})).then((r) => (last.r = r));
  const mine = (x) => rows('presence_invoices').filter((v) => v.id !== x.INV);
  const open = world((x) => ({ presence_proposals: [prop(x)], presence_invoices: [invoice(x, { amount_cents: 300000 })] }));
  let r = await everyWay({ seed: open, steps: [[T, plan], [T + MIN, plan]], check: (x) => (mine(x).length || mail.length ? `a second plan: ${mine(x).map((v) => v.title)}` : last.r.status === 409 ? '' : `it said ${last.r.status}`) });
  ok(`D1 a $3,000 invoice is open: whichever of ${r.requests} questions gets no answer, no plan is made beside it`, r.tried > 5 && !r.bad.length, r.bad);
  const fresh = world((x) => ({ presence_proposals: [prop(x)] }));
  r = await everyWay({
    seed: fresh, steps: [[T, plan], [T + 5 * MIN, plan]],
    check: () => { const b = bills(); return b.length !== 2 ? `${b.length} payments` : b.some((v) => v.amount_cents !== 150000) ? `of ${b.map((v) => v.amount_cents)}` : b[1].send_on_due !== true || b[0].send_on_due ? 'the switch' : mail.length > 1 ? `${mail.length} emails` : ''; },
  });
  ok(`D2 whichever of ${r.requests} questions gets no answer, there is one plan of $3,000 after two presses`, r.tried > 15 && !r.bad.length, r.bad);
  fresh(); at(T); await quiet(() => Promise.all([plan(ids()), plan(ids())]));
  ok('D3 two presses at once make one plan', bills().length === 2 && mail.length === 1, [bills().map((v) => v.title), mail.length]);
  rows('presence_invoices').forEach((v) => { v.status = 'void'; }); await plan(ids());
  ok('D4 every payment voided: a new plan can be made', last.r.status === 201 && bills().length === 2, last.r);
}

// ═══ E ═══
{
  const seed = world((x) => ({ presence_proposals: [prop(x)], presence_contracts: [agreement(x, { status: 'sent', sent_at: iso(T - DAY) })], presence_invoices: [invoice(x, { purpose: 'deposit', title: 'Part 1 of 3', amount_cents: 120000, mint_key: `agreement-deposit:${x.REC}`, created_at: iso(T - DAY), stripe_url: 'https://pay.example/dep', stripe_payment_link_id: 'plink_dep', first_sent_at: iso(T - DAY) })] }));
  const sign = async (x) => { const token = await S.signSalesToken({ t: 'flow', id: x.DEAL, site_id: x.SITE, exp: Math.floor(T / 1000) + 30 * 86400 }, S.linkSecret()); last.r = await press(() => S.handleSalesContractSign(req({ token, presented_hash: HASH, signer_name: 'Jordan Ellis', signer_email: 'jordan@client.example' }), x.REC, {})); };
  const parts = () => bills().filter((v) => /^Part [23] of 3/.test(v.title));
  const check = () => {
    if (con().status !== 'signed') return `it is ${con().status}`;
    if (rows('presence_deals')[0].stage === 'won' && bills().some((v) => v.purpose === 'deposit' && v.status === 'open') && last.moved !== 'ok') return 'it moved to Won with its deposit unpaid';
    if (!parts().length) return told(/^The later parts weren’t made: /) ? '' : 'no later parts, and nobody was told';
    return parts().length === 2 && parts().every((v) => v.amount_cents === 90000) ? '' : `parts: ${parts().map((v) => `${v.title} ${v.amount_cents}`)}`;
  };
  // the deal stands at Agreement out: with its deposit unpaid it stays there
  const out = () => { const x = seed(); rows('presence_deals')[0].stage = 'contract'; return x; };
  const r = await everyWay({ seed: out, steps: [[T, sign], [T + MIN, sign]], check });
  ok(`E1 they sign: whichever of ${r.requests} questions gets no answer, parts 2 and 3 are there, once, or the studio is told`, r.tried > 60 && !r.bad.length, r.bad);
  for (const [what, f] of [['the plan', { has: 'status=in.(accepted,sent,draft)' }], ['the deal', { has: 'presence_deals?id=eq.', skip: 0 }], ['the save', { method: 'POST', has: 'presence_invoices' }]]) {
    const x = out(); at(T);
    // from the moment the parts are made on: the signature itself goes through
    fault({ ...f, times: 99 });
    const n = await quiet(() => S.mintLaterParts(x.SITE, x.DEAL, '2026-12-03', con()));
    ok(`E2 ${what} stays unanswered: no part is made, and Needs you says so`, n === 0 && !parts().length && told(/^The later parts weren’t made: /) === 1 && /Make each of them with \+ Invoice on the deal/.test(bell()[0].body), [n, bell()]);
  }
  // the server stops right after the signature is saved: the next press of the same link does the rest, once
  let x = out(); at(T);
  const stopped = await cutOff({ method: 'POST', has: 'presence_deal_events' }, () => sign(x));
  ok('E3 the server stops right after the signature: signed, and nothing else', stopped && con().status === 'signed' && !parts().length && !mail.length);
  at(T + MIN); await sign(x); const once = mail.length; await sign(x);
  ok('E3 …the next press makes parts 2 and 3 and tells the studio; one more press changes nothing', parts().length === 2 && told(/^Agreement signed/) === 1 && once > 1 && mail.length === once && events('contract_signed').length === 1 && last.r.body.already === true, [parts().length, bell(), once, mail.length]);
  x = out(); at(T); await quiet(() => Promise.all([sign(x), sign(x)]));
  ok('E4 two presses at once: parts 2 and 3 once, one line, one set of emails', parts().length === 2 && events('contract_signed').length === 1 && mail.length === once, [parts().length, mail.map((m) => m.subject)]);
  x = out(); at(T);
  fault({ method: 'POST', has: 'presence_invoices', how: 'late', times: 2 });
  await quiet(() => S.mintLaterParts(x.SITE, x.DEAL, '2026-12-03', con()));
  ok('E5 the save’s answer comes too late, twice: two parts, never four', parts().length === 2, parts().length);
}
done();
