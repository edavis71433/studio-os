// ── Sales items 221, 228 and 229 (Nov 29 2026 review): deleting a deal, the corrected
//    agreement's deposit, and Not a fit naming everything still live ──
//   deno run --allow-read --allow-env --allow-net tests/presence/deals_nov29_test.mjs
// 221: deleting a deal left its sent proposal, estimate and agreement out; three days later the
//      automatic reminder emailed the client three times, two links were dead, and the estimate
//      could still be approved. Delete now withdraws what is out (as Not a fit does), Restore
//      puts it back, and the reminder, accept, approve and sign refuse for a deleted deal.
// 228: after "Take it back" with the deposit voided, the corrected agreement asked for nothing,
//      so the client signed, found nothing to pay, and the deal moved to Won. Now its first send
//      makes a fresh deposit from the new price, and the deal read says so for the Send question.
// 229: Not a fit asked only about the deposit; now its answer names every sent, unpaid invoice
//      and a retainer waiting for approval, for one "Void and cancel them too?".
// The page halves are in tests/e2e/deals-nov29.spec.ts. Every name is made up; the clock is pinned.
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.set('STRIPE_SECRET', 'sk_test_stub');   // stripe.ts reads it as it loads: set before the imports
Deno.env.delete('OPS_ALERT_EMAIL');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
const restoreClock = pinClock();
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5');
const PROP = uuid('6'), EST = uuid('7'), CON = uuid('8'), CON2 = uuid('9'), DEP = uuid('a'), INV = uuid('b'), DRAFT_INV = uuid('c'), PAID = uuid('d'), SETTLING = uuid('e');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
const mail = [], stripe = [];
const answer = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') { mail.push(JSON.parse(String(init.body || '{}'))); return answer({ id: 'em_' + mail.length }); }
  if (u.hostname === 'api.stripe.com') {
    const form = Object.fromEntries(new URLSearchParams(String(init.body || '')));
    stripe.push({ path: u.pathname, form });
    if (u.pathname === '/v1/prices') return answer({ id: `price_${stripe.length}`, unit_amount: Number(form.unit_amount) });
    if (u.pathname === '/v1/payment_links') return answer({ id: `plink_${stripe.length}`, url: `https://pay.example.test/${form['metadata[presence_invoice_id]'] || stripe.length}` });
    if (u.pathname.startsWith('/v1/payment_links/')) return answer({ id: u.pathname.split('/').pop(), active: false });
    return answer({});
  }
  return pg(url, init);
};
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');
const ES = await import('../../supabase/functions/presence/routes/estimates.ts');
const LC = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const DA = await import('../../supabase/functions/presence/crm/deal_activity.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const ago = (d) => daysFrom(PINNED_NOW, -d), ahead = (d) => daysFrom(PINNED_NOW, d);
const T = (name) => db.tables[name] || [];
const row = (name, id) => T(name).find((x) => x.id === id);
const settle = () => new Promise((s) => setTimeout(s, 20));
const token = (t, id) => SALES.signSalesToken({ t, id, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 30 * 86400 }, SALES.linkSecret());
const HASH = 'c0'.repeat(32);
const BODY_DEPOSIT = 'A deposit of 50% of the total project fee is due when you sign.';
const lines = (cents, meta) => [{ label: 'Website', qty: 1, unit_cents: cents }, ...(meta ? [{ __meta__: meta }] : [])];

const world = (extra = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }],
    presence_identity: [{ site_id: SITE, business_name: 'Blue Finch Studio' }],
    presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Juniper Floral shop', stage: 'contract', contact_id: CT, expected_value_cents: 0, retainer: null, converted_client_id: null, converted_site_id: null, deleted_at: null, created_at: ago(30) }],
    presence_contacts: [{ id: CT, site_id: SITE, name: 'Sam Lee', email: 'sam@example.org', company: 'Juniper Floral', deleted_at: null }],
    presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Shop website', line_items: lines(300000), status: 'sent', version: 1, sent_at: ago(4), expires_at: ahead(26), created_at: ago(5), deleted_at: null }],
    presence_estimates: [{ id: EST, site_id: SITE, deal_id: DEAL, title: 'Logo', line_items: lines(50000), status: 'sent', sent_at: ago(4), expires_at: ahead(26), created_at: ago(5), deleted_at: null }],
    presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: BODY_DEPOSIT, content_hash: HASH, terms_snapshot: {}, status: 'sent', sent_at: ago(4), created_at: ago(5), deleted_at: null }],
    presence_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_sign_evidence: [], presence_form_submissions: [],
    ...extra,
  });
  db.fail.add('rpc/rate_hit');
  mail.length = 0; stripe.length = 0;
};
const deal = () => row('presence_deals', DEAL);
const lineOf = (change) => T('presence_deal_events').filter((e) => e.kind === 'note' && e.detail?.change === change).map((e) => DA.dealChangeLine(e.detail));

