// ── What the next step may ask for, and what the path may tick (sales items 399, 400 and 401) ──────
//   deno run --allow-read --allow-env --allow-net tests/presence/next_step_truths_400_test.mjs
// The live checks of Dec 22: one press would have asked a new client for the last payment before they signed; a
// customer's page ticked Agreement and Deposit when nobody had signed or paid; and Home kept asking for an agreement
// that had gone out. The rule itself first (lib/next_step.ts), then the deal's own read, Home, the morning note and
// the notices through the real server code. The database, the mail and the phone are stand-ins, and every name and
// number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const TODAY = '2026-12-19';
pinClock('2026-12-19T18:00:00Z', { ticking: true });
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_400');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
db.honourSelect = true;   // a read gets only the columns it names, as the real one answers
const js = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const world = { mails: [], down: null }, pg = globalThis.fetch;   // `down`: the reads of one table the database can't answer
globalThis.fetch = async (u, i = {}) => { const url = String(typeof u === 'string' ? u : u.url), method = String(i.method || 'GET').toUpperCase();
  if (url.includes('api.resend.com')) { world.mails.push(JSON.parse(String(i.body || '{}'))); return js({ id: 'em' }); }
  if (url.includes('api.stripe.com')) return js({ id: `plink_${Math.random().toString(36).slice(2)}`, url: 'https://pay.example/link', data: [] });
  if (url.includes('/rest/v1/rpc/rate_hit')) return js(true);
  if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) return js({});
  if (world.down && method === 'GET' && world.down(url)) return js({ message: 'no' }, 503);
  return pg(u, i); };
