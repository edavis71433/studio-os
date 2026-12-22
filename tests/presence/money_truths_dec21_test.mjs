// ── Live check Dec 21: what a payment schedule, a replaced document and Home's line say ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_truths_dec21_test.mjs
//   sales 328    a schedule made from a deal's value is a payment plan, whatever its payments are called
//   sales 337    a replaced proposal, estimate or agreement says so on its own copy, on the page and in the PDF
//   builder 847  Home's one line for a client names what waits on every one of their projects
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW } from './clock.mjs';
pinClock();
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_truths');
const db = installFakePostgrest({});
const inner = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => { const url = String(u); if (url.includes('/rpc/rate_hit')) return new Response('true', { status: 200 }); if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) return new Response('{}', { status: 200 }); return inner(u, i); };
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const L = await import('../../supabase/functions/presence/lib/agreement_covers.ts').catch(() => ({}));
const D = await import('../../supabase/functions/presence/lib/documents.ts');
const Y = await import('../../supabase/functions/presence/agency/needs_you.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), OWNER = id('d', 1);
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }, who = { kind: 'client', userId: id('f', 9), email: 'owner@example.com' };
const base = (over = {}) => db.reset({
  presence_sites: [site], presence_locations: [], presence_settings: [], presence_projects: [], presence_proposals: [], presence_contracts: [], presence_estimates: [], presence_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_recurring_invoices: [], clients: [{ id: OWNER, name: 'Studio' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'signed', expected_value_cents: 10000, deleted_at: null, contact_id: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }], ...over });

// ═══ sales 328 ═══
{
  base();
  const made = await S.handleSalesSchedule(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ total_cents: 10000, stages: [{ label: 'Deposit', amount_cents: 3300, purpose: 'deposit' }, { label: 'Balance', amount_cents: 6700 }], send_first: false }) }), site, who, DEAL, {});
  const t = '2026-12-20T18:00:00.123456+00:00';   // Postgres stamps one insert's rows with one moment
  const inv = db.tables.presence_invoices.map((v) => ({ ...v, created_at: t }));
  ok('328: a $33 and $67 schedule is made in one go', made.status === 201 && inv.length === 2, String(made.status));
  const plan = L.paymentPlanOf || (() => undefined);
  ok('328: a "Deposit" and "Balance" made together is a payment plan of 2', plan(inv)?.count === 2);
  ok('328: a deposit and a stray invoice made later are two invoices', plan([inv[0], { ...inv[1], created_at: '2026-12-21T09:00:00Z' }]) === null);
  ok('328: recurring invoices, part payments and voided ones aren’t its stages', plan([{ ...inv[0], recurring_id: 'r' }, { ...inv[1], recurring_id: 'r' }]) === null && plan([{ ...inv[0], status: 'void' }, { ...inv[1], status: 'void' }]) === null && plan([inv[0], { ...inv[1], payment_for: 'x' }]) === null);
  db.tables.presence_invoices = inv.map((v) => ({ deleted_at: null, ...v }));
  const d = (await (await S.handleSalesDeal(new Request('https://fn.test/x'), site, who, DEAL, {})).json()).data;
  ok('328: the deal says so to its page', d.payment_plan?.count === 2, JSON.stringify(d.payment_plan));
}