// ═══ 221: deleting a deal withdraws what is out, and Restore puts it back ═══
world();
{
  const r = await res(await SALES.handleSalesDeal(req('DELETE', `/sales/deals/${DEAL}`), site, owner, DEAL, cors));
  eq('221: delete withdraws the sent proposal, estimate and agreement, and says how many', [r.status, r.body?.data?.withdrawn], [200, { proposals: 1, estimates: 1, agreements: 1 }]);
  eq('221: …each marked as withdrawn because the deal was deleted', [row('presence_proposals', PROP).status, row('presence_estimates', EST).status, row('presence_contracts', CON).status, row('presence_contracts', CON).withdrawn_why], ['withdrawn', 'withdrawn', 'voided', 'deal_deleted']);
  eq('221: the deal\'s history says so', lineOf('withdrawn'), ['The proposal, the estimate and the agreement were withdrawn: the deal was deleted']);
  await LC.runSalesDocReminders(20); await settle();
  ok('221: three days on, the automatic reminder emails nobody', mail.length === 0 && !T('presence_plan_notices').length, JSON.stringify(mail.map((m) => m.subject)));
  const back = await res(await SALES.handleSalesRestoreDeal(site, DEAL, cors, owner));
  eq('221: Restore brings the deal back and puts all three back out', [back.status, back.body?.data?.put_back, row('presence_proposals', PROP).status, row('presence_estimates', EST).status, row('presence_contracts', CON).status, row('presence_contracts', CON).withdrawn_why], [200, 3, 'sent', 'sent', 'sent', '']);
  eq('221: …and the history says that too', lineOf('restored'), ['The proposal, the estimate and the agreement were put back out, with the deal']);
}

// a deal deleted before this release: its documents were never withdrawn (0302 does it once)
world({ presence_deals: [{ id: DEAL, site_id: SITE, title: 'Juniper Floral shop', stage: 'contract', contact_id: CT, expected_value_cents: 0, retainer: null, deleted_at: ago(2), created_at: ago(30) }] });
{
  await LC.runSalesDocReminders(20); await settle();
  ok('221: the automatic reminder skips a deleted deal\'s documents, and marks nothing', mail.length === 0 && !T('presence_plan_notices').length, JSON.stringify(T('presence_plan_notices').map((n) => n.period)));
  const flow = await token('flow', DEAL);
  const accept = await res(await SALES.handleSalesProposalDecide(req('POST', `/sales/proposals/${PROP}/decide`, { decision: 'accepted', name: 'Sam Lee', token: flow }), PROP, cors));
  ok('221: accept refuses on a deleted deal, and the proposal stays as it was', accept.status === 409 && accept.body?.error === 'withdrawn' && row('presence_proposals', PROP).status === 'sent', JSON.stringify(accept.body));
  const estTok = await token('estimate', EST);
  const view = await res(await ES.estimatePublicView({ id: EST, site_id: SITE }, null, cors));
  ok('221: the estimate\'s own link no longer opens', view.status === 404, JSON.stringify(view.body));
  const approve = await res(await ES.handleEstimateDecide(req('POST', `/sales/estimates/${EST}/decide`, { decision: 'approved', name: 'Sam Lee', token: estTok }), EST, cors));
  ok('221: approve refuses: no value filled in, no Needs you line', approve.status === 409 && approve.body?.error === 'withdrawn' && row('presence_estimates', EST).status === 'sent' && deal().expected_value_cents === 0 && !T('presence_plan_notices').length, JSON.stringify(approve.body));
  const sign = await res(await SALES.handleSalesContractSign(req('POST', `/sales/contracts/${CON}/sign`, { token: flow, presented_hash: HASH, signer_name: 'Sam Lee', signer_email: 'sam@example.org' }), CON, cors));
  ok('221: sign refuses too', sign.status === 409 && sign.body?.error === 'withdrawn' && row('presence_contracts', CON).status === 'sent', JSON.stringify(sign.body));
}

// a deal closed as Not a fit, then deleted and restored: what the close took back stays back
world({ presence_deals: [{ id: DEAL, site_id: SITE, title: 'Juniper Floral shop', stage: 'lost', contact_id: CT, expected_value_cents: 0, retainer: null, deleted_at: null, created_at: ago(30) }],
  presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Shop website', line_items: lines(300000), status: 'withdrawn', withdrawn_why: 'not_a_fit', withdrawn_at: ago(1), version: 1, sent_at: ago(4), expires_at: ahead(26), created_at: ago(5), deleted_at: null }],
  presence_estimates: [], presence_contracts: [] });
{
  const del = await res(await SALES.handleSalesDeal(req('DELETE', `/sales/deals/${DEAL}`), site, owner, DEAL, cors));
  const back = await res(await SALES.handleSalesRestoreDeal(site, DEAL, cors, owner));
  ok('221: Restore puts back only what the delete took, never what Not a fit withdrew', del.status === 200 && back.status === 200 && back.body?.data?.put_back === 0 && row('presence_proposals', PROP).status === 'withdrawn' && row('presence_proposals', PROP).withdrawn_why === 'not_a_fit');
}

