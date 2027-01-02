// ── "In one payment" asked for half at signing (sales item 634) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/pay_all_634_test.mjs
// The first choice of "How they'll pay" said "In one payment", and its agreement asked for a 50% deposit: with $3,000, the same
// $1,500 as "Half when they sign". Now that choice says what it does, and there is a true one: all of it when they sign, asked for
// at signing, with the agreement's four payment passages written for it. Made-up names; the clock is pinned; all else stands in.
import { at, deal, events, inv, iso, me, person, press, quiet, req, rows, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const C = await import('../../supabase/functions/presence/routes/commerce.ts');
const SCH = await import('../../supabase/functions/presence/lib/proposal_schedule.ts');
const AW = await import('../../supabase/functions/presence/lib/agreement_words.ts');
const { packLineItems } = await import('../../supabase/functions/presence/lib/sales_lifecycle.ts');
const { agreementFigures } = await import('../../supabase/functions/presence/lib/agreement_covers.ts');
const DAY = 86_400_000, T = Date.parse('2026-11-30T18:00:00Z'), ALL = [{ pct: 100, when: 'sign' }];
const kit = Deno.readTextFileSync(new URL('../../agreement-kit.js', import.meta.url));
const a = kit.indexOf('/* ==== agreement packages: start'), b = kit.indexOf('/* ==== agreement packages: end ==== */');
const PKGS = new Function(kit.slice(a, b) + '\nreturn DDS_AGREEMENT_PACKAGES;')();
const refused = (raw) => { const r = SCH.normalizeSchedule(raw); return r.ok ? '' : r.error; };

ok('1 one part is a schedule only when it is all of it, when they sign', SCH.normalizeSchedule(ALL).ok && JSON.stringify(SCH.normalizeSchedule(ALL).parts) === JSON.stringify(ALL)
  && [[{ pct: 100, when: 'done' }], [{ pct: 50, when: 'sign' }], [{ pct: 100, when: 'days', days: 5 }]].every((x) => /two parts or more/.test(refused(x))), SCH.normalizeSchedule(ALL));
const view = SCH.scheduleView(ALL, 300000);
ok('2 it reads as one payment, never "1 parts"', !!view && SCH.scheduleSummary(view, (c) => '$' + c / 100) === 'Paid in one payment · $3000 when you sign' && SCH.signingPart(ALL, 300000)?.label === 'Full payment', view);
for (const k of Object.keys(PKGS)) {
  const r = AW.partsIntoAgreement(PKGS[k].body, ALL, 300000);
  ok(`3 ${k}: the four payment passages say the whole sum is due at signing, and nothing promises half`, r.changed === 4 && !r.left && !/50%|Fifty percent|Balance due|\{\{(deposit|balance)_amount\}\}/.test(r.text)
    && r.text.includes('Payment:        $3,000 in full when you sign') && r.text.includes('The project fee of $3,000 is paid in full at signing and before work begins.') && r.text.includes('The total project fee is due in full upon signing, before work begins.'), r.changed);
  const p = AW.planIntoAgreement(r.text, { label: 'Care plan', cents: 9000, every: 'month' }, 300000);
  ok(`3 ${k}: …and a monthly plan beside it is still named`, /paid in full at signing and before work begins\. Then the Care plan is \$90 a month/.test(p.text), p.changed);
}
const prop = (x, schedule, over = {}) => ({ id: x.REC, site_id: x.SITE, deal_id: x.DEAL, title: 'Website', line_items: packLineItems([{ label: 'Design', qty: 1, unit_cents: 300000 }], schedule ? { schedule } : {}), subtotal_cents: 300000, currency: 'usd', terms: '', status: 'accepted', decided_at: iso(T - DAY), expires_at: null, sent_at: iso(T - 2 * DAY), deleted_at: null, created_at: iso(T - 2 * DAY), updated_at: iso(T - DAY), ...over });
const text = (schedule) => (schedule ? AW.partsIntoAgreement(PKGS.growth.body, schedule, 300000).text : PKGS.growth.body).replaceAll('{{deposit_amount}}', '$1,500').replaceAll('{{balance_amount}}', '$1,500').replaceAll('{{deal_value}}', '$3,000').replace(/\{\{\w+\}\}/g, 'x');
const seed = (schedule) => studio((x) => ({ presence_contacts: [person(x)], presence_deals: [deal(x, { stage: 'proposal', expected_value_cents: 300000 })], presence_proposals: [prop(x, schedule)],
  presence_contracts: [{ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, proposal_id: x.REC, title: 'Service agreement', body: text(schedule), content_hash: 'c'.repeat(64), terms_snapshot: {}, status: 'draft', created_at: iso(T - DAY), sent_at: null, signed_at: null, deleted_at: null, updated_at: iso(T - DAY) }] }), T);
const send = (x) => press(() => S.handleSalesContractSend(req({ names_ok: true }), siteOf(x), me(x), x.DOC, {}));
const asked = () => rows('presence_invoices').filter((i) => !i.deleted_at && i.status !== 'void');
// ═══ not offered yet: the rest of the agreement still speaks of an initial deposit that isn't refundable, and those are the lawyer's words ═══
{
  const PAGES = await import('../../supabase/functions/presence/routes/proposal_pages.ts'), LINES = [{ label: 'Design', qty: 1, unit_cents: 300000 }];
  const doors = (x) => [['a new proposal', () => S.handleSalesProposalCreate(req({ title: 'Website', line_items: LINES, schedule: ALL }), siteOf(x), me(x), x.DEAL, {}), 'draft'],
    ['a change to one', () => S.handleSalesProposalEdit(req({ title: 'Website', line_items: LINES, schedule: ALL }), siteOf(x), me(x), x.REC, {}), 'draft'],
    ['a new version', () => S.handleSalesProposalRevise(req({ title: 'Website', line_items: LINES, schedule: ALL }), siteOf(x), me(x), x.REC, {}), 'sent'],
    ['the proposal page', () => PAGES.handleProposalPagePut(req({ page: { price: { packages: [{ name: 'Growth', cents: 300000 }] } }, schedule: ALL }), siteOf(x), x.REC, {}), 'draft']];
  const all = () => rows('presence_proposals').filter((p) => /"pct":100/.test(JSON.stringify(p.line_items))).length;
  for (const on of [false, true]) for (let i = 0; i < 4; i++) {
    const x = seed(null), [what, go, status] = doors(x)[i]; rows('presence_proposals')[0].status = status;
    if (SCH.payAll) SCH.payAll.on = on;
    const r = await press(go);
    ok(on ? `0 …turned on, ${what} takes it` : `0 ${what} that asks for all of it at signing is refused in a sentence, and nothing is saved`, on ? r.status < 300 && all() === 1 : r.status === 422 && /isn’t offered yet\. Pick another way for them to pay\.$/.test(r.body.message) && !all() && rows('presence_proposals').length === 1, r);
  }
  for (const on of [true, false]) {
    if (SCH.payAll) SCH.payAll.on = on;
    const x = seed(null), list = await press(() => S.handleSalesServices(new Request('https://fn.test/x'), siteOf(x), me(x), {}));
    ok(`0 the page is told ${on ? 'to show it once it is turned on' : 'not to show it'}`, list.status === 200 && list.body.pay_all === on, list.body);
  }
  ok('0 as it is kept: off', /export const payAll = \{ on: false \};/.test(Deno.readTextFileSync(new URL('../../supabase/functions/presence/lib/proposal_schedule.ts', import.meta.url))));
}
{
  let x = seed(null), r = await send(x);
  ok('4 half to start: $1,500 is asked for at signing, as the agreement says', r.status === 200 && asked().length === 1 && asked()[0].amount_cents === 150000, [r, asked()]);
  x = seed(ALL); r = await send(x);
  ok('5 all of it when they sign: the whole $3,000 is asked for, and it isn’t called a part', r.status === 200 && asked().length === 1 && asked()[0].amount_cents === 300000 && asked()[0].purpose === 'deposit' && asked()[0].title === 'Full payment', [r, asked()]);
  at(T + DAY);
  const signed = await press(async () => S.handleSalesContractSign(req({ token: await S.signSalesToken({ t: 'flow', id: x.DEAL, site_id: x.SITE, exp: Math.floor(T / 1000) + 30 * 86400 }, S.linkSecret()), presented_hash: rows('presence_contracts')[0].content_hash, signer_name: 'Jordan Ellis', signer_email: 'jordan@client.example' }), x.DOC, {}));
  ok('6 they sign: nothing more is made to pay, and the link to pay is the whole sum', signed.status === 200 && asked().length === 1 && signed.body.data.pay_amount_cents === 300000, [signed, asked().length]);
  ok('6 …and the studio isn’t told that later parts are missing: there are none to make', !rows('presence_plan_notices').some((n) => /later parts/.test(`${n.headline} ${n.body}`)), rows('presence_plan_notices').map((n) => n.headline));
  Object.assign(asked()[0], { status: 'paid', paid_at: iso(T + DAY) });
  await quiet(() => C.invoicePaidEcho(asked()[0].id));
  ok('7 …and paid, the deal is won', rows('presence_deals')[0].stage === 'won' && events('stage_change').some((e) => e.to_stage === 'won'), rows('presence_deals')[0].stage);
}
for (const [what, change, told] of [['a part of it paid before they sign', (i) => { rows('presence_invoices').push({ ...i, id: crypto.randomUUID(), title: 'Part payment', purpose: 'service', amount_cents: 100000, status: 'paid', payment_for: i.id }); i.amount_cents = 200000; }, false], ['its amount changed before they sign', (i) => { i.amount_cents = 200000; }, true]]) {
  const x = seed(ALL); await send(x); change(asked()[0]); at(T + DAY);
  await press(async () => S.handleSalesContractSign(req({ token: await S.signSalesToken({ t: 'flow', id: x.DEAL, site_id: x.SITE, exp: Math.floor(T / 1000) + 30 * 86400 }, S.linkSecret()), presented_hash: rows('presence_contracts')[0].content_hash, signer_name: 'Jordan Ellis', signer_email: 'jordan@client.example' }), x.DOC, {}));
  ok(`6 …${what}: the studio is ${told ? 'told that not all of it was asked for' : 'not told that a part is missing'}`, rows('presence_contracts')[0].status === 'signed' && rows('presence_plan_notices').some((n) => /later parts/.test(n.headline)) === told, rows('presence_plan_notices').map((n) => n.headline));
}
{
  const p = (x, n, schedule) => prop({ ...x, REC: n }, schedule);
  const x = { SITE: 's', DEAL: 'd' };
  const both = agreementFigures([p(x, 'a', ALL), p(x, 'b', ALL)]), mixed = agreementFigures([p(x, 'a', ALL), p(x, 'b', null)]);
  ok('8 an agreement for two proposals, both paid when they sign: the whole of both is asked for', JSON.stringify(both.parts) === JSON.stringify(ALL) && both.total_cents === 600000, both);
  ok('8 …and one of them by halves: $4,500 at signing and $1,500 when it’s done', mixed.parts?.length === 2 && mixed.parts[0].cents === 450000 && mixed.parts[1].cents === 150000, mixed.parts);
}
done();
