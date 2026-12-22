// ── A second accepted proposal adds to the deal; it never takes the first one's place (sales item 371) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/second_proposal_371_test.mjs
// Live on Dec 21: a $50 extra proposal accepted on a deal worth $900 and a $25 a month plan made the deal worth $50.
// Accepting sets the deal's value from every accepted proposal on it now (lib/sales_lifecycle.ts agreedValue); a
// revision still takes the place of the version it replaced.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock();
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_371');   // read as the module loads; nothing here calls Stripe
const db = installFakePostgrest({});
const outside = []; const inner = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => { const url = String(u); if (url.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200 }); if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) { outside.push(url); return new Response('{}', { status: 200 }); } return inner(u, i); };
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), P1 = id('c', 1), P2 = id('c', 2), P3 = id('c', 3), CLIENT = id('d', 1);
const secret = SALES.linkSecret(), now = () => Math.floor(Date.now() / 1000);
const lines = (cents, meta) => [{ label: 'Work', qty: 1, unit_cents: cents }, ...(meta ? [{ __meta__: meta }] : [])];
const prop = (pid, status, cents, meta) => ({ id: pid, site_id: SITE, deal_id: DEAL, title: 'Proposal', status, line_items: lines(cents, meta), sent_at: '2026-11-20T00:00:00Z', decided_at: status === 'accepted' ? '2026-11-21T00:00:00Z' : null, created_at: '2026-11-19T00:00:00Z', deleted_at: null });
const world = (props) => db.reset({
  presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'proposal', expected_value_cents: 120000, deleted_at: null, contact_id: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-21T00:00:00Z' }],
  presence_proposals: props, presence_deal_events: [], presence_contracts: [], presence_plan_notices: [], presence_invoices: [], clients: [{ id: CLIENT, name: 'Studio', email: 'owner@studio.test' }],
});
const accept = async (pid) => { const token = await SALES.signSalesToken({ t: 'proposal', id: pid, site_id: SITE, exp: now() + 3600 }, secret);
  const r = await SALES.handleSalesProposalDecide(new Request(`https://fn.test/functions/v1/presence/sales/proposals/${pid}/decide`, { method: 'POST', body: JSON.stringify({ token, decision: 'accepted', name: 'Sam Lee' }) }), pid, {});
  return { status: r.status, body: await r.json().catch(() => null) }; };
const value = () => db.tables.presence_deals[0].expected_value_cents;

world([prop(P1, 'accepted', 90000, { recurring: { label: 'Care', cents: 2500, every: 'month' } }), prop(P2, 'sent', 5000)]);
const a = await accept(P2);
ok('the $50 extra proposal is accepted', a.status === 200 && db.tables.presence_proposals.find((p) => p.id === P2).status === 'accepted', JSON.stringify(a));
ok('…and the deal is worth what was agreed in both: $900, $50 and a first year of $25 a month', value() === 90000 + 5000 + 30000, String(value()));

world([prop(P1, 'accepted', 90000, { superseded_by: P3, recurring: { label: 'Care', cents: 2500, every: 'month' } }), prop(P3, 'sent', 80000, { revised_from: P1 })]);
await accept(P3);
ok('a revision accepted takes the place of the version it replaced', value() === 80000, String(value()));

world([prop(P1, 'accepted', 90000), prop(P2, 'sent', 5000)]);
{ const real = globalThis.fetch; globalThis.fetch = async (u, i = {}) => (String(u).includes('status=eq.accepted&deleted_at=is.null&id=neq.') ? new Response('{"message":"boom"}', { status: 500 }) : real(u, i));
  const r = await accept(P2); globalThis.fetch = real;
  ok('the other proposals can’t be read: the accept stands and the value is left as it was', r.status === 200 && value() === 120000, String(value())); }
