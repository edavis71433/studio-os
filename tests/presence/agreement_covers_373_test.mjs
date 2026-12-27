// ── One agreement covers every accepted proposal that has none yet (sales item 373) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/agreement_covers_373_test.mjs
// With a $600 and a $50 proposal both accepted before any agreement was signed, the agreement described, priced and
// asked the deposit of the $50 one alone. The real routes run here, on the pretend database; the kit that writes the
// agreement's words is the page's own file.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock();
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_373');
const db = installFakePostgrest({});
const inner = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => { const url = String(u); if (url.includes('/rpc/rate_hit')) return new Response('true', { status: 200 }); if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) return new Response(JSON.stringify({ id: 'x', url: 'https://pay.example.test/x' }), { status: 200 }); return inner(u, i); };
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const C = await import('../../supabase/functions/presence/lib/agreement_covers.ts').catch(() => ({}));
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), P1 = id('c', 1), P2 = id('c', 2), P3 = id('c', 3), OWNER = id('d', 1), TPL = id('e', 9);
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }, who = { kind: 'client', userId: id('f', 9), email: 'owner@example.com' };
const at = (d, h = 10) => `2026-11-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`;
const prop = (pid, cents, day, meta, over = {}) => ({ id: pid, site_id: SITE, deal_id: DEAL, title: pid === P1 ? 'Bakery site' : 'Photo day', line_items: [{ label: pid === P1 ? 'Website' : 'Photos', qty: 1, unit_cents: cents }, ...(meta ? [{ __meta__: meta }] : [])], subtotal_cents: cents, status: 'accepted', version: 1, created_at: at(day), sent_at: at(day, 11), decided_at: at(day, 12), deleted_at: null, ...over });
const world = (props, more = {}) => db.reset({
  presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }], presence_locations: [], presence_settings: [], presence_identity: [{ site_id: SITE, business_name: 'Example Studio' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'proposal', expected_value_cents: 65000, deleted_at: null, contact_id: null, retainer: null, created_at: at(1), updated_at: at(1) }],
  presence_proposals: props, presence_contracts: [], presence_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_sales_templates: [{ id: TPL, site_id: SITE, kind: 'contract', name: 'Ours', title: '', body: 'The fee is {{deal_value}}. A deposit of {{deposit_amount}} is due.', line_items: [], deleted_at: null }], clients: [{ id: OWNER, name: 'Studio' }], ...more });
const req = (method, body) => new Request('https://fn.test/x', { method, body: body === undefined ? undefined : JSON.stringify(body) });
const out = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const deal = async () => (await out(await S.handleSalesDeal(req('GET'), site, who, DEAL, {}))).body.data;
const write = async (b) => out(await S.handleSalesContractCreate(req('POST', { title: 'Agreement', body: 'A 50% deposit is due on signing.', ...b }), site, who, DEAL, {}));
const cons = () => db.tables.presence_contracts, invs = () => db.tables.presence_invoices;
const signIt = (k, day) => Object.assign(k, { status: 'signed', sent_at: at(day, 14), signed_at: at(day, 15) });
const kit = new Function(`${Deno.readTextFileSync(new URL('../../agreement-kit.js', import.meta.url))}\nreturn { agreementFromProposal, coveredProposals: typeof coveredProposals === 'function' ? coveredProposals : null, dealParts, dealForDocs, partsIntoAgreement, planIntoAgreement, docPlaceholderValues, fillDocPlaceholders, partsPassages };`)();
globalThis.ddsMoney = (c) => '$' + (c / 100).toLocaleString('en-US');

