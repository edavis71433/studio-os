// ── Round ten live fixes (the Dec 20 live checks) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/live_fixes_r10_test.mjs
// Part A, builder item 740: two services added one after the other were both saved with order 0, and the editor and
// the site drew them in opposite orders (the editor by created time, the site by id). The site now keeps a tie in the
// order the serializer reads the list: order, then created, then id, as the editor does.
// Part B, builder item 812: a deal with an invoice on it read $0 (see the part's own note).
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest();
const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const L = await import('../../supabase/functions/presence/lib/sales_lifecycle.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const check = async (n, fn) => { let p = false, why = ''; try { p = !!(await fn()); } catch (e) { why = String(e).slice(0, 200); } ok(n, p, why); };
const ROOT = new URL('../../', import.meta.url);
const fixture = (slug) => JSON.parse(Deno.readTextFileSync(new URL(`supabase/functions/presence/templates/${slug}/1.0.0/fixture.json`, ROOT)));
const HOST = { baseUrl: 'https://ridge-barbers.example', brand: { credit: 'Site by Davis Digital Studio' } };

// ═══ A. builder item 740: a tie is drawn in the editor's order ═══
// The older one has the later id, so an id order would put the newer one first.
const OLDER = { id: 'ffffffff-0000-4000-8000-000000000001', name: 'Beard trim test', category: 'Services', description: '', price_text: '$20', sort_order: 0 };
const NEWER = { id: '00000000-0000-4000-8000-000000000002', name: 'Hot towel shave test', category: 'Services', description: '', price_text: '$30', sort_order: 0 };
const firstOf = (files, a, b) => {
  for (const [k, v] of Object.entries(files)) {
    if (!k.endsWith('.html')) continue;
    const s = String(v), i = s.indexOf(a), j = s.indexOf(b);
    if (i >= 0 && j >= 0) return { page: k, first: i < j ? a : b };
  }
  return null;
};
await check('A1: two services tied at order 0 are drawn in the order they were read (the older first), not by id', async () => {
  const f = fixture('business-classic');
  f.content.offerings = [OLDER, NEWER];   // the serializer's order: order, then created, then id
  const files = await renderSnapshot(f, HOST);
  const seen = firstOf(files, OLDER.name, NEWER.name);
  return seen && seen.first === OLDER.name;
});
await check('A2: distinct orders still win over the reading order', async () => {
  const f = fixture('business-classic');
  f.content.offerings = [{ ...OLDER, sort_order: 2 }, { ...NEWER, sort_order: 1 }];
  const files = await renderSnapshot(f, HOST);
  const seen = firstOf(files, OLDER.name, NEWER.name);
  return seen && seen.first === NEWER.name;
});

// ═══ B. builder item 812: a deal with an invoice on it and no value read $0 ═══
// Pipeline's worth was the deal's own value only, and the board's one invoice read counted sent invoices only, so an
// invoice written and never sent (as the live case: no number, no lines, no customer, no link) was nowhere on Pipeline.
// The rule: the value when there is one; with none, the total of the deal's invoices that are not void or deleted.
const SITE = '81281281-0000-4000-8000-000000000812', CLIENT = '81200000-0000-4000-8000-0000000000c1';
const DEAL = '81200000-0000-4000-8000-0000000000d1', DEAL2 = '81200000-0000-4000-8000-0000000000d2';
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const req = (path) => new Request(`https://fn.test/functions/v1/presence${path}`);
const body = async (r) => (await r.json().catch(() => null)) || {};
const inv = (o) => ({ site_id: SITE, status: 'open', purpose: 'service', currency: 'usd', customer_client_id: null, customer_site_id: null, first_sent_at: null, number: null, payment_for: null,
  lines: null, stripe_url: null, stripe_payment_link_id: null, link_gen: 0, send_on_due: false, late_fee_cents: 0, processing_since: null, deleted_at: null, created_by: 'u1', ...o });
function seed() {
  db.reset({
    presence_deals: [
      { id: DEAL, site_id: SITE, title: 'Harbor Labs contract', stage: 'lead', expected_value_cents: 0, retainer: null, converted_client_id: null, deleted_at: null, updated_at: '2026-12-15T18:00:00Z', created_at: '2026-12-15T18:00:00Z' },
      { id: DEAL2, site_id: SITE, title: 'Pine Cafe site', stage: 'qualified', expected_value_cents: 240000, converted_client_id: null, deleted_at: null, updated_at: '2026-12-16T18:00:00Z', created_at: '2026-12-16T18:00:00Z' },
    ],
    presence_invoices: [
      inv({ id: '81200000-0000-4000-8000-0000000000a1', deal_id: DEAL, title: 'Contract work', amount_cents: 260000, due_date: '2026-12-23', created_at: '2026-12-15T18:05:00Z' }),
      inv({ id: '81200000-0000-4000-8000-0000000000a2', deal_id: DEAL2, title: 'Deposit', amount_cents: 4950, due_date: '2026-12-30', created_at: '2026-12-16T18:05:00Z' }),
      inv({ id: '81200000-0000-4000-8000-0000000000a3', deal_id: DEAL, title: 'Old draft', amount_cents: 99900, status: 'void', created_at: '2026-12-15T18:01:00Z' }),
      inv({ id: '81200000-0000-4000-8000-0000000000a4', deal_id: DEAL, title: 'Removed', amount_cents: 77700, deleted_at: '2026-12-15T19:00:00Z', created_at: '2026-12-15T18:02:00Z' }),
    ],
    presence_contracts: [], presence_deal_events: [], presence_contacts: [], presence_activities: [],
  });
}
await check('B1: the rule: a value wins; with none, the invoices, said as from its invoice; with neither, nothing', () =>
  JSON.stringify([L.dealWorth(240000, 4950), L.dealWorth(0, 260000), L.dealWorth(null, 260000), L.dealWorth(0, 0)]) ===
  JSON.stringify([{ cents: 240000, from: 'value' }, { cents: 260000, from: 'invoice' }, { cents: 260000, from: 'invoice' }, { cents: 0, from: null }]));
await check('B2: the Pipeline list gives each deal its invoices however made, the unsent one too, never a void or deleted one', async () => {
  seed();
  const r = await S.handleSalesDeals(req('/sales/deals?open=1&limit=100'), site, owner, {});
  const d = ((await body(r)).data || []).find((x) => x.id === DEAL);
  return r.status === 200 && d && d.invoiced_cents === 260000 && d.invoices.length === 1 && d.invoices[0].title === 'Contract work' && d.invoices[0].not_sent === true && d.invoices[0].amount_cents === 260000;
});
await check('B3: the Open and Expected tiles count a deal with no value at its invoices; a deal with a value keeps it', async () => {
  seed();
  const b = await body(await S.handleSalesSummary(req('/sales/summary?today=2026-12-20'), site, owner, {}));
  const lead = (b.data?.by_stage || []).find((x) => x.stage === 'lead');
  return b.data && b.data.open.count === 2 && b.data.open.value_cents === 260000 + 240000 && lead && lead.value_cents === 260000;
});
await check('B4: when the invoices can’t be read, the totals keep each deal’s own value, as before', async () => {
  seed();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => (String(url).includes('presence_invoices?') && String(url).includes('deal_id=not.is.null') ? Promise.resolve(new Response('{}', { status: 503 })) : realFetch(url, init));
  try {
    const b = await body(await S.handleSalesSummary(req('/sales/summary?today=2026-12-20'), site, owner, {}));
    return b.data && b.data.open.value_cents === 240000;
  } finally { globalThis.fetch = realFetch; }
});

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