// ═══ sales 337 ═══
{
  const prop = (n, over = {}) => ({ id: id('c', n), site_id: SITE, deal_id: DEAL, title: 'Website', status: 'sent', version: 1, subtotal_cents: 10000, currency: 'usd', terms: '', created_at: `2026-12-0${n}T10:00:00Z`, sent_at: `2026-12-0${n}T11:00:00Z`, deleted_at: null, line_items: [{ label: 'Website', qty: 1, unit_cents: 10000 }], ...over });
  const con = (n, over = {}) => ({ id: id('e', n), site_id: SITE, deal_id: DEAL, title: 'Agreement', body: 'We agree.', status: 'sent', created_at: `2026-12-0${n}T10:00:00Z`, sent_at: `2026-12-0${n}T11:00:00Z`, deleted_at: null, ...over });
  const words = async (k, rowId, pdf = false) => {
    const token = await D.signDocToken({ t: 'doc', k, id: rowId, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 3600 }, S.linkSecret());
    const r = await S.handleSalesDocument(new Request(`https://fn.test/sales/doc/${token}${pdf ? '?format=pdf' : ''}`), token, {});
    return pdf ? new TextDecoder('latin1').decode(await r.arrayBuffer()) : (await r.text()).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  };
  const old = prop(1, { line_items: [{ label: 'Website', qty: 1, unit_cents: 10000 }, { __meta__: { superseded_by: id('c', 2) } }] });
  base({ presence_proposals: [old, prop(2)] });
  let w = await words('proposal', id('c', 1));
  ok('337: a revised proposal’s copy says it was replaced, never "nothing is final until you accept"', /replaced by a newer version\. It can’t be accepted\./.test(w) && /Replaced/.test(w) && !/nothing is final/.test(w), w.slice(0, 700));
  w = await words('proposal', id('c', 2));
  ok('337: …the newer one reads as it did', /nothing is final until you accept/.test(w) && !/[Rr]eplaced/.test(w));
  base({ presence_proposals: [prop(1), prop(2)] });
  ok('337: one a newer proposal went out after says so too, as Documents does', /replaced by a newer version/.test(await words('proposal', id('c', 1))));
  base({ presence_proposals: [prop(1), prop(2, { status: 'draft' })] });
  ok('337: a newer draft replaces nothing', /nothing is final/.test(await words('proposal', id('c', 1))));
  base({ presence_proposals: [prop(1, { status: 'accepted', decided_at: '2026-12-02T10:00:00Z', line_items: old.line_items }), prop(2)] });
  w = await words('proposal', id('c', 1));
  ok('337: one they accepted before it was replaced says both', /was accepted, then replaced by a newer version/.test(w) && !/thank you/.test(w));
  base({ presence_contracts: [con(1), con(2)] });
  w = await words('contract', id('e', 1));
  ok('337: an agreement a newer one replaced can’t be signed, and says so', /replaced by a newer one\. It can’t be signed\./.test(w) && !/Waiting for a signature/.test(w), w.slice(0, 500));
  ok('337: …the newer one still waits for a signature', /Waiting for a signature/.test(await words('contract', id('e', 2))));
  const { documentPdf } = await import('../../supabase/functions/presence/lib/doc_pdf.ts');
  const text = (k, d) => new TextDecoder('latin1').decode(documentPdf(k, d, undefined, null));
  ok('337: the PDFs say it too', ['proposal', 'estimate', 'contract'].every((k) => /REPLACED/.test(text(k, { ...prop(1), body: 'We agree.', replaced: 'version' })) && !/REPLACED/.test(text(k, { ...prop(1), body: 'We agree.' }))));
}

// ═══ builder 847 ═══
{
  const at = (h) => new Date(Date.parse(PINNED_NOW) - h * 3600_000).toISOString();
  const m = (project_id, asks, over = {}) => ({ type: 'message', tier: 'needs_you', client_id: id('d', 3), client: 'Juniper', project: 'P', project_id, thread_key: `client:${id('d', 3)}`, href: '/inbox.html#client', created_at: at(1), asks: { messages: 0, files: 0, decisions: [], waiting: 1, newest: at(1), ...asks }, ...over });
  const rows = (messages, over = {}) => Y.buildNeedsYou({ nowIso: PINNED_NOW, links: [], clientNames: {}, own: { messages }, ...over }).filter((r) => r.kind === 'message');
  let r = rows([m(id('1', 1), { messages: 2, waiting: 2 }), m(id('1', 2), { files: 1, sent_files: [{ title: 'menu.pdf', media_id: id('2', 1) }], newest: at(5) }), m(id('1', 3), { decisions: [{ approval_id: id('3', 1), decision: 'changes_requested', at: at(9) }], newest: at(9) })], { approvalTitles: { [id('3', 1)]: 'Homepage design' } });
  ok('847: one row, naming what waits on all three projects', r.length === 1 && r[0].what === 'asked for changes to “Homepage design” and sent you 2 messages and “menu.pdf”', JSON.stringify(r));
  ok('847: …with the Inbox’s own count, and it opens the conversation', r[0]?.waiting === 4 && r[0].verb === 'Reply' && r[0].href === '/inbox.html#client', JSON.stringify(r[0]));
  r = rows([m(id('1', 1), { waiting: 0, decisions: [{ approval_id: id('3', 1), decision: 'approved', at: at(1) }] }, { tier: 'fyi' }), m(id('1', 2), { messages: 1 })], { approvalTitles: { [id('3', 1)]: 'Homepage design' } });
  ok('847: an approval on one and a message on another: both, and it waits for a reply', r.length === 1 && r[0].what === 'sent you a message and approved “Homepage design”' && r[0].verb === 'Reply', JSON.stringify(r));
  r = rows([m(id('1', 1), { messages: 1 }), m(id('1', 2), { messages: 3 }, { tier: 'fyi' })]);
  ok('847: a project already answered adds nothing', r[0]?.what === 'sent you a message', JSON.stringify(r));
  r = rows([m(id('1', 1), { messages: 1 }), m(id('1', 2), { messages: 1 }, { client_id: id('d', 4), thread_key: `client:${id('d', 4)}`, client: 'Harbor' })]);
  ok('847: two clients are still two rows', r.length === 2);
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