// ── two accepted, no agreement: the deal read says so, and one agreement takes in both ──
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
let d = await deal();
ok('the deal says an agreement written now covers both, $650 in all', d.to_agree?.count === 2 && d.to_agree.total_cents === 65000 && d.to_agree.ids.includes(P1) && d.to_agree.ids.includes(P2), JSON.stringify(d.to_agree));
ok('…that one deposit of $325 goes with it', d.deposit_next?.mint === true && d.deposit_next.amount_cents === 32500 && d.deposit_next.contract_id === '', JSON.stringify(d.deposit_next));
ok('…and the next job says it is written from the 2 proposals', /from the 2 proposals they accepted/.test(d.next_job?.words || ''), d.next_job?.words);
let r = await write({ covers: d.to_agree?.ids, proposal_id: P2 });
ok('the agreement keeps which proposals it is for', r.status === 201 && cons()[0].terms_snapshot?.covers?.length === 2, JSON.stringify(cons()[0]?.terms_snapshot));
let plan = await S.depositPlanFor(site, cons()[0]);
ok('…so it asks one deposit, half of both, $325 (it asked $25)', plan.mint === true && plan.amount_cents === 32500, JSON.stringify(plan.amount_cents));
db.tables.presence_proposals.unshift(prop(P3, 100000, 20));
plan = await S.depositPlanFor(site, cons()[0]);
ok('a third proposal accepted before it goes out changes nothing in it', plan.amount_cents === 32500, String(plan.amount_cents));
const sent = await out(await S.handleSalesContractSend(req('POST'), site, who, cons()[0].id, {}));
ok('sending it makes one deposit invoice, $325', sent.status === 200 && invs().length === 1 && invs()[0].purpose === 'deposit' && invs()[0].amount_cents === 32500, JSON.stringify(invs().map((i) => i.amount_cents)));
await S.handleSalesContractSend(req('POST'), site, who, cons()[0].id, {});
ok('…and sending again never makes a second', invs().length === 1);