// ═══ 228: the corrected agreement after "Take it back" gets a fresh deposit ═══
const corrected = (extra = {}) => world({
  presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Shop website', line_items: lines(400000), status: 'accepted', version: 2, sent_at: ago(3), decided_at: ago(2), expires_at: ahead(27), created_at: ago(3), deleted_at: null }],
  presence_estimates: [],
  presence_contracts: [
    { id: CON, site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: BODY_DEPOSIT, content_hash: HASH, terms_snapshot: {}, status: 'voided', withdrawn_at: ago(2), withdrawn_why: 'studio', sent_at: ago(10), created_at: ago(11), deleted_at: null },
    { id: CON2, site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: BODY_DEPOSIT, content_hash: HASH, terms_snapshot: {}, status: 'draft', sent_at: null, created_at: ago(1), deleted_at: null },
  ],
  presence_invoices: [{ id: DEP, site_id: SITE, deal_id: DEAL, title: 'Deposit', amount_cents: 150000, currency: 'usd', purpose: 'deposit', status: 'void', stripe_url: 'https://pay.example.test/old', first_sent_at: ago(10), deleted_at: null, created_at: ago(10) }],
  ...extra,
});
corrected();
{
  const view = await res(await SALES.handleSalesDeal(req('GET', `/sales/deals/${DEAL}`), site, owner, DEAL, cors));
  eq('228: the deal read says the corrected agreement\'s send makes a fresh deposit, from the new price', view.body?.data?.deposit_next, { contract_id: CON2, mint: true, amount_cents: 200000, label: 'Deposit', fresh: true });
  const r = await res(await SALES.handleSalesContractSend(req('POST', `/sales/contracts/${CON2}/send`), site, owner, CON2, cors));
  const fresh = T('presence_invoices').find((i) => i.id !== DEP && i.purpose === 'deposit');
  ok('228: its first send makes a fresh $2,000 deposit with a pay link, and says it is fresh', r.status === 200 && r.body?.deposit?.minted === true && r.body.deposit.fresh === true && r.body.deposit.amount_cents === 200000 && fresh?.amount_cents === 200000 && fresh?.status === 'open' && /^https:\/\/pay\.example\.test\//.test(fresh?.stripe_url || ''), JSON.stringify(r.body?.deposit));
  ok('228: …and the history line says it was a fresh one', T('presence_deal_events').some((e) => e.kind === 'invoice_sent' && e.detail?.fresh === true && e.detail?.amount_cents === 200000));
  // the studio voids the fresh one too, then presses Copy link (which re-sends): never overruled
  fresh.status = 'void';
  const again = await res(await SALES.handleSalesContractSend(req('POST', `/sales/contracts/${CON2}/send`), site, owner, CON2, cors));
  ok('228: a re-send never makes another one over a void the studio chose', again.status === 200 && again.body?.deposit?.minted === false && T('presence_invoices').filter((i) => i.purpose === 'deposit').length === 2, JSON.stringify(again.body?.deposit));
}
// with no agreement taken back, a deposit the studio voided stays their call
corrected({ presence_contracts: [{ id: CON2, site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: BODY_DEPOSIT, content_hash: HASH, terms_snapshot: {}, status: 'draft', sent_at: null, created_at: ago(1), deleted_at: null }] });
{
  const r = await res(await SALES.handleSalesContractSend(req('POST', `/sales/contracts/${CON2}/send`), site, owner, CON2, cors));
  ok('228: with no agreement taken back, a voided deposit still means none is made', r.status === 200 && r.body?.deposit?.minted === false && T('presence_invoices').length === 1, JSON.stringify(r.body?.deposit));
}
// the studio kept the old deposit open: it goes as it is, and the deal read says what the new price makes
corrected({ presence_invoices: [{ id: DEP, site_id: SITE, deal_id: DEAL, title: 'Deposit', amount_cents: 150000, currency: 'usd', purpose: 'deposit', status: 'open', stripe_url: 'https://pay.example.test/old', first_sent_at: ago(10), deleted_at: null, created_at: ago(10) }] });
{
  const view = await res(await SALES.handleSalesDeal(req('GET', `/sales/deals/${DEAL}`), site, owner, DEAL, cors));
  eq('228: a kept deposit goes as it is, and the read names both amounts for the question', view.body?.data?.deposit_next, { contract_id: CON2, mint: false, open: { id: DEP, amount_cents: 150000 }, new_cents: 200000 });
  const r = await res(await SALES.handleSalesContractSend(req('POST', `/sales/contracts/${CON2}/send`), site, owner, CON2, cors));
  ok('228: …and the send makes no second one', r.status === 200 && r.body?.deposit?.minted === false && T('presence_invoices').length === 1);
}
// signing the corrected agreement of a proposal paid in parts: the voided deposit isn't "the deposit"
corrected({
  presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Shop website', line_items: lines(400000, { schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] }), status: 'accepted', version: 2, sent_at: ago(3), decided_at: ago(2), expires_at: ahead(27), created_at: ago(3), deleted_at: null }],
});
{
  const send = await res(await SALES.handleSalesContractSend(req('POST', `/sales/contracts/${CON2}/send`), site, owner, CON2, cors));
  ok('228: paid in parts, the corrected agreement\'s send makes part 1 fresh', send.status === 200 && send.body?.deposit?.minted === true && send.body.deposit.amount_cents === 200000 && T('presence_invoices').some((i) => i.title === 'Part 1 of 2' && i.status === 'open'), JSON.stringify(send.body?.deposit));
  const flow = await token('flow', DEAL);
  const sign = await res(await SALES.handleSalesContractSign(req('POST', `/sales/contracts/${CON2}/sign`, { token: flow, presented_hash: HASH, signer_name: 'Sam Lee', signer_email: 'sam@example.org' }), CON2, cors));
  await settle();
  const part2 = T('presence_invoices').find((i) => /^Part 2 of 2/.test(String(i.title || '')));
  ok('228: signing makes part 2, and the deal waits at Agreement out for the fresh deposit', sign.status === 200 && part2?.amount_cents === 200000 && deal().stage === 'contract', JSON.stringify([sign.status, sign.body?.error, T('presence_invoices').map((i) => [i.title, i.status, i.amount_cents]), deal().stage]));
}

// ═══ 229: Not a fit names everything still live with the client ═══
const inv = (id, over) => ({ id, site_id: SITE, deal_id: DEAL, title: 'Invoice', amount_cents: 80000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: `https://pay.example.test/${id}`, first_sent_at: ago(6), processing_since: null, payment_for: null, deleted_at: null, ...over });
world({
  presence_invoices: [
    inv(DEP, { title: 'Deposit', amount_cents: 150000, purpose: 'deposit', created_at: ago(9) }),
    inv(INV, { number: 12, title: 'Homepage photos', created_at: ago(6) }),
    inv(DRAFT_INV, { title: 'Care plan', stripe_url: null, first_sent_at: null, created_at: ago(2) }),
    inv(PAID, { title: 'Logo', status: 'paid', created_at: ago(20) }),
    inv(SETTLING, { title: 'Hosting', processing_since: ago(1), created_at: ago(3) }),
  ],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Juniper Floral shop', stage: 'contract', contact_id: CT, expected_value_cents: 300000, retainer: { status: 'pending', amount_cents: 30000, interval: 'month', stripe_payment_link_id: 'plink_ret', checkout_url: 'https://pay.example.test/ret' }, deleted_at: null, created_at: ago(30) }],
});
{
  const r = await res(await SALES.handleSalesDealStage(req('POST', `/sales/deals/${DEAL}/stage`, { to: 'lost', reason: 'Price' }), site, owner, DEAL, cors));
  eq('229: Not a fit names each sent, unpaid invoice (not a draft, a paid one or one settling) and the waiting retainer', [r.status, r.body?.open_money], [200, { invoices: [
    { id: DEP, number: '', title: 'Deposit', amount_cents: 150000, purpose: 'deposit' },
    { id: INV, number: '#0012', title: 'Homepage photos', amount_cents: 80000, purpose: 'service' },
  ], retainer: { amount_cents: 30000, interval: 'month' } }]);
  ok('229: the old answer still names the deposit, for a page from before', r.body?.open_deposit?.id === DEP);
  ok('229: nothing is voided or cancelled until the studio says so', T('presence_invoices').every((i) => i.status !== 'void') && deal().retainer.status === 'pending' && !stripe.length);
}
world({ presence_deals: [{ id: DEAL, site_id: SITE, title: 'Juniper Floral shop', stage: 'contract', contact_id: CT, expected_value_cents: 300000, retainer: { status: 'active', amount_cents: 30000, interval: 'month' }, deleted_at: null, created_at: ago(30) }] });
{
  const r = await res(await SALES.handleSalesDealStage(req('POST', `/sales/deals/${DEAL}/stage`, { to: 'lost' }), site, owner, DEAL, cors));
  eq('229: a running retainer isn\'t offered for cancelling here, and with nothing sent the list is empty', r.body?.open_money, { invoices: [], retainer: null });
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