// the client's page for the extra (its own link): the first job's agreement and paid deposit are never asked again
{ const CON1 = id('e', 1), CON2 = id('e', 2), DEP1 = id('f', 1);
  const view = async (p) => { const token = await SALES.signSalesToken({ t: 'flow', id: DEAL, site_id: SITE, exp: now() + 3600, ...(p ? { p } : {}) }, secret);
    const r = await SALES.handleSalesPublicView(new Request('https://fn.test/functions/v1/presence/sales/view', { method: 'GET' }), token, {}); return { status: r.status, body: await r.json().catch(() => null) }; };
  const con = (cid, sentAt, over = {}) => ({ id: cid, site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: 'Terms', content_hash: 'h', status: 'sent', signed_at: null, signer_name: '', signer_email: '', sent_at: sentAt, created_at: sentAt, deleted_at: null, ...over });
  const flowWorld = (cons) => { world([{ ...prop(P1, 'accepted', 60000, { recurring: { label: 'Care', cents: 2500, every: 'month' } }), sent_at: '2026-11-20T18:00:00Z', decided_at: '2026-11-21T18:00:00Z' }, { ...prop(P2, 'sent', 5000), sent_at: '2026-11-25T18:00:00Z', decided_at: null, created_at: '2026-11-25T17:00:00Z' }]);
    db.tables.presence_contracts.push(...cons);
    db.tables.presence_invoices.push({ id: DEP1, site_id: SITE, deal_id: DEAL, purpose: 'deposit', status: 'paid', amount_cents: 30000, stripe_url: 'https://pay.example/dep', paid_at: '2026-11-22T18:00:00Z', processing_since: null, created_at: '2026-11-21T19:00:00Z', deleted_at: null }); };
  flowWorld([con(CON1, '2026-11-21T19:00:00Z')]);
  let v = await view(P2);
  ok('the extra’s page asks no deposit: the $300 one was paid, for the first job', v.status === 200 && v.body.data.proposal?.id === P2 && v.body.data.deposit === null && v.body.data.extra === true, JSON.stringify(v.body?.data?.deposit));
  ok('…and opens no agreement: the one out to sign is the first job’s', v.body.data.contract === null, JSON.stringify(v.body.data.contract?.id));
  await accept(P2);
  v = await view(P2);
  ok('once accepted, its page still never lands on the first agreement', v.body.data.proposal?.status === 'accepted' && v.body.data.contract === null && v.body.data.extra === true, JSON.stringify(v.body.data.contract?.id));
  v = await view(P1);
  ok('the first proposal’s own link is as it was: its agreement and its paid deposit', v.body.data.contract?.id === CON1 && v.body.data.deposit?.status === 'paid' && v.body.data.extra === false, JSON.stringify(v.body.data));
  v = await view(null);
  ok('the deal’s own link, in the agreement’s email, still opens the first agreement to sign', v.body.data.contract?.id === CON1 && !v.body.data.extra, JSON.stringify(v.body.data.contract));
  flowWorld([con(CON1, '2026-11-21T19:00:00Z'), con(CON2, '2026-11-25T18:00:01Z')]);
  v = await view(P2);
  ok('an extra with an agreement of its own, sent with it, opens that one', v.body.data.contract?.id === CON2 && v.body.data.extra === true, JSON.stringify(v.body.data.contract?.id)); }
// an agreement goes with work that was already proposed when it was written: its deposit, and the parts made at signing
{ const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, CA = id('e', 5), CB = id('e', 6);
  const at = (d, h) => `2026-11-${d}T${h}:00:00Z`;
  const job = (pid, cents, day, meta) => ({ ...prop(pid, 'accepted', cents, meta), created_at: at(day, 10), sent_at: at(day, 11), decided_at: at(day, 12) });
  const agr = (cid, day) => ({ id: cid, site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: 'A 50% deposit is due on signing.', status: 'draft', created_at: at(day, 13), sent_at: null, deleted_at: null });
  const paid = { id: id('f', 5), site_id: SITE, deal_id: DEAL, title: 'Deposit', purpose: 'deposit', status: 'paid', amount_cents: 30000, created_at: at('11', 14), deleted_at: null };
  world([job(P1, 60000, '10')]);
  ok('one job on the deal: its agreement asks half of it, $300, as ever', (await SALES.depositPlanFor(site, agr(CA, '11'))).amount_cents === 30000);
  world([job(P1, 60000, '10'), job(P2, 5000, '15')]);
  const late = await SALES.depositPlanFor(site, agr(CA, '11'));
  ok('the $600 job’s agreement, sent after a $50 extra was accepted, still asks $300 (it asked $25)', late.mint === true && late.amount_cents === 30000, JSON.stringify(late.amount_cents));
  ok('an agreement written after both goes with the newest, as before', (await SALES.depositPlanFor(site, agr(CB, '16'))).amount_cents === 2500);
  world([job(P1, 60000, '10', { superseded_by: P3 }), { ...job(P3, 70000, '18', { revised_from: P1 }) }, job(P2, 5000, '15')]);
  ok('a revision counts from its first version: the job’s revised price, $700, not the extra’s', (await SALES.depositPlanFor(site, agr(CA, '11'))).amount_cents === 35000);
  world([job(P1, 60000, '10'), job(P2, 5000, '15')]); db.tables.presence_invoices.push({ ...paid });
  ok('a deal still makes one deposit by itself, so nobody is asked twice', (await SALES.depositPlanFor(site, agr(CB, '16'))).mint === false);
  const halves = { schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] };
  world([job(P1, 60000, '10', halves), job(P2, 5000, '15')]); db.tables.presence_invoices.push({ ...paid, title: 'Part 1 of 2' });
  await SALES.mintLaterParts(SITE, DEAL, '2026-11-20', agr(CA, '11'));
  const made = db.tables.presence_invoices.filter((i) => i.id !== paid.id);
  ok('signing the $600 job’s agreement makes its second half, $300, with the extra accepted (it made nothing)', made.length === 1 && made[0].amount_cents === 30000 && /^Part 2 of 2/.test(made[0].title), JSON.stringify(made.map((i) => [i.title, i.amount_cents]))); }
ok('nothing was sent anywhere outside but the studio’s own notice email, if any', outside.every((u) => u.includes('api.resend.com')), outside.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