// ── what counts as covered ──
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
await write({ covers: [P1, P2] }); signIt(cons()[0], 7);
d = await deal();
ok('both signed for: nothing is left to agree', d.to_agree === null, JSON.stringify(d.to_agree));
db.tables.presence_proposals.unshift(prop(P3, 100000, 9));
ok('a later one has none yet, and it alone is the newest, so the page goes on as before', (await deal()).to_agree === null);
r = await write({});
ok('…and its agreement is for that one only', JSON.stringify(cons().at(-1).terms_snapshot?.covers) === JSON.stringify([P3]), JSON.stringify(cons().at(-1).terms_snapshot));
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
cons().push({ id: id('e', 1), site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Old', body: 'A deposit.', terms_snapshot: {}, content_hash: 'h', status: 'signed', created_at: at(3, 13), sent_at: at(3, 14), signed_at: at(3, 15), deleted_at: null });
ok('one signed before this was kept covers the work it was written for: the $50 extra is on its own', (await deal()).to_agree === null && (await write({})).status === 201 && JSON.stringify(cons().at(-1).terms_snapshot?.covers) === JSON.stringify([P2]), JSON.stringify(cons().at(-1).terms_snapshot));
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
cons().push({ id: id('e', 1), site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Out', body: 'A deposit.', terms_snapshot: { covers: [P1] }, content_hash: 'h', status: 'sent', created_at: at(3, 13), sent_at: at(3, 14), signed_at: null, deleted_at: null });
invs().push({ id: id('f', 1), site_id: SITE, deal_id: DEAL, title: 'Deposit', purpose: 'deposit', status: 'open', amount_cents: 30000, stripe_url: 'https://pay.example.test/d', created_at: at(3, 14), deleted_at: null });
d = await deal();
ok('one sent and not signed is replaced by the next, so the next carries its work too', d.to_agree?.count === 2, JSON.stringify(d.to_agree));
ok('…and its open $300 deposit is said, beside the $325 the new one makes, never a second one', d.deposit_next?.mint === false && d.deposit_next.open?.amount_cents === 30000 && d.deposit_next.new_cents === 32500, JSON.stringify(d.deposit_next));

// ── a revision, a wrong name, a failed read ──
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
await write({ covers: [P1, P2] });
db.tables.presence_proposals.find((p) => p.id === P1).line_items.push({ __meta__: { superseded_by: P3 } });
db.tables.presence_proposals.unshift(prop(P3, 70000, 6, { revised_from: P1 }));
ok('a covered proposal revised since counts at its new price: half of $750', (await S.depositPlanFor(site, cons()[0])).amount_cents === 37500, String((await S.depositPlanFor(site, cons()[0])).amount_cents));
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
r = await write({ covers: [P1, id('c', 8)] });
ok('a proposal that isn’t accepted on this deal is refused, and nothing is saved', r.status === 409 && cons().length === 0, JSON.stringify(r));
db.fail.add('presence_proposals');
r = await write({ covers: [P1, P2] });
db.fail.delete('presence_proposals');
ok('the proposals can’t be read: nothing is saved, and it says to try again', r.status === 503 && cons().length === 0, JSON.stringify(r));
r = await write({ terms_snapshot: { covers: [id('c', 8)], note: 'x' } });
ok('the list can’t be slipped in with the terms', r.status === 201 && !cons()[0].terms_snapshot.covers && cons()[0].terms_snapshot.note === 'x', JSON.stringify(cons()[0]?.terms_snapshot));
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
r = await write({ body: undefined, template_id: TPL });
ok('a saved agreement is filled from both', cons()[0]?.body === 'The fee is $650. A deposit of $325 is due.' && cons()[0].terms_snapshot.covers?.length === 2, cons()[0]?.body);

// ── paid in parts, and plans ──
const half = { schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] }, dated = { schedule: [{ pct: 20, when: 'sign' }, { pct: 80, when: 'days', days: 30, auto: true }] };
if (C.agreementFigures) {
  const f = C.agreementFigures;
  let x = f([prop(P2, 5000, 5, half), prop(P1, 60000, 3, half)]);
  ok('paid the same way: the same parts, of the added-up price', x.total_cents === 65000 && JSON.stringify(x.parts.map((q) => [q.pct, q.when])) === '[[50,"sign"],[50,"done"]]' && !('cents' in x.parts[0]));
  x = f([prop(P2, 10000, 5, dated), prop(P1, 60000, 3)]);
  ok('paid in different ways: each keeps its time, and what is due at signing is one sum', JSON.stringify(x.parts.map((q) => [q.when, q.cents])) === '[["sign",32000],["days",8000],["done",30000]]', JSON.stringify(x.parts));
  ok('…which always comes to the whole price', x.parts.reduce((n, q) => n + q.cents, 0) === x.total_cents);
  x = f([prop(P2, 0, 5, { recurring: { label: 'Care', cents: 2500, every: 'month' } }), prop(P1, 60000, 3)]);
  ok('a plan priced only by the month adds its plan and no fee', x.total_cents === 60000 && x.parts === null && x.plan.cents === 2500 && x.value_cents === 90000, JSON.stringify(x));
  x = f([prop(P2, 0, 5, { recurring: { label: 'Care', cents: 2500, every: 'month' } }), prop(P1, 60000, 3, { recurring: { label: 'Hosting', cents: 1500, every: 'month' } })]);
  ok('two plans by the month are added up', x.plan.cents === 4000 && x.plan.every === 'month' && x.plan.label === 'monthly total', JSON.stringify(x.plan));
  x = f([prop(P2, 0, 5, { recurring: { label: 'Domain', cents: 9900, every: 'year' } }), prop(P1, 60000, 3, { recurring: { label: 'Hosting', cents: 1500, every: 'month' } })]);
  ok('one by the month and one by the year are both kept', x.plan.cents === 1500 && x.plan.also?.cents === 9900, JSON.stringify(x.plan));
} else ok('the figures are worked out in one place', false);
world([prop(P2, 10000, 5, dated), prop(P1, 60000, 3)]);
await write({ covers: [P1, P2] });
plan = await S.depositPlanFor(site, cons()[0]);
ok('parts paid in different ways still ask one deposit, $320', plan.mint === true && plan.amount_cents === 32000, JSON.stringify(plan));
invs().push({ id: id('f', 1), site_id: SITE, deal_id: DEAL, title: 'Part 1 of 3', purpose: 'deposit', status: 'open', amount_cents: 32000, created_at: at(7, 14), deleted_at: null });
await S.mintLaterParts(SITE, DEAL, '2026-11-08', cons()[0]);
const later = invs().slice(1);
ok('signing makes the other two parts, $80 in 30 days and $300 when the work is done', JSON.stringify(later.map((i) => [i.amount_cents, i.due_date])) === '[[8000,"2026-12-08"],[30000,null]]' && /^Part 2 of 3/.test(later[0].title), JSON.stringify(later.map((i) => [i.title, i.amount_cents, i.due_date])));
await S.mintLaterParts(SITE, DEAL, '2026-11-08', cons()[0]);
ok('…once', invs().length === 3);

// ── the words the client signs ──
const words = (props, agree) => { const covers = kit.coveredProposals ? kit.coveredProposals(props, agree) : [props[0]], parts = kit.dealParts(props, agree);
  const own = kit.agreementFromProposal(covers, 'America/Los_Angeles');
  return kit.fillDocPlaceholders(kit.planIntoAgreement(parts ? kit.partsIntoAgreement(own, parts.parts, parts.total).text : own, agree.plan, agree.total_cents).text, kit.docPlaceholderValues(kit.dealForDocs({ expected_value_cents: 1 }, props, agree), { name: 'Sam Lee' }, 'Example Studio')); };
{ const two = [prop(P2, 5000, 5), prop(P1, 60000, 3)]; world(two);
  const t = words(two, (await deal()).to_agree || {});
  ok('its words name both, oldest first, and the price of both', /Project: {8}Bakery site and Photo day/.test(t) && /Project fee: {4}\$650 \(flat\)/.test(t) && /50% deposit \(\$325\)/.test(t), t.slice(0, 700));
  ok('…each with its own lines, and what is built for each', /Bakery site:\nWebsite +\$600\n\nPhoto day:\nPhotos +\$50\n\nProject fee +\$650/.test(t) && /2\. WHAT GETS BUILT\n\nBakery site:\nWebsite\n\nPhoto day:\nPhotos/.test(t), t.slice(700, 2200));
  ok('…and says how many they accepted, and when', /chose in the 2 proposals they accepted on Nov 3, 2026 and Nov 5, 2026;/.test(t)); }
{ const mix = [prop(P2, 10000, 5, { ...dated, recurring: { label: 'Domain', cents: 9900, every: 'year' } }), prop(P1, 60000, 3, { recurring: { label: 'Hosting', cents: 1500, every: 'month' } })]; world(mix);
  const agree = (await deal()).to_agree || {}, t = words(mix, agree);
  ok('mixed parts read as sums, with no percents and no half and half left', /In 3 parts: \$320 when you sign · \$80 30 days after you sign · \$300 when the work is done/.test(t) && !/50% deposit|Fifty percent/.test(t) && !/\{\{/.test(t), (t.match(/Payment:.*/) || [])[0]);
  ok('…and both plans are in it', /then \$15 a month and \$99 a year/.test(t) && /Hosting, each month +\$15/.test(t) && /Domain, each year +\$99/.test(t), (t.match(/Project fee:.*/) || [])[0]);
  const PS = await import('../../supabase/functions/presence/lib/agreement_words.ts');
  ok('the page and the server write the same payment words', agree.parts && JSON.stringify(kit.partsPassages(agree.parts, 70000)) === JSON.stringify(PS.partsPassages(agree.parts, 70000)) && kit.planIntoAgreement(PS.HALF_PASSAGES.fee, agree.plan, 1).text === PS.planIntoAgreement(PS.HALF_PASSAGES.fee, agree.plan, 1).text && kit.planIntoAgreement(PS.HALF_PASSAGES.terms, agree.plan, 0).text === PS.planIntoAgreement(PS.HALF_PASSAGES.terms, agree.plan, 0).text); }

// ── a deposit voided, then more work accepted: the promised fresh one (Dec 21 read-through) ──
const NOT_NOW = /void the open one, then send: a fresh one is made from the new price/;
const con = (n, covers, status, day, over = {}) => ({ id: id('e', n), site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Agreement', body: 'A 50% deposit is due on signing.', terms_snapshot: covers ? { covers } : {}, content_hash: 'h', status, created_at: at(day, 13), sent_at: status === 'draft' ? null : at(day, 14), signed_at: status === 'signed' ? at(day, 15) : null, deleted_at: null, ...over });
const inv = (n, cents, day, over = {}) => ({ id: id('f', n), site_id: SITE, deal_id: DEAL, title: 'Invoice', purpose: 'final', status: 'open', amount_cents: cents, stripe_url: 'https://pay.example.test/d', created_at: at(day, 16), deleted_at: null, payment_for: null, ...over });
const send = async (k) => out(await S.handleSalesContractSend(req('POST'), site, who, k.id, {}));
const deposits = () => invs().filter((i) => i.purpose === 'deposit' && i.status !== 'void');
const asked = [];
const ask = new Function('ddsConfirm', `${Deno.readTextFileSync(new URL('../../agreement-kit.js', import.meta.url))}\nreturn askCorrectedDeposit;`)(async (q) => { asked.push(q); return true; });

world([prop(P2, 5000, 5), prop(P1, 60000, 3)], {});
cons().push(con(1, [P1], 'sent', 4)); invs().push(inv(1, 30000, 4, { title: 'Deposit', purpose: 'deposit' }));
d = await deal(); await ask(d.deposit_next, '');
ok('more work accepted while a deposit is open: the question promises a fresh one once it is voided', NOT_NOW.test(asked.at(-1)?.text || ''), asked.at(-1)?.text);
invs()[0].status = 'void';
d = await deal();
ok('…and once it is voided, the deal read says a fresh $325 goes with the new agreement', d.deposit_next?.mint === true && d.deposit_next.fresh === true && d.deposit_next.amount_cents === 32500, JSON.stringify(d.deposit_next));
await ask(d.deposit_next, '');
ok('…asked as this agreement, not a corrected one', asked.at(-1)?.title === 'Send this agreement?' && /a fresh one for \$325/.test(asked.at(-1)?.text || ''), JSON.stringify(asked.at(-1)));
await write({ covers: [P1, P2] });
await send(cons().at(-1));
ok('…and sending makes it, $325', deposits().length === 1 && deposits()[0].amount_cents === 32500, JSON.stringify(invs().map((i) => [i.status, i.amount_cents])));
await send(cons().at(-1));
ok('…once, however often it is sent', deposits().length === 1);
deposits()[0].status = 'void';
await send(cons().at(-1));
ok('…and one voided after that stays voided when the same agreement is sent again', deposits().length === 0);
await write({ covers: [P1, P2] });
await send(cons().at(-1));
ok('a deposit voided with nothing accepted since stays the studio’s own call, in a new agreement too', deposits().length === 0, JSON.stringify(invs().map((i) => [i.status, i.amount_cents])));

world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
invs().push(inv(1, 10000, 6, { title: 'Deposit', purpose: 'deposit' }));   // asked for by hand, after both were accepted
d = await deal(); await ask(d.deposit_next, '');
ok('a deposit made after they accepted it all: no fresh one is promised, since voiding it makes none', !!asked.at(-1) && /\$100/.test(asked.at(-1).text) && !NOT_NOW.test(asked.at(-1).text) && /request the new amount/.test(asked.at(-1).text), asked.at(-1)?.text);
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
cons().push(con(1, [P1], 'sent', 4)); invs().push(inv(1, 30000, 4, { title: 'Deposit', purpose: 'deposit', status: 'void' }));
db.tables.presence_proposals.find((p) => p.id === P2).decided_at = null; db.tables.presence_proposals.find((p) => p.id === P2).created_at = at(2);
ok('a yes with no time kept is not taken for a later one', (await S.depositPlanFor(site, con(2, [P1, P2], 'draft', 6))).mint === false);

// ── work already billed is left out, unless the studio ticks it (Dec 21 read-through) ──
const ticks = (x) => (x?.choices || []).map((c) => [c.id, c.ticked]);
const preview = async (covers) => out(await S.handleSalesContractCreate(req('POST', { preview: true, covers }), site, who, DEAL, {}));
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]);
d = await deal();
ok('two accepted and nothing billed: both are listed with their price, both ticked', JSON.stringify(ticks(d.to_agree)) === JSON.stringify([[P2, true], [P1, true]]) && d.to_agree.choices.map((c) => c.price).join() === '$50,$600' && d.to_agree.choices.every((c) => !c.billed), JSON.stringify(d.to_agree?.choices));
invs().push(inv(1, 60000, 4, { status: 'paid', title: 'Bakery site' }));
d = await deal();
ok('one invoiced since its yes: its tick is off, with the reason', JSON.stringify(ticks(d.to_agree)) === JSON.stringify([[P2, true], [P1, false]]) && /\$600/.test(d.to_agree.choices[1].billed || '') && !d.to_agree.choices[0].billed, JSON.stringify(d.to_agree));
ok('…and the price and the deposit are of the $50 one alone', d.to_agree?.total_cents === 5000 && JSON.stringify(d.to_agree.ids) === JSON.stringify([P2]) && d.deposit_next?.amount_cents === 2500, JSON.stringify([d.to_agree?.total_cents, d.deposit_next]));
ok('…and the next job says one proposal, not two', /the proposal they accepted/.test(d.next_job?.words || ''), d.next_job?.words);
r = await write({ body: undefined, template_id: TPL });
ok('a saved agreement in one tap leaves it out too', cons()[0]?.body === 'The fee is $50. A deposit of $25 is due.' && JSON.stringify(cons()[0].terms_snapshot.covers) === JSON.stringify([P2]), cons()[0]?.body);
const before = JSON.stringify(db.tables);
r = await preview([P1, P2]);
ok('ticking it again: the server gives the figures of both, and nothing is saved', r.status === 200 && r.body.data.to_agree.total_cents === 65000 && r.body.data.deposit_next.amount_cents === 32500 && JSON.stringify(ticks(r.body.data.to_agree)) === JSON.stringify([[P2, true], [P1, true]]) && JSON.stringify(db.tables) === before, JSON.stringify(r));
r = await preview([]);
ok('none ticked is refused in plain words', r.status === 422 && /at least one/i.test(r.body.message || ''), JSON.stringify(r));
r = await preview([id('c', 8)]);
ok('one that isn’t on the deal is refused', r.status === 409, JSON.stringify(r));
r = await write({ covers: [P1, P2] });
ok('ticked by hand, the agreement covers it', r.status === 201 && cons().at(-1).terms_snapshot.covers.length === 2);
for (const [why, over] of [['voided', { status: 'void' }], ['the deposit', { purpose: 'deposit' }], ['made before the yes', { created_at: at(2) }], ['a payment toward another invoice', { payment_for: id('f', 7) }]]) {
  world([prop(P2, 5000, 5), prop(P1, 60000, 3)]); invs().push(inv(1, 60000, 4, over));
  ok(`an invoice that is ${why} doesn’t count as billing it`, (await deal()).to_agree?.count === 2);
}
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]); invs().push(inv(1, 65000, 6));
d = await deal();
ok('all billed: the newest stays ticked, and both say why', JSON.stringify(ticks(d.to_agree)) === JSON.stringify([[P2, true], [P1, false]]) && d.to_agree.choices.every((c) => /\$650/.test(c.billed)), JSON.stringify(d.to_agree?.choices));
db.fail.add('presence_invoices');
r = await write({ body: undefined, template_id: TPL });
db.fail.delete('presence_invoices');
ok('the invoices can’t be read: a one-tap agreement waits instead of guessing', r.status === 503 && cons().length === 0, JSON.stringify(r));
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]); cons().push(con(1, [P1], 'signed', 4));
r = await write({ covers: [P1, P2] });
ok('one already signed for can’t go in another agreement', r.status === 409 && cons().length === 1, JSON.stringify(r));
// a draft that covers two, and one of them is invoiced before it goes out
world([prop(P2, 5000, 5), prop(P1, 60000, 3)]); cons().push(con(1, [P1, P2], 'draft', 6)); invs().push(inv(1, 60000, 7));
d = await deal();
ok('a draft with work invoiced after it was written says so before it goes', /\$600/.test(d.contracts[0].agrees?.billed_since || ''), JSON.stringify(d.contracts[0].agrees));
invs()[0].created_at = at(5, 20);
ok('…and not when it was invoiced before: it was ticked by hand', !(await deal()).contracts[0].agrees?.billed_since);
asked.length = 0;
await ask(null, id('e', 1), { billed_since: 'An invoice for $600 was made after this agreement was written.' });
ok('…and the page asks before that draft is sent', asked.length === 1 && /billed already/.test(asked[0].title) && /\$600/.test(asked[0].text), JSON.stringify(asked));
// signed for the plan alone, with the $600 job billed apart: its deposit isn't missing, since the agreement had none to ask
const N = await import('../../supabase/functions/presence/lib/next_step.ts');
{ const two = [prop(P2, 0, 5, { recurring: { label: 'Care', cents: 2500, every: 'month' } }), prop(P1, 60000, 3)];
  const facts = { deal: { id: DEAL, stage: 'contract', expected_value_cents: 65000, retainer: { status: 'active', amount_cents: 2500, interval: 'month' } }, proposals: two, invoices: [inv(1, 60000, 4, { status: 'paid' })], today: '2026-11-20' };
  const step = (covers) => N.nextStep({ ...facts, contracts: [con(1, covers, 'signed', 7, { body: 'A deposit is due on signing.' })] })?.key;
  ok('the next job after signing reads what that agreement covers', step([P2]) !== 'deposit:missing' && step([P1, P2]) === 'deposit:missing', JSON.stringify([step([P2]), step([P1, P2])])); }
// ── a first agreement beside an older open deposit (sales item 397) ──
world([prop(P1, 60000, 3)]); invs().push(inv(1, 5000, 1, { title: 'Deposit', purpose: 'deposit' }));
d = await deal(); await ask(d.deposit_next, '');
ok('397: one new proposal, a $50 deposit open from before: the page asks, with both numbers', d.to_agree === null && d.deposit_next?.open?.amount_cents === 5000 && d.deposit_next.new_cents === 30000 && /\$50, goes with it as it is/.test(asked.at(-1)?.text || '') && /makes it \$300/.test(asked.at(-1).text), JSON.stringify([d.deposit_next, asked.at(-1)?.text]));
ok('397: …as a first agreement, and it says a fresh one is made once the old one is voided', asked.at(-1)?.title === 'Send this agreement?' && NOT_NOW.test(asked.at(-1)?.text || ''), JSON.stringify(asked.at(-1)));
await write({ proposal_id: P1 }); d = await deal(); let n397 = asked.length; await ask(d.deposit_next, cons()[0].id);
ok('397: the same for one saved as a draft', asked.length === n397 + 1 && d.deposit_next?.contract_id === cons()[0].id, JSON.stringify(d.deposit_next));
invs()[0].amount_cents = 30000; d = await deal(); n397 = asked.length; await ask(d.deposit_next, cons()[0].id);
ok('397: an open deposit at the agreement’s own amount: nothing to ask', asked.length === n397, JSON.stringify(asked.at(-1)));
invs()[0].amount_cents = 5000; invs()[0].processing_since = at(4); d = await deal(); n397 = asked.length; await ask(d.deposit_next, cons()[0].id);
ok('397: one whose payment is on its way can’t be voided, so it isn’t asked', asked.length === n397, JSON.stringify(asked.at(-1)));
world([prop(P1, 60000, 3)]); d = await deal();
ok('397: no deposit open: as before, nothing', d.deposit_next === null, JSON.stringify(d.deposit_next));
world([prop(P1, 60000, 3)]); cons().push(con(1, [P1], 'draft', 4, { body: 'Paid in full when it is done.' })); invs().push(inv(1, 5000, 1, { title: 'Deposit', purpose: 'deposit' }));
d = await deal(); await ask(d.deposit_next, cons()[0].id);
ok('397: an agreement that asks for no deposit says the open one stays, and is asked for at signing', /asks for no deposit/.test(asked.at(-1)?.text || '') && /\$50, stays open/.test(asked.at(-1).text), JSON.stringify([d.deposit_next, asked.at(-1)?.text]));
world([prop(P1, 60000, 3)]); db.fail.add('presence_invoices'); plan = await S.depositPlanFor(site, con(1, [P1], 'draft', 4)); db.fail.clear();
ok('397: deposits that can’t be read are never taken for none: no second one is made', plan.mint === false && plan.unread === true, JSON.stringify(plan));

// The fingerprint in a signed copy is of the words that were kept. They are cut at 50,000 letters, and this agreement has an
// emoji right there: the database keeps no half of one, and the fingerprint was worked out with it (second reader, Dec 27).
const { contractHash } = await import('../../supabase/functions/presence/lib/sales_lifecycle.ts');
world([prop(P1, 60000, 3)]);
r = await write({ body: `${'a'.repeat(49999)}\u{1F91D} Agreed.`, covers: [P1], terms_snapshot: { note: 'Agreed \u{1F91D}'.slice(0, 8) } });
const stored = cons()[0] || {};
ok('an agreement cut inside an emoji: its fingerprint is of what is stored', r.status === 201 && stored.body === 'a'.repeat(49999) && stored.terms_snapshot?.note === 'Agreed ' && stored.content_hash === await contractHash(stored.body, stored.terms_snapshot) && r.body.data.content_hash === stored.content_hash, JSON.stringify([r.status, stored.body?.length, stored.terms_snapshot, stored.content_hash]));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
