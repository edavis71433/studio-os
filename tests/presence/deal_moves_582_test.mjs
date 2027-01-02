// ── A signed and paid deal moves to Won, also when one save is lost (sales item 582) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/deal_moves_582_test.mjs
// The deal moved with one small save, asked once. When it failed, or one of the two reads before it, the customer had their
// receipt and the deal stayed at Agreement out for good: not in Won this month, and still in the nudges for open deals.
// Here every question goes wrong in turn: for a deposit paid by card, one recorded by hand, a signature with no deposit, and
// a proposal or agreement that is sent. And the daily look moves the ones left behind, and only those.
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, clock, deal, events, everyWay, fault, invoice, iso, me, press, quiet, req, rows, sentOn, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const P = await import('../../supabase/functions/presence/routes/invoice_payments.ts');
const C = await import('../../supabase/functions/presence/routes/commerce.ts');
const M = await import('../../supabase/functions/presence/lib/deals_behind.ts').catch(() => ({ runDealsBehind: async () => ({ moved: 0, failed: 0, looked: 0 }) }));
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, T = Date.parse('2026-11-30T18:00:00Z');
const HASH = 'a'.repeat(64);
const agreement = (x, over = {}) => ({ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, proposal_id: null, title: 'Service agreement', body: 'The work.', content_hash: HASH, terms_snapshot: {}, status: 'signed', created_at: iso(T - 3 * DAY), sent_at: iso(T - 2 * DAY), signed_at: iso(T - DAY), signer_name: 'Jordan Ellis', signer_email: 'jordan@client.example', sign_evidence: null, deleted_at: null, updated_at: iso(T - DAY), ...over });
const deposit = (x, over = {}) => invoice(x, { title: 'Deposit', purpose: 'deposit', amount_cents: 100000, ...sentOn(iso(T - 2 * DAY)), ...over });
const moved = () => events('stage_change').filter((e) => e.to_stage === 'won');
const stage = () => rows('presence_deals')[0].stage;
const look = () => quiet(() => M.runDealsBehind());
const won = () => (stage() !== 'won' ? `the deal is at ${stage()}` : moved().length !== 1 ? `${moved().length} lines that it was won` : '');
const ROUTES = [
  ['a deposit paid by card', (x) => ({ presence_deals: [deal(x, { stage: 'contract' })], presence_contracts: [agreement(x)], presence_invoices: [deposit(x, { status: 'paid', paid_at: iso(T) })] }), (x) => quiet(() => C.invoicePaidEcho(x.INV))],
  ['a deposit recorded by hand', (x) => ({ presence_deals: [deal(x, { stage: 'contract' })], presence_contracts: [agreement(x)], presence_invoices: [deposit(x)] }),
    (x) => press(() => P.handleInvoicePayment(req({ amount_cents: 100000, paid_on: '2026-11-30', method: 'check', email_receipt: true }, 'POST', 'https://fn.test/x?today=2026-11-30'), siteOf(x), me(x), x.INV, {}))],
  ['a signature, with no deposit asked for', (x) => ({ presence_deals: [deal(x, { stage: 'contract' })], presence_contracts: [agreement(x, { status: 'sent', signed_at: null, signer_name: '', signer_email: '', content_hash: HASH })] }),
    (x) => press(async () => S.handleSalesContractSign(req({ token: await S.signSalesToken({ t: 'flow', id: x.DEAL, site_id: x.SITE, exp: Math.floor(T / 1000) + 30 * 86400 }, S.linkSecret()), presented_hash: HASH, signer_name: 'Jordan Ellis', signer_email: 'jordan@client.example' }), x.DOC, {}))],
];
for (const [what, seed, go] of ROUTES) {
  // the questions of the move itself: the deal and its agreement read, the deposits read, and the save
  const move = /presence_deals\?|presence_contracts\?|purpose=eq\.deposit|presence_deal_events/;
  const same = await everyWay({ seed: () => studio(seed), steps: [[T, go]], only: move, check: (x, went) => (rows('presence_contracts')[0].status !== 'signed' || (rows('presence_invoices')[0]?.status ?? 'paid') !== 'paid' ? '' : stage() === 'won' ? '' : `the deal is at ${stage()}`) });
  ok(`A ${what}: one question of it goes wrong, and the deal is won there and then`, same.tried > 8 && !same.bad.length, same.bad);
  const day = await everyWay({ seed: () => studio(seed), steps: [[T, go], [T + DAY, look], [T + 2 * DAY, look]], check: () => (rows('presence_contracts')[0].status !== 'signed' || (rows('presence_invoices')[0]?.status ?? 'paid') !== 'paid' ? '' : won()) });
  ok(`B ${what}: whichever of its ${day.requests} questions goes wrong, by the next day it is won, with one line about it`, day.tried > 20 && !day.bad.length, day.bad);
}