const N = await import('../../supabase/functions/presence/lib/next_step.ts');
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const A = await import('../../supabase/functions/presence/agency/routes.ts');
const LC = await import('../../supabase/functions/presence/commerce/lifecycle.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, String(note).slice(0, 600)); } };
const same = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DEAL = id('b', 1), PROP = id('c', 1), CON = id('e', 1), DEP = id('d', 1), BAL = id('d', 2), P3 = id('d', 3), HAND = id('d', 9), CUSTOMER = id('a', 9), HERS = id('a', 8), PROJECT = id('f', 1);

// ═══ 400, the rule: a plan's later payment is nobody's job before its time ═══
const PLANNED = '2026-12-18T17:30:00+00:00';   // a plan set up on the deal is written in one go, so its parts carry one moment
const dep = (x = {}) => ({ id: DEP, title: 'Deposit', status: 'open', purpose: 'deposit', amount_cents: 5000, not_sent: false, created_at: PLANNED, created_by: 'eric@studio.test', due_date: null, ...x });
const bal = (x = {}) => ({ id: BAL, title: 'Balance', status: 'open', purpose: 'service', amount_cents: 5000, not_sent: true, created_at: PLANNED, created_by: 'eric@studio.test', due_date: null, ...x });
const minted = (n, x = {}) => ({ id: n === 2 ? BAL : P3, title: n === 3 ? 'Part 3 of 3 · when the work is done' : `Part ${n} of 3`, status: 'open', purpose: 'service', amount_cents: 5000, not_sent: true, created_at: '2026-12-18T19:00:00+00:00', created_by: 'payment-plan', due_date: n === 2 ? '2027-01-15' : null, ...x });
const deal = (stage, invoices, more = {}) => N.nextStep({ deal: { id: DEAL, stage, expected_value_cents: 10000, ...(more.deal || {}) }, proposals: [], contracts: [], recurring: [], today: TODAY, ...more, invoices, ...(more.deal ? { deal: { id: DEAL, stage, expected_value_cents: 10000, ...more.deal } } : {}) });
const accepted = { id: PROP, status: 'accepted', total_cents: 10000, line_items: [{ label: 'Website', qty: 1, unit_cents: 10000 }] };
const agreement = (status) => ({ contracts: [{ id: CON, status, body: 'A deposit of 50% is due when you sign.' }], proposals: [accepted] });
const says = (s) => JSON.stringify(s && [s.key, s.title, s.words, s.button]);
{
  const out = deal('contract', [dep(), bal()], agreement('sent'));
  ok('400 A1 the agreement is out and the deposit unpaid: the deal waits for the signature, it never says to send the Balance', out.state === 'waiting' && out.key === 'agreement:out' && out.button.id === DEP && /When they sign, they pay the \$50 deposit/.test(out.words), says(out));
  const signed = deal('contract', [dep(), minted(2), minted(3)], agreement('signed'));
  ok('400 A2 they signed and the deposit is unpaid: it waits for the deposit, never “Part 2 of 3”', signed.state === 'waiting' && signed.key === 'deposit:deposit', says(signed));
  const paying = deal('contract', [dep({ processing_since: '2026-12-19T01:00:00Z' }), minted(2), minted(3)], agreement('signed'));
  ok('400 A3 …nor while the deposit is on its way', paying.state === 'waiting' && paying.key === 'deposit:paying', says(paying));
  const prop = deal('proposal', [dep(), bal()], { proposals: [{ id: PROP, status: 'sent', expires_at: '2027-01-12', line_items: [] }] });
  ok('400 A4 …nor while the proposal is with them', prop.state === 'waiting' && prop.key === 'proposal:out', says(prop));
  const near = deal('contract', [dep(), minted(2, { due_date: '2026-12-20' })], agreement('signed'));
  ok('400 A5 …not even a part due tomorrow, while the deposit before it is unpaid', near.key === 'deposit:deposit', says(near));
  const gone = deal('contract', [dep({ status: 'void' }), bal()], agreement('sent'));
  ok('400 A6 the deposit was voided: what is left of the plan is still for later', gone.key === 'agreement:out', says(gone));

  // what the studio wrote on purpose for now still shows
  const cost = { id: HAND, title: 'Stock photos', status: 'open', purpose: 'service', amount_cents: 4200, not_sent: true, created_at: '2026-12-19T09:00:00+00:00', created_by: 'eric@studio.test', due_date: null };
  const costNow = deal('contract', [dep(), bal(), cost], agreement('sent'));
  ok('400 B1 a cost written by hand still shows while the agreement is out, and it is the one the button sends', costNow.state === 'todo' && costNow.button.act === 'send_invoice' && costNow.button.id === HAND, says(costNow));
  const byHand = deal('contract', [dep({ created_at: '2026-12-10T09:00:00+00:00' }), { ...cost, title: 'Balance' }], agreement('sent'));
  ok('400 B2 …also one by hand that is called Balance: its name says nothing', byHand.button.act === 'send_invoice' && byHand.button.id === HAND, says(byHand));
  const first = deal('contract', [bal(), dep({ not_sent: true })], agreement('sent'));
  ok('400 B3 a plan whose deposit was saved and not sent: the deposit is the one to send, whichever comes first', first.button.act === 'send_invoice' && first.button.id === DEP, says(first));
  const pay = (n, x = {}) => ({ ...bal(), id: [0, DEP, BAL, P3][n], title: `Payment ${n} of 3`, due_date: ['', '2026-12-28', '2027-01-28', '2027-02-28'][n], ...x });
  const three = deal('contract', [pay(3), pay(2), pay(1)], agreement('sent'));
  ok('400 B4 …and “Payment 1 of 3” of a plan in equal payments', three.button.act === 'send_invoice' && three.button.id === DEP, says(three));
}
{
  // once they are a customer: near its date, or once the work is done
  const customer = (invoices, website = {}, more = {}) => deal('won', invoices, { ...agreement('signed'), deal: { converted_client_id: CUSTOMER, retainer: { status: 'active', amount_cents: 15000, interval: 'month' } }, customer: { client_id: CUSTOMER, website: { state: 'ours', live: true, site_id: HERS, ...website } }, project: { id: PROJECT, status: 'active' }, ...more });
  const paid = dep({ status: 'paid' });
  const quiet = (s) => s.state === 'done' && s.key === 'lookafter:care', sends = (s, which = BAL) => s.state === 'todo' && s.button.act === 'send_invoice' && s.button.id === which;
  const far = customer([paid, minted(2, { due_date: '2026-12-23' })]);
  ok('400 C1 a part four days off is not asked about', quiet(far), says(far));
  const three = customer([paid, minted(2, { due_date: '2026-12-22' })]);
  ok('400 C2 three days off it is, with its day', sends(three) && /\$50, due Dec 22\. Check it, then send it\./.test(three.words), says(three));
  ok('400 C3 …and still once its day has passed', sends(customer([paid, minted(2, { due_date: '2026-12-01' })])));
  const auto = customer([paid, minted(2, { due_date: '2026-12-20', send_on_due: true })]);
  ok('400 C4 one set to go by itself is never asked about, as on Home', quiet(auto), says(auto));
  // work_done_at: when their project was marked done or their website first went live (lib/parts_later.ts, group G)
  const done = (x = {}, work_done_at = null) => customer([paid, minted(3, { id: BAL, ...x })], {}, { work_done_at });
  ok('400 C5 the part for when the work is done waits while the work is going', quiet(done()), says(done()));
  const complete = done({}, '2026-12-19T10:00:00+00:00');
  ok('400 C6 …the work is finished: it is time, and it says what the payment is for', sends(complete) && /\$50, for when the work is done\. Check it, then send it\./.test(complete.words), says(complete));
  ok('400 C7 …work finished before the plan was written says nothing about this work', quiet(done({}, '2026-11-02T10:00:00+00:00')), says(done({}, '2026-11-02T10:00:00+00:00')));
  ok('400 C8 …a time that can’t be read brings it up: it is asked about sooner, never forgotten', sends(done({}, 'soon')));
  ok('400 C9 …a Balance set up on the deal by hand is the same kind', quiet(customer([paid, bal()])) && sends(customer([paid, bal()], {}, { work_done_at: '2026-12-19T12:00:00+00:00' })), says(customer([paid, bal()])));
  const old = done({ created_at: '2026-11-19T19:00:00+00:00' }), young = done({ created_at: '2026-11-20T19:00:00+00:00' });
  ok('400 C10 …nobody marked it done: 30 days after it was written it comes up, so it is never forgotten', sends(old) && /for when the work is done/.test(old.words) && quiet(young), says([old, young]));
}
{
  // more work asked for while a plan is running: its payments keep their own days
  const out = { id: id('c', 2), status: 'sent', expires_at: '2027-01-12', line_items: [] }, soon = { due_date: '2026-12-21' };
  const more = deal('proposal', [dep({ status: 'paid' }), bal(soon)], { proposals: [out] });
  ok('400 E1 another proposal is with them, the plan’s deposit paid: a payment due in two days still comes up', more.state === 'todo' && more.button.act === 'send_invoice' && more.button.id === BAL, says(more));
  const not = deal('proposal', [dep(), bal(soon)], { proposals: [out] });
  ok('400 E2 …but not while that plan’s own first payment is unpaid', not.state === 'waiting' && not.key === 'proposal:out', says(not));
  const cost = deal('proposal', [dep(), bal(soon), { id: HAND, title: 'Stock photos', status: 'paid', purpose: 'service', amount_cents: 4200, not_sent: false, created_at: '2026-12-01T09:00:00+00:00' }], { proposals: [out] });
  ok('400 E3 …a paid cost beside it is not that plan’s first payment', cost.key === 'proposal:out', says(cost));
  const signing = deal('contract', [dep({ status: 'paid' }), bal(soon)], agreement('sent'));
  ok('400 E4 the deposit paid and the agreement still unsigned: it waits for the signature', signing.key === 'agreement:out', says(signing));

  // the step is the studio's own (write the agreement, send the proposal), so Home and the morning note ask on their own
  const waiting = (stage, invoices, more = {}) => N.partsNotYet({ deal: { id: DEAL, stage, expected_value_cents: 10000 }, proposals: [], contracts: [], recurring: [], today: TODAY, ...more, invoices }).map((i) => i.id).join();
  const yes = { proposals: [accepted] }, aged = { created_at: '2026-11-02T10:00:00+00:00' };
  same('400 E5 they said yes and the agreement isn’t written yet, or is a draft: a Balance due in two days waits for the deposit', [waiting('proposal', [dep(), bal(soon)], yes), waiting('contract', [dep({ not_sent: true }), bal(soon)], agreement('draft'))], [BAL, BAL]);
  same('400 E6 …the deposit paid, its own date counts: some studios use no agreement', waiting('proposal', [dep({ status: 'paid' }), bal(soon)], yes), '');
  same('400 E7 …and so it does in a plan with no deposit, whose first payment is late', waiting('proposal', [bal({ id: DEP, title: 'Payment 1 of 2', not_sent: false, due_date: '2026-12-10' }), bal({ title: 'Payment 2 of 2', ...soon })], yes), '');
  same('400 E8 one with no date never comes up by its age before a payment of its plan is in', [waiting('proposal', [dep(aged), bal(aged)], yes), waiting('lead', [dep(aged), bal(aged)]), waiting('proposal', [dep({ ...aged, status: 'paid' }), bal(aged)], yes)], [BAL, BAL, '']);
  same('400 E9 a proposal they declined, one that ran out and one never sent: nothing of the plan comes up', ['declined', 'sent', 'draft'].map((status) => waiting('proposal', [dep(), bal(soon)], { proposals: [{ id: PROP, status, expires_at: '2026-12-01', line_items: [] }] })), [BAL, BAL, BAL]);
  same('400 E10 no paperwork, and the deposit not sent yet: that one is for now, the Balance isn’t', waiting('lead', [dep({ not_sent: true }), bal(soon)]), BAL);
}
{
  // a deal with money on it and no paperwork (builder item 812)
  const bare = (invoices) => deal('lead', invoices);
  const wait = bare([dep(), bal()]);
  ok('400 D1 no agreement, the deposit sent and unpaid: the deposit is with them, never “not sent yet”', wait.state === 'waiting' && wait.key === 'deposit:invoice' && wait.button.id === DEP, says(wait));
  const paid = bare([bal(), dep({ status: 'paid' })]);
  ok('400 D2 …the deposit paid: Start building, with the Balance still ahead', paid.key === 'build:start' && /They paid/.test(paid.title), says(paid));
  const second = bare([dep({ status: 'paid' }), minted(2, { not_sent: false }), minted(3)]);
  ok('400 D3 …the second payment sent and unpaid: that one is with them', second.key === 'deposit:invoice' && second.button.id === BAL, says(second));
  const only = bare([dep({ status: 'void' }), bal()]);
  ok('400 D4 …only the later part left, and nothing ever paid: it is the money on this deal, so it still shows', only.key === 'deposit:unsent' && only.button.id === BAL, says(only));
  const hand = bare([dep({ created_at: '2026-12-10T09:00:00+00:00' }), bal()]);
  ok('400 D5 …an invoice by hand beside one that is with them still shows', hand.key === 'deposit:unsent' && hand.button.id === BAL, says(hand));
  const pays = [{ ...dep({ purpose: 'service', title: 'Payment 1 of 3', due_date: '2026-12-20' }) }, bal({ title: 'Payment 2 of 3', due_date: '2026-12-21' })];
  const next = bare(pays);
  ok('400 D11 equal payments with no deposit, the first with them: the second comes up two days before its day', next.state === 'todo' && next.button.act === 'send_invoice' && next.button.id === BAL && /\$50, due Dec 21\./.test(next.words), says(next));
  const dated = bare([dep(), bal({ due_date: '2026-12-21' })]);
  ok('400 D12 …but an unpaid deposit holds a dated Balance back', dated.key === 'deposit:invoice' && dated.button.id === DEP, says(dated));
  // Home and the morning note ask which of these to leave out: never the one the deal itself says to send
  const notYet = (stage, invoices, more = {}) => N.partsNotYet({ deal: { id: DEAL, stage, expected_value_cents: 10000 }, proposals: [], contracts: [], recurring: [], today: TODAY, ...more, invoices }).map((i) => i.id);
  same('400 D7 Home leaves out the Balance beside a deposit that is with them', notYet('lead', [dep(), bal()]), [BAL]);
  same('400 D8 …and never the one the deal says to send', notYet('lead', [dep({ status: 'void' }), bal()]), []);
  same('400 D9 …nor a cost, the plan’s own first payment, or anything on a deal with no plan', notYet('contract', [dep({ not_sent: true }), { ...bal(), id: HAND, title: 'Stock photos', created_at: '2026-12-19T09:00:00+00:00' }], agreement('sent')), []);
  same('400 D10 …on a deal marked not a fit, every later payment', notYet('lost', [dep({ status: 'paid' }), minted(2, { due_date: '2026-12-19' })]), [BAL]);
  const lost = deal('lost', [dep(), bal()]);
  ok('400 D6 a deal marked not a fit stays closed', lost.state === 'closed', says(lost));
}

// ═══ 401, the rule: a step is ticked when it happened, never by its place in the row ═══
{
  const BUILT = { client_id: CUSTOMER, website: { state: 'ours', live: false, site_id: HERS } }, LIVE = { client_id: CUSTOMER, website: { state: 'ours', live: true, site_id: HERS } };
  const customer = (more = {}, site = BUILT) => N.nextStep({ customer: site, project: { id: PROJECT, status: 'active' }, proposals: [], contracts: [], invoices: [], recurring: [], care_active: false, today: TODAY, ...more, deal: { id: DEAL, stage: 'won', converted_client_id: CUSTOMER, ...(more.deal || {}) } });
  const ticks = (s) => s.done.join(), con = (status) => ({ id: CON, status }), sentDep = dep(), paidDep = dep({ status: 'paid' });
  const live1 = customer({ proposals: [accepted], contracts: [con('sent')], invoices: [sentDep, bal()] });
  same('401 A1 the live check’s own customer: the agreement out unsigned, its $50 deposit unpaid, building started', [ticks(live1), live1.skipped, live1.step], ['enquiry,proposal,build', { agreement: 'Not signed', deposit: 'Not paid' }, 'golive']);
  const live2 = customer({ proposals: [accepted] });
  same('401 A2 …and the other one: no agreement was ever written, no deposit asked for', [ticks(live2), live2.skipped], ['enquiry,proposal,build', { agreement: 'Not used', deposit: 'Not used' }]);
  const whole = customer({ proposals: [accepted], contracts: [con('signed')], invoices: [paidDep] });
  same('401 A3 accepted, signed and paid: every step behind them ticked, and nothing said', [ticks(whole), whole.skipped], ['enquiry,proposal,agreement,deposit,build', undefined]);
  const bare = customer({});
  same('401 A4 a customer made from an enquiry alone', [ticks(bare), bare.skipped], ['enquiry,build', { proposal: 'Not used', agreement: 'Not used', deposit: 'Not used' }]);
  const said = (more, site) => customer(more, site).skipped || {};
  same('401 B1 the proposal: with them, declined, never sent, taken back, replaced by one they accepted', [
    said({ proposals: [{ id: PROP, status: 'sent' }] }).proposal, said({ proposals: [{ id: PROP, status: 'declined' }] }).proposal, said({ proposals: [{ id: PROP, status: 'draft' }] }).proposal, said({ proposals: [{ id: PROP, status: 'withdrawn' }] }).proposal,
    said({ proposals: [accepted, { id: id('c', 3), status: 'declined', line_items: [{ __meta__: { superseded_by: PROP } }] }] }).proposal], ['No answer yet', 'Declined', 'Not sent', 'Not used', undefined]);
  same('401 B2 the agreement: with them, written and never sent, taken back, deleted', [said({ contracts: [con('sent')] }).agreement, said({ contracts: [con('draft')] }).agreement, said({ contracts: [con('voided')] }).agreement, said({ contracts: [{ ...con('signed'), deleted_at: '2026-12-18' }] }).agreement], ['Not signed', 'Not sent', 'Not used', 'Not used']);
  same('401 B3 the deposit: with them, on its way, not sent, voided', [said({ invoices: [sentDep] }).deposit, said({ invoices: [dep({ processing_since: '2026-12-19T01:00:00Z' })] }).deposit, said({ invoices: [dep({ not_sent: true })] }).deposit, said({ invoices: [dep({ status: 'void' })] }).deposit], ['Not paid', 'On its way', 'Not sent', 'Not used']);
  const pay = (x) => ({ id: HAND, title: 'Website', status: 'open', purpose: 'service', amount_cents: 10000, not_sent: false, created_at: PLANNED, ...x });
  same('401 B4 …with no deposit, an invoice of theirs: paid, with them, not sent, or a part of one', [said({ invoices: [pay({ status: 'paid' })] }).deposit, said({ invoices: [pay({})] }).deposit, said({ invoices: [pay({ not_sent: true })] }).deposit, said({ invoices: [pay({}), pay({ id: P3, status: 'paid', payment_for: HAND })] }).deposit], [undefined, 'Not paid', 'Not used', 'Not paid']);
  const monthly = { id: PROP, status: 'accepted', line_items: [{ __meta__: { recurring: { label: 'Care', cents: 15000, every: 'month' } } }], total_cents: 0 };
  const plan = (status) => said({ proposals: [monthly], contracts: [con('signed')], deal: { retainer: { status, amount_cents: 15000, interval: 'month' } } }).deposit;
  same('401 B5 a monthly plan with no one-time price is how they start paying: running, waiting for their yes, stopped', [plan('active'), plan('pending'), plan('canceled')], [undefined, 'Not paid', 'Not used']);
  same('401 B6 …monthly care set up beside one-time work is not a deposit', said({ proposals: [accepted], deal: { retainer: { status: 'active', amount_cents: 15000, interval: 'month' } } }).deposit, 'Not used');

  // later on the path
  const papers = { proposals: [accepted], contracts: [con('signed')], invoices: [paidDep] };
  const care = customer({ ...papers, deal: { retainer: { status: 'active', amount_cents: 15000, interval: 'month' } } }, LIVE);
  same('401 C1 live, with care running: the whole path, seven ticks', [care.state, care.done.length, care.skipped], ['done', 7, undefined]);
  const noPapers = customer({ deal: { retainer: { status: 'active', amount_cents: 15000, interval: 'month' } } }, LIVE);
  same('401 C2 …the same with no papers: Look after is still ticked, and the ones that never happened aren’t', [noPapers.state, ticks(noPapers), noPapers.skipped], ['done', 'enquiry,build,golive,lookafter', { proposal: 'Not used', agreement: 'Not used', deposit: 'Not used' }]);
  const away = customer(papers, { client_id: CUSTOMER, website: { state: 'elsewhere', live: false, site_id: HERS } });
  same('401 C3 their website lives on its own host, their project under way', [ticks(away), away.skipped], ['enquiry,proposal,agreement,deposit', { build: 'In progress', golive: 'Hosted elsewhere' }]);
  const noSite = customer({ ...papers, project: { id: PROJECT, status: 'complete' } }, { client_id: CUSTOMER, website: { state: 'none', live: false, site_id: null } });
  same('401 C4 the project is done and there was no website in it', [noSite.step, ticks(noSite), noSite.skipped], ['lookafter', 'enquiry,proposal,agreement,deposit,build', { golive: 'Not used' }]);
  const unread = customer({ ...papers, project: { id: PROJECT, status: 'complete' } }, null);
  same('401 C5 their website couldn’t be read just now: neither ticked nor called unused', [unread.step, unread.done.includes('golive'), unread.skipped], ['lookafter', false, { golive: 'Not checked' }]);

  const theirOwnHost = { client_id: CUSTOMER, website: { state: 'elsewhere', live: false, site_id: HERS } }, built = (x) => customer({ ...papers, project: null, deal: { created_project_id: x } }, theirOwnHost).skipped.build;
  same('401 C6 the project they were given can’t be read, or was deleted: not called unused; with none ever made, it is', [built(PROJECT), built(null)], ['Not checked', 'Not used']);

  // during the sale, and the ones that keep their ticks
  const out = deal('contract', [dep()], { proposals: [{ id: PROP, status: 'sent', expires_at: '2027-01-12' }], contracts: [con('sent')] });
  same('401 D1 the agreement went with a proposal they haven’t answered', [ticks(out), out.skipped], ['enquiry', { proposal: 'No answer yet' }]);
  const cash = N.nextStep({ deal: { id: DEAL, stage: 'lead' }, proposals: [], contracts: [], invoices: [dep()], recurring: [], today: TODAY });
  same('401 D2 an invoice with no paperwork before it', [cash.step, ticks(cash), cash.skipped], ['deposit', 'enquiry', { proposal: 'Not used', agreement: 'Not used' }]);
  const late = deal('contract', [dep({ due_date: '2026-12-01' })], { proposals: [], contracts: [con('sent')] });
  same('401 D3 money that comes first keeps the same ticks', [late.key.split(':')[1], ticks(late), late.skipped], ['overdue', 'enquiry', { proposal: 'Not used' }]);
  const alone = N.nextStep({ customer: LIVE, project: null, proposals: [], care_active: true, today: TODAY });
  same('401 D4 a customer with no deal has no papers to go by, so nothing is said of them', [alone.done.length, alone.skipped], [7, undefined]);
  const lost = deal('lost', [dep()], { contracts: [con('sent')] });
  same('401 D5 a closed path has no ticks and says nothing', [lost.done, lost.skipped], [[], undefined]);
}

// ═══ 400, through the server: the deal, Home and the morning note give one answer ═══
const SITE = id('a', 1), CLIENT = id('a', 2), OWNER = id('9', 1), AGENCY = id('8', 1), PERSON = id('7', 1);
const LOUD = { error: console.error, warn: console.warn, log: console.log };
const quiet = async (fn) => { for (const k in LOUD) console[k] = () => {}; try { return await fn(); } finally { Object.assign(console, LOUD); } };
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, principal = { kind: 'client', userId: OWNER, email: 'owner@studio.test', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const member = { id: id('8', 2), agency_id: AGENCY, email: 'owner@studio.test', user_id: OWNER, role: 'owner', status: 'active', home_site_id: SITE };
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString(), inDays = (n) => new Date(Date.parse(TODAY + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const seed = ({ deal = {}, contract = 'sent', invoices = [], more = {} } = {}) => { world.mails.length = 0; world.down = null; db.reset({
  presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', last_published_at: ago(300) }],
  clients: [{ id: CLIENT, name: 'Bright Studio', email: 'owner@studio.test', contact_email: null }],
  presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }],
  presence_locations: [{ id: id('6', 1), site_id: SITE, timezone: 'America/Los_Angeles', is_primary: true, sort: 0 }],
  presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', plan: 'agency', branding: {} }],
  presence_agency_members: [{ ...member, display_name: null, created_at: '2026-01-01T00:00:00Z' }],
  presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Sam Lee', company: 'Bakery', email: 'sam@example.org', status: 'active', created_at: ago(40), deleted_at: null }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'contract', expected_value_cents: 10000, contact_id: PERSON, assigned_to: null, converted_client_id: null, converted_at: null, created_project_id: null, retainer: null, deleted_at: null, created_at: ago(20), updated_at: ago(1), ...deal }],
  presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Proposal', status: 'accepted', version: 1, line_items: [{ label: 'Website', qty: 1, unit_cents: 10000 }], subtotal_cents: 10000, currency: 'usd', sent_at: ago(5), decided_at: ago(4), created_at: ago(6), deleted_at: null }],
  presence_contracts: contract ? [{ id: CON, site_id: SITE, deal_id: DEAL, proposal_id: PROP, title: 'Service agreement', body: 'A deposit of 50% is due when you sign.', content_hash: 'h1', terms_snapshot: {}, status: contract, signed_at: contract === 'signed' ? ago(1) : null, signer_name: '', signer_email: '', sent_at: ago(2), created_at: ago(3), deleted_at: null }] : [],
  presence_plan_notices: [], presence_invoices: invoices, presence_deal_events: [], presence_projects: [], presence_publishes: [], presence_settings: [], suppressed_emails: [], presence_email_months: [], presence_push_subscriptions: [], ...more }); };
const theDeal = async () => { const r = await quiet(async () => (await S.handleSalesDeal(new Request(`https://fn.test/sales/deals/${DEAL}`), site, principal, DEAL, {})).json()); return r.data.next_job; };
const home = async () => { const b = await quiet(async () => (await A.handleAgency(new Request('https://fn.test/functions/v1/presence/agency/needs-you?fresh=1', { headers: { 'x-dds-user-jwt': 'jwt-owner' } }), '/agency/needs-you', 'GET', member, principal, {})).json()); return b.data || b; };
const toSend = (h) => (h.rows || []).filter((r) => /^unsent:/.test(r.key)).map((r) => r.key.slice(7)), invoice = (t) => db.tables.presence_invoices.find((v) => v.title === t);
// the app's own plan: one insert, which the database stamps with one moment (created_at defaults to now(), migration 0086)
// and gives its first link number (link_gen defaults to 0, migration 0188): the morning note reads only those
const setUpPlan = async (stages, more = {}) => { const before = new Set(db.tables.presence_invoices.map((v) => v.id));
  const r = await quiet(async () => (await S.handleSalesSchedule(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ total_cents: 10000, stages, ...more }) }), site, principal, DEAL, {})).status);
  const made = db.tables.presence_invoices.filter((v) => !before.has(v.id)); for (const v of made) { v.created_at = made[0].created_at; v.link_gen ??= 0; } return r; };
const HALVES = [{ label: 'Deposit', amount_cents: 5000, due_date: null, purpose: 'deposit' }, { label: 'Balance', amount_cents: 5000, due_date: null, purpose: 'service' }];
{
  seed();
  const made = await setUpPlan(HALVES), balance = invoice('Balance'), deposit = invoice('Deposit');
  ok('400 F1 the live check’s own deal: the agreement out, a plan set up, the $50 deposit emailed and the $50 Balance written', made === 201 && !!deposit?.first_sent_at && !!balance && !balance.first_sent_at && !balance.stripe_url, JSON.stringify([made, db.tables.presence_invoices]));
  const job = await theDeal(), h = await home();
  ok('400 F2 the deal waits for the signature, with no Send button for the Balance', job?.state === 'waiting' && job.key === 'agreement:out' && job.button.act === 'see_invoice' && job.button.id === deposit.id, says(job));
  ok('400 F3 …and Home doesn’t ask for it either, on a list that read everything', h.partial === false && !toSend(h).length && !JSON.stringify(h.rows).includes('Balance'), JSON.stringify([h.partial, h.rows]));
  // a cost the studio writes on the same deal
  db.tables.presence_invoices.push({ id: HAND, site_id: SITE, deal_id: DEAL, title: 'Stock photos', purpose: 'service', status: 'open', amount_cents: 4200, currency: 'usd', due_date: null, created_by: 'owner@studio.test', send_on_due: false, created_at: ago(0), link_gen: 0, deleted_at: null });
  const j2 = await theDeal(), h2 = await home();
  ok('400 F4 a cost written by hand beside it is the next step on the deal, and a row on Home', j2.button.act === 'send_invoice' && j2.button.id === HAND && toSend(h2).join() === HAND, JSON.stringify([j2, toSend(h2)]));
  // the first payment kept back: that one is for now
  seed(); await setUpPlan(HALVES, { send_first: false });
  const j3 = await theDeal(), h3 = await home(), first = invoice('Deposit').id;
  ok('400 F5 a plan whose first payment was kept back: that one on both, the Balance on neither', j3.button.act === 'send_invoice' && j3.button.id === first && toSend(h3).join() === first, JSON.stringify([j3, toSend(h3)]));
  // they said yes, and the agreement isn't written yet: the deal is on Home for that, and its Balance isn't
  seed({ contract: null, deal: { stage: 'proposal' } }); await setUpPlan([HALVES[0], { ...HALVES[1], due_date: inDays(2) }]);
  const j6 = await theDeal(), h6 = await home(), asks = () => db.tables.presence_plan_notices.filter((n) => /^invremind:/.test(n.period));
  await quiet(() => LC.runDraftInvoiceNudges(Date.now(), 20));
  ok('400 F6 before the agreement is written, Home doesn’t ask for a Balance due in two days: the next step is the agreement', j6.key.startsWith('agreement:write') && !toSend(h6).length && h6.rows.some((x) => /Write the agreement/i.test(x.what)), JSON.stringify([j6.key, toSend(h6), h6.rows.map((x) => x.what)]));
  ok('400 F7 …nor does the morning note', !asks().length, JSON.stringify(asks().map((n) => n.headline)));
  Object.assign(invoice('Deposit'), { status: 'paid', paid_at: ago(0) }); const h7 = await home(); await quiet(() => LC.runDraftInvoiceNudges(Date.now(), 20));
  ok('400 F8 …the deposit paid, still with no agreement: both ask for it, by its date', toSend(h7).join() === invoice('Balance').id && asks().length === 1, JSON.stringify([toSend(h7), asks().map((n) => n.headline)]));
}
{
  // signed, the deposit paid, a customer: the Balance is for when the work is done
  const theirs = { presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', last_published_at: ago(300) }, { id: HERS, client_id: CUSTOMER, status: 'draft', edition: 'presence', last_published_at: null }],
    clients: [{ id: CLIENT, name: 'Bright Studio', email: 'owner@studio.test', contact_email: null }, { id: CUSTOMER, name: 'Bakery', email: 'sam@example.org', contact_email: null }],
    presence_projects: [{ id: PROJECT, site_id: SITE, name: 'Bakery site', status: 'active', created_at: ago(10), updated_at: ago(1), deleted_at: null }] };
  const paid = { id: DEP, site_id: SITE, deal_id: DEAL, title: 'Deposit', purpose: 'deposit', status: 'paid', paid_at: ago(9), amount_cents: 5000, currency: 'usd', due_date: null, created_by: 'owner@studio.test', send_on_due: false, first_sent_at: ago(11), stripe_url: null, link_gen: 1, created_at: ago(12), deleted_at: null };
  const rest = (x = {}) => ({ ...paid, id: BAL, title: 'Balance', purpose: 'service', status: 'open', paid_at: null, first_sent_at: null, link_gen: 0, ...x });
  const started = (x = {}, more = {}, careOn = true) => seed({ contract: 'signed', invoices: [paid, rest(x)], deal: { stage: 'won', converted_client_id: CUSTOMER, converted_at: ago(10), created_project_id: PROJECT, retainer: careOn ? { status: 'active', amount_cents: 15000, interval: 'month' } : null }, more: { ...theirs, ...more } });
  const both = async () => { const j = await theDeal(), h = await home(); return { deal: j?.button?.act === 'send_invoice' && j.button.id === BAL, home: toSend(h).includes(BAL), words: j?.words, h, j }; };
  const live = [theirs.presence_sites[0], { ...theirs.presence_sites[1], status: 'live', last_published_at: ago(1) }], wentLive = (days) => [{ id: id('5', 1), site_id: HERS, status: 'live', created_at: ago(days) }, { id: id('5', 2), site_id: HERS, status: 'live', created_at: ago(1) }];
  started(); let r = await both();
  ok('400 G1 while it is being built, neither asks for the Balance', !r.deal && !r.home && r.h.partial === false, JSON.stringify([r.j, toSend(r.h), r.h.partial]));
  started({}, { presence_sites: live, presence_publishes: wentLive(2) }); r = await both();
  ok('400 G2 their website went live since: both ask for it, and the deal says what it is for', r.deal && r.home && r.words === '$50, for when the work is done. Check it, then send it.', JSON.stringify([r.j, toSend(r.h)]));
  started({}, { presence_sites: live, presence_publishes: wentLive(200) }); r = await both();
  ok('400 G3 …a site that was live long before the plan says nothing about this work', !r.deal && !r.home, JSON.stringify([r.j, toSend(r.h)]));
  started({}, { presence_sites: live, presence_publishes: wentLive(200), presence_projects: [{ ...theirs.presence_projects[0], status: 'complete' }] }); r = await both();
  ok('400 G4 …until its project is marked done', r.deal && r.home, JSON.stringify([r.j, toSend(r.h)]));
  const finished = (days) => [{ ...theirs.presence_projects[0], status: 'complete', updated_at: ago(days) }];
  started({}, { presence_sites: live, presence_publishes: wentLive(200), presence_projects: finished(40) }); r = await both();
  ok('400 G4b …a project marked done before the plan was written says nothing either', !r.deal && !r.home, JSON.stringify([r.j, toSend(r.h)]));
  started({}, { presence_sites: live, presence_publishes: wentLive(2), presence_projects: finished(40) }); r = await both();
  ok('400 G4c …with that one done and their website live since: the later of the two counts', r.deal && r.home, JSON.stringify([r.j, toSend(r.h)]));
  started({}, { presence_sites: [live[0], { ...live[1], edition: 'monitor' }], presence_publishes: wentLive(2) }); r = await both();
  ok('400 G4d …a website on its own host is never ours to publish, so only the project says', !r.deal && !r.home, JSON.stringify([r.j, toSend(r.h)]));
  started({ due_date: inDays(3) }, { presence_sites: live, presence_publishes: wentLive(200) }); r = await both();
  ok('400 G5 one with a date comes up three days before it, on both', r.deal && r.home && r.words === '$50, due Dec 22. Check it, then send it.', JSON.stringify([r.j, toSend(r.h)]));
  started({ due_date: inDays(4) }, { presence_sites: live, presence_publishes: wentLive(200) }); r = await both();
  ok('400 G6 …and not four days before', !r.deal && !r.home, JSON.stringify([r.j, toSend(r.h)]));
  // a read that fails never hides an invoice
  started({}, { presence_sites: live, presence_publishes: wentLive(200) }); world.down = (u) => u.includes('/presence_publishes?') && u.includes(HERS); r = { h: await home() };
  ok('400 G7 when Home can’t tell, it lists the invoice and says the list may be missing something', toSend(r.h).includes(BAL) && r.h.partial === true, JSON.stringify([toSend(r.h), r.h.partial]));
  started({}, { presence_sites: live, presence_publishes: wentLive(200), presence_projects: finished(1) }); world.down = (u) => u.includes('/presence_projects?') && u.includes('select=updated_at'); r = { j: await theDeal() };
  ok('400 G8 when the deal can’t tell, it shows no next step rather than a wrong one', !r.j, JSON.stringify(r.j));
  world.down = null;
}
{
  // the morning note, "written but not sent yet, due Dec 21" (sales item 141)
  const NOW = Date.now(), note = () => db.tables.presence_plan_notices.filter((n) => /^invremind:/.test(n.period)), sweep = () => quiet(() => LC.runDraftInvoiceNudges(NOW, 20));
  const part = (n, x = {}) => ({ id: n === 1 ? DEP : BAL, site_id: SITE, deal_id: DEAL, title: `Part ${n} of 2`, purpose: n === 1 ? 'deposit' : 'service', status: 'open', amount_cents: 5000, currency: 'usd', due_date: n === 1 ? null : inDays(2), created_by: 'payment-plan', send_on_due: false, first_sent_at: n === 1 ? ago(1) : null, stripe_url: n === 1 ? 'https://pay.example/1' : null, link_gen: 0, processing_since: null, payment_for: null, recurring_id: null, created_at: ago(1), deleted_at: null, ...x });
  seed({ contract: 'signed', invoices: [part(1), part(2)] }); await sweep();
  ok('400 H1 the deposit is unpaid: the morning note doesn’t ask for part 2', !note().length, JSON.stringify(note()));
  db.tables.presence_invoices[0].status = 'paid'; db.tables.presence_invoices[0].paid_at = ago(0); await sweep();
  ok('400 H2 …the deposit paid: it does, once', note().length === 1 && /^Send your invoice: \$50, Part 2 of 2, written but not sent yet, due Dec 21/.test(note()[0].headline), JSON.stringify(note()));
  seed({ contract: 'signed', invoices: [part(1, { status: 'paid', paid_at: ago(0) }), part(2)] }); world.down = (u) => u.includes('/presence_contracts?'); await sweep();
  ok('400 H3 a read that fails asks nothing that run', !note().length, JSON.stringify(note()));
  world.down = null; await sweep();
  ok('400 H4 …and the next run asks', note().length === 1, JSON.stringify(note()));
  seed({ contract: 'sent', invoices: [{ ...part(2), title: 'Stock photos', created_by: 'owner@studio.test' }] }); await sweep();
  ok('400 H5 an invoice written by hand is asked about as before', note().length === 1, JSON.stringify(note()));
  ok('400 H6 the days are the ones the two plan chores keep', LC.PLAN_PART_LEAD_DAYS === N.PART_DAYS && LC.DRAFT_NUDGE_DAYS === N.PART_DAYS, JSON.stringify([LC.PLAN_PART_LEAD_DAYS, LC.DRAFT_NUDGE_DAYS, N.PART_DAYS]));
}