// ═══ the saves refused for good: the daily look, in the month it belongs to ═══
{
  const x = studio(ROUTES[0][1], T);
  fault({ method: 'PATCH', has: 'presence_deals', body: '"stage"', how: 'refused', times: 9 });
  await ROUTES[0][2](x);
  ok('C1 the save is refused again and again: the deal stays at Agreement out', stage() === 'contract' && !moved().length);
  at(T + 2 * DAY); const W = await import('./lost_answers_world.mjs'); W.calm();
  const r = await look();
  ok('C2 the next look moves it', stage() === 'won' && r.moved === 1 && r.failed === 0, [stage(), r]);
  ok('C2 …and its line stands on the day of the payment, so November counts it and not December', moved().length === 1 && Date.parse(moved()[0].created_at) <= T && iso(clock()).startsWith('2026-12'), moved());
  const again = await look();
  ok('C3 …once', again.moved === 0 && moved().length === 1, again);
}
// ═══ what it leaves alone ═══
const left = async (what, more, over = {}) => {
  const x = studio((q) => ({ presence_deals: [deal(q, { stage: 'contract', ...over })], presence_contracts: [agreement(q)], ...more(q) }), T);
  const was = stage(), r = await look();
  ok(`D ${what}: left where it is`, stage() === was && r.moved === 0, [stage(), r]);
};
const line = (x, over) => ({ id: crypto.randomUUID(), deal_id: x.DEAL, site_id: x.SITE, kind: 'stage_change', actor: 'owner@studio.example', actor_kind: 'client', to_stage: 'contract', detail: null, created_at: iso(T - HOUR), ...over });
await left('the deposit is still asked for', (x) => ({ presence_invoices: [deposit(x)] }));
await left('the deposit is on its way from their bank', (x) => ({ presence_invoices: [deposit(x, { processing_since: iso(T - HOUR) })] }));
await left('the deposit was taken back', (x) => ({ presence_invoices: [deposit(x, { status: 'void' })] }));
await left('the deposit was given back', (x) => ({ presence_invoices: [deposit(x, { status: 'paid', paid_at: iso(T - DAY), refunded_cents: 100000 })] }));
await left('somebody put it back there after it was signed', (x) => ({ presence_deal_events: [line(x)] }));
await left('another agreement is with them', (x) => ({ presence_contracts: [agreement(x), agreement(x, { id: x.REC, status: 'sent', signed_at: null })] }));
await left('it was lost', () => ({}), { stage: 'lost' });
await left('it is in the Trash', () => ({}), { deleted_at: iso(T - HOUR) });
await left('it was signed a minute ago', (x) => ({ presence_contracts: [agreement(x, { signed_at: iso(T - MIN) })] }));
await left('nothing is signed', (x) => ({ presence_contracts: [agreement(x, { status: 'sent', signed_at: null })], presence_invoices: [deposit(x, { status: 'paid', paid_at: iso(T - DAY) })] }));
{
  const x = studio((q) => ({ presence_deals: [deal(q, { stage: 'contract' })], presence_contracts: [agreement(q)], presence_deal_events: [line(q, { created_at: iso(T - 2 * DAY) }), line(q, { actor: 'contract-link', actor_kind: 'public' })] }), T);
  await look();
  ok('D …a move by hand from before the signature, and the signature’s own, hold nothing back', stage() === 'won', [stage(), x.DEAL]);
}
{
  studio((q) => ({ presence_deals: [deal(q, { stage: 'contract' })], presence_contracts: [agreement(q)] }), T);
  fault({ has: 'presence_invoices', how: 'refused', times: 9 });
  const r = await look().catch((e) => e);
  ok('D …and when the deposits can’t be read, nothing is guessed: the look fails, and is tried again', stage() === 'contract' && r instanceof Error, [stage(), String(r)]);
}

// ═══ sending: the deal isn't left a step behind ═══
{
  const move = /presence_deals\?|presence_deal_events/;
  const sendIt = (x) => press(() => S.handleSalesContractSend(req({ email: false }), siteOf(x), me(x), x.DOC, {}));
  const r = await everyWay({ seed: () => studio((x) => ({ presence_deals: [deal(x, { stage: 'qualified' })], presence_contracts: [agreement(x, { status: 'draft', sent_at: null, signed_at: null })] })), steps: [[T, sendIt]], only: move, check: () => (rows('presence_contracts')[0].status !== 'sent' ? '' : stage() === 'contract' ? '' : `the deal is at ${stage()}`) });
  ok('E an agreement that went out takes its deal to Agreement out, whichever question goes wrong', r.tried > 4 && !r.bad.length, r.bad);
  const sendP = (x) => press(() => S.handleSalesProposalSend(req({ email: false }), siteOf(x), me(x), x.DOC, {}));
  const p = await everyWay({ seed: () => studio((x) => ({ presence_deals: [deal(x, { stage: 'lead' })], presence_proposals: [{ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'Website', line_items: [{ label: 'Design', qty: 1, unit_cents: 200000 }], subtotal_cents: 200000, currency: 'usd', terms: '', status: 'draft', expires_at: null, sent_at: null, deleted_at: null, created_at: iso(T - DAY), updated_at: iso(T - DAY) }] })), steps: [[T, sendP]], only: move, check: () => (rows('presence_proposals')[0].status !== 'sent' ? '' : stage() === 'proposal' ? '' : `the deal is at ${stage()}`) });
  ok('E a proposal that went out takes its deal to Proposal sent, whichever question goes wrong', p.tried > 4 && !p.bad.length, p.bad);
}
done();