// ═══ 399: "send the agreement" goes when it is sent, and comes back when it is taken back ═══
{
  const W = await import('../../supabase/functions/presence/routes/workspace.ts'), F = await import('../../supabase/functions/presence/lib/inbox_feed.ts');
  await new Promise((r) => setTimeout(r, 100));   // the morning notes above have tried their pushes by now
  Deno.env.set('VAPID_PUBLIC_KEY', 'BPtest-public-key');   // so a phone is tried: a test phone's keys never encrypt, which counts on its row
  Deno.env.set('VAPID_PRIVATE_KEY', 'test-private-key');
  const P2 = id('c', 2), CON2 = id('e', 2), PERIOD = `accepted:${DEAL}`, PHONE = { id: id('5', 1), site_id: SITE, user_id: OWNER, email: 'owner@studio.test', endpoint: 'https://push.example.com/a', p256dh: 'x', auth: 'y', failures: 0 };
  const line = (cents) => ({ label: 'Website', qty: 1, unit_cents: cents }), plan = (cents) => ({ __meta__: { recurring: { label: 'Care', cents, every: 'month' } } });
  const prop = (pid, status, days, lines = [line(10000)]) => ({ id: pid, site_id: SITE, deal_id: DEAL, title: 'Proposal', status, version: 1, line_items: lines, subtotal_cents: lines.reduce((n, l) => n + (l.unit_cents || 0), 0), currency: 'usd', sent_at: ago(days), decided_at: status === 'accepted' ? ago(days - 1) : null, created_at: ago(days + 1), deleted_at: null });
  const con = (cid, status, days, covers) => ({ id: cid, site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: 'Terms.', content_hash: 'h1', terms_snapshot: covers ? { covers } : {}, status, signed_at: status === 'signed' ? ago(days - 0.5) : null, signer_name: '', signer_email: '', sent_at: status === 'draft' ? null : ago(days), created_at: ago(days + 0.1), deleted_at: null });
  const told = (days, x = {}) => ({ id: id('4', 1), site_id: SITE, client_id: CLIENT, kind: 'deal_signed', period: PERIOD, headline: 'Proposal accepted — Bakery site', body: 'The client accepted your proposal. Prepare the agreement to sign when you’re ready.', status: 'active', created_at: ago(days), ...x });
  const begin = ({ props, cons = [], notices = [], deal = {}, invoices = [], more = {} }) => seed({ contract: null, deal: { stage: 'proposal', ...deal }, invoices, more: { presence_proposals: props, presence_contracts: cons, presence_plan_notices: notices, presence_push_subscriptions: [{ ...PHONE }], ...more } });
  const row = () => db.tables.presence_plan_notices.find((n) => n.period === PERIOD), is = () => row()?.status, body = () => row()?.body;
  const answer = async (fn) => quiet(async () => { const r = await fn(); return { status: r.status, ...(await r.json().catch(() => ({}))) }; });
  const accept = async (pid) => { const token = await S.signSalesToken({ t: 'proposal', id: pid, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 3600 }, S.linkSecret());
    return answer(() => S.handleSalesProposalDecide(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ token, decision: 'accepted', name: 'Sam Lee' }) }), pid, {})); };
  const sendIt = (cid = CON) => answer(() => S.handleSalesContractSend(new Request('https://fn.test/x', { method: 'POST', body: '{}' }), site, principal, cid, {}));
  const takeBack = (cid = CON) => answer(() => S.handleSalesContractWithdraw(site, principal, cid, {}));
  const tapped = () => Number(db.tables.presence_push_subscriptions[0].failures || 0), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const taps = async (want = 0) => { for (let k = 0; k < 150 && tapped() < want; k++) await wait(20); await wait(80); return tapped(); };
  // Home's rows about this deal, whichever way they are keyed; and how the bell files the notice, with the count beside it
  const about = async () => (await home()).rows.filter((r) => /^(deal:(accepted|signed)|next):/.test(r.key)).map((r) => `${r.key.split(':')[0]}: ${r.what}`);
  const bell = async () => { const feed = await quiet(() => W.buildPortalFeed('jwt', site, principal)), n = (feed.notices || []).find((x) => x.period === PERIOD);
    return n ? [n.tier, n.headline, n.body] : null; };
  const count = (rows) => F.studioBellCount({ notices: rows, newEnquiries: 0, proposedPlans: 0, proposedWrites: 0, filesPending: 0, openFeedback: 0, openSupport: 0, clientEvents: [], lastSeenAt: null });

  begin({ props: [prop(PROP, 'sent', 5)], cons: [con(CON, 'draft', 5)] });
  await accept(PROP);
  same('399 A1 they accept: the studio is told once, asked for the agreement, and Home has the job', [is(), body(), await taps(1), await about()], ['active', 'The client accepted your proposal. Prepare the agreement to sign when you’re ready.', 1, ['next: they said yes. Write the agreement.']]);
  const saidAt = row().created_at, out = await sendIt();
  same('399 A2 the agreement goes out: the notice goes with it, and Home asks for nothing on this deal', [out.status, is(), await about()], [200, 'dismissed', []]);
  const back = await takeBack();
  same('399 A3 taken back: the same notice asks again, in its own words, from the day they said yes, and the phone stays quiet', [back.status, is(), row().headline, body(), row().created_at === saidAt, await taps(1)], [200, 'active', 'Proposal accepted — Bakery site', 'The client accepted your proposal. Prepare the agreement to sign when you’re ready.', true, 1]);
  ok('399 A4 …Home has one row for it, the job', (await about()).length === 1 && /^next: /.test((await about())[0]), JSON.stringify(await about()));
  db.tables.presence_contracts.push(con(CON2, 'draft', 0.2, [PROP])); await sendIt(CON2);
  same('399 A5 a new one goes out: it goes again', [is(), await about()], ['dismissed', []]);

  // two yeses
  const ANOTHER = { headline: 'They accepted another proposal — Bakery site', body: 'It adds to what they already agreed on this deal. Bill it, or send its agreement, when you’re ready.' };
  begin({ props: [prop(PROP, 'accepted', 9), prop(P2, 'accepted', 4)], cons: [con(CON, 'draft', 2, [PROP]), con(CON2, 'draft', 1, [P2])], notices: [told(3, ANOTHER)] });
  await sendIt(CON); const one = is(); await sendIt(CON2);
  same('399 B1 two accepted, an agreement each: it stays until the second is out too', [one, is()], ['active', 'dismissed']);
  await takeBack(CON2);
  same('399 B2 …and the second taken back brings it back as it was', [is(), row().headline, body()], ['active', ANOTHER.headline, ANOTHER.body]);
  begin({ props: [prop(PROP, 'accepted', 9), prop(P2, 'accepted', 4)], cons: [con(CON, 'draft', 2, [PROP, P2])], notices: [told(3, ANOTHER)] });
  await sendIt(CON); same('399 B3 one agreement for both: it goes', is(), 'dismissed');
  const billed = { id: HAND, site_id: SITE, deal_id: DEAL, title: 'Website', status: 'paid', purpose: 'service', amount_cents: 10000, created_at: ago(7), created_by: 'owner@studio.test', payment_for: null, deleted_at: null };
  begin({ props: [prop(PROP, 'accepted', 9), prop(P2, 'accepted', 4)], cons: [con(CON, 'draft', 2, [P2])], notices: [told(3, ANOTHER)], invoices: [billed] });
  await sendIt(CON); same('399 B4 the first was billed and paid with no agreement: the second’s is the only one to send, so it goes', is(), 'dismissed');
  begin({ props: [prop(PROP, 'accepted', 9), prop(P2, 'accepted', 4)], cons: [con(CON, 'sent', 6)], notices: [told(3, ANOTHER)] });
  ok('399 B5 a second yes since the first agreement went out still asks, on Home too', (await about()).some((x) => /accepted another proposal/.test(x)) && is() === 'active', JSON.stringify([await about(), is()]));

  // a customer already: the rule that lists a deal's next job leaves customers out, so the notice is Home's only row
  const CONVERTED = { stage: 'won', converted_client_id: CUSTOMER, converted_at: ago(20) };
  begin({ props: [prop(P2, 'accepted', 4)], cons: [con(CON2, 'draft', 1, [P2])], notices: [told(3, ANOTHER)], deal: CONVERTED });
  const before = await about(); await sendIt(CON2); const after = await about(); await takeBack(CON2);
  same('399 C1 a customer says yes to more: Home asks for its agreement, stops when it is out, asks again when it is back', [before, after, await about()], [['deal: accepted another proposal — bill it or send its agreement'], [], ['deal: accepted another proposal — bill it or send its agreement']]);
  begin({ props: [prop(PROP, 'accepted', 40)], cons: [con(CON, 'sent', 38, [PROP])], notices: [told(39, { status: 'dismissed' })], deal: CONVERTED });
  await takeBack(CON); same('399 C2 …the yes from before they became a customer was settled then, and stays settled', is(), 'dismissed');

  // the agreement went in the same link, before they said yes
  begin({ props: [prop(PROP, 'draft', 2)], cons: [con(CON, 'draft', 1)] });
  const both = await answer(() => S.handleSalesDealSend(new Request('https://fn.test/x', { method: 'POST', body: '{}' }), site, principal, DEAL, {}));
  await accept(PROP);
  same('399 D1 the proposal and the agreement went in one link: the yes is told, and says whose move it is', [both.sent, is(), body(), await taps(1)], [{ proposal: true, contract: true }, 'active', 'The client accepted your proposal. The agreement is with them to sign.', 1]);
  same('399 D2 …with nothing asked on Home', await about(), []);
  same('399 D3 …and the bell has it as news, not as something that needs them', [is(), await bell(), count([row()])], ['active', ['update', 'Proposal accepted — Bakery site', 'The client accepted your proposal. The agreement is with them to sign.'], 0]);
  await takeBack(CON);
  same('399 D4 …taken back, it asks for an agreement in the usual words, and counts again', [is(), await bell(), count([row()])], ['active', ['needs_you', 'Proposal accepted — Bakery site', 'The client accepted your proposal. Prepare the agreement to sign when you’re ready.'], 1]);
  // every way a yes is worded, there and back
  const ways = [
    ['a price', [line(10000)], [], 'The client accepted your proposal. The agreement is with them to sign.', 'The client accepted your proposal. Prepare the agreement to sign when you’re ready.'],
    ['a price and a plan', [line(10000), plan(5000)], [], 'The client accepted your proposal: $100, then $50 a month. The agreement is with them to sign. Set up the retainer for the $50 a month from the deal (its amount is filled in).', 'The client accepted your proposal: $100, then $50 a month. Prepare the agreement to sign, and set up the retainer for the $50 a month from the deal (its amount is filled in).'],
    ['a plan alone', [plan(5000)], [], 'The client chose a plan of $50 a month, with no one-time fee. Set up the retainer from the deal (its amount is filled in). The agreement is with them to sign.', 'The client chose a plan of $50 a month, with no one-time fee. Set up the retainer from the deal (its amount is filled in), and prepare the agreement to sign.'],
    ['a second yes', [line(10000)], [prop(P2, 'accepted', 30)], 'It adds to what they already agreed on this deal. Its agreement is with them to sign.', 'It adds to what they already agreed on this deal. Bill it, or send its agreement, when you’re ready.'],
  ];
  for (const [what, lines, others, there, ask] of ways) {
    begin({ props: [prop(PROP, 'sent', 2, lines), ...others], cons: [con(CON, 'sent', 1.5, [PROP]), ...(others.length ? [con(CON2, 'signed', 28, [P2])] : [])] });
    await accept(PROP); const with_them = body(), listed = (await about()).filter((x) => /agreement/.test(x)); await takeBack(CON);   // a second yes: the first agreement is signed, so Start building is on Home, rightly
    same(`399 D5 ${what}, with its agreement out, then taken back`, [with_them, listed, body()], [there, [], ask]);
  }

  // a second plan while a retainer runs: its words are about the amount, so what is said of the agreement is added
  begin({ props: [prop(PROP, 'sent', 2, [plan(5000)]), prop(P2, 'accepted', 30, [plan(10000)])], cons: [con(CON, 'sent', 1.5, [PROP]), con(CON2, 'signed', 28, [P2])], deal: { retainer: { status: 'active', amount_cents: 10000, interval: 'month' } } });
  await accept(PROP); const short = body(); await takeBack(CON);
  ok('399 D6 a second plan accepted while a retainer runs: the amount first, then whose move the agreement is', /^The client accepted another proposal with a plan\. They agreed to \$150 a month\. .* Its agreement is with them to sign\.$/.test(short) && body() === short.replace('Its agreement is with them to sign.', () => 'Bill it, or send its agreement, when you’re ready.'), JSON.stringify([short, body()]));
  // drafted before the proposal, sent with it: the deal's own page says "The agreement is with them", so the notice does too
  begin({ props: [{ ...prop(PROP, 'sent', 2), created_at: ago(2.5) }], cons: [{ ...con(CON, 'sent', 2), created_at: ago(4) }], deal: { stage: 'contract' } });
  await accept(PROP);
  same('399 D7 an agreement drafted before their one proposal goes with it, as the deal’s own page says', [body(), await about(), (await theDeal()).title], ['The client accepted your proposal. The agreement is with them to sign.', [], 'The agreement is with them.']);
  begin({ props: [{ ...prop(PROP, 'sent', 2), created_at: ago(2.5) }], cons: [con(CON, 'signed', 9)], deal: { stage: 'contract' } });
  await accept(PROP);
  same('399 D8 …and one they had signed before it was written doesn’t: it still asks', body(), 'The client accepted your proposal. Prepare the agreement to sign when you’re ready.');

  // rows from before this: Home settles them for good
  begin({ props: [prop(PROP, 'accepted', 5)], cons: [con(CON, 'sent', 2, [PROP])], notices: [told(4)], deal: { stage: 'contract' } });
  same('399 E1 a notice from before this, its agreement out since: opening Home puts it right, for good', [await about(), is()], [[], 'dismissed']);
  begin({ props: [prop(PROP, 'accepted', 2)], cons: [con(CON, 'sent', 2)], notices: [told(1)], deal: { stage: 'contract' } });
  same('399 E2 …and one whose agreement went in the same link', [await about(), is()], [[], 'dismissed']);

  // what can't be read
  begin({ props: [prop(PROP, 'accepted', 5)], cons: [con(CON, 'draft', 2, [PROP])], notices: [told(4)] });
  world.down = (u) => u.includes('/presence_contracts?') && u.includes('deal_id=in.'); const blind = await sendIt(), kept = is(); const unread = await about(), still = is(); world.down = null;
  same('399 F1 the agreements can’t be read: the send goes ahead, and the notice stays until it can be told', [blind.status, kept, still, unread.length], [200, 'active', 'active', 1]);
  same('399 F2 …the next look at Home puts it right', [await about(), is()], [[], 'dismissed']);

  // ── the server's own answers, for the browser tests (tests/e2e/next-step-truths.spec.ts) ──
  const rowsOf = async () => { const h = await home(); return { total: h.total, rows: h.rows.map(({ key, kind, site_id, client_id, name, what, when, verb, href }) => ({ key, kind, site_id, client_id, name, what, when, verb, href })) }; };
  const out399 = {};
  begin({ props: [prop(PROP, 'sent', 5)], cons: [con(CON, 'draft', 5)] });
  await accept(PROP); out399.accepted = await rowsOf(); await sendIt(); out399.sent = await rowsOf();
  begin({ props: [prop(PROP, 'sent', 5)], cons: [con(CON, 'sent', 5)] });
  await accept(PROP); out399.together = await rowsOf();
  // on Home the bell reads its Updates from this same answer, not from the feed
  const { id: _id, created_at: _at, unread: _un, ...news } = (await home()).update_notices.find((n) => n.period === PERIOD) || {}; out399.news = news;
  // the live check's own customer: the agreement out unsigned, its deposit unpaid, the website being built
  begin({ props: [prop(PROP, 'accepted', 5)], cons: [con(CON, 'sent', 4)], deal: { stage: 'won', converted_client_id: CUSTOMER, converted_at: ago(3), converted_site_id: HERS },
    invoices: [{ id: DEP, site_id: SITE, deal_id: DEAL, title: 'Deposit', status: 'open', purpose: 'deposit', amount_cents: 5000, stripe_url: 'https://pay.example/d', first_sent_at: ago(4), created_at: ago(4), created_by: 'owner@studio.test', payment_for: null, due_date: null, deleted_at: null }],
    more: { presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', last_published_at: ago(300) }, { id: HERS, client_id: CUSTOMER, status: 'draft', edition: 'presence', last_published_at: null }] } });
  out399.path = await theDeal();
  ok('399 G1 the live check’s own customer, from the deal’s own read: Agreement not signed, Deposit not paid', out399.path.done.join() === 'enquiry,proposal,build' && JSON.stringify(out399.path.skipped) === '{"agreement":"Not signed","deposit":"Not paid"}', JSON.stringify(out399.path));
  const text = JSON.stringify(out399, null, 1) + '\n', file = new URL('../e2e/helpers/next-step-truths.json', import.meta.url);
  if (Deno.args.includes('--update')) await Deno.writeTextFile(file, text);
  if (Deno.env.get('PINNED_AT') !== 'evening') ok('399 G2 the browser tests’ answers are what the server says now (run this suite with --update after a change to its words)', (await Deno.readTextFile(file).catch(() => '')) === text, text.slice(0, 500));
}

console.log(`\nWhat the next step may ask for (sales items 399 to 401): ${pass} passed, ${fail} failed`);
if (fail) { console.log('FAILED:'); for (const n of failed) console.log('  ' + n); Deno.exit(1); }
