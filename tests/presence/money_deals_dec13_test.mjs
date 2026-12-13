// ── Money fixes from the Dec 13 2026 review, part 5: a returning customer, and a retainer's words ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_deals_dec13_test.mjs
//
// Each block failed on main (6a7cfd84) and passes with the fix:
// L15 #1  a returning customer's second deal converts: it links to them, gets its own project, and its
//         invoices are stamped for their portal. The database here keeps the one-deal-per-customer
//         rule exactly while the migrations still make it (0074 made it, 0551 drops it).
// L15 #4  a retainer's new price is saved before the client is emailed about it
// L15 #6  the retainer's Stripe page and the price-change email name the work, not the deal's title
// Stripe, the mail service and the database are fakes. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// the suite holds dates, so its clock stands at one moment (builder item 421): Sunday Dec 13 2026, 10 AM Pacific,
// moving on from there so the waits inside still pass
const restoreClock = pinClock('2026-12-13T18:00:00Z', { ticking: true });

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_dec13s');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');

// ═══ the one-deal-per-customer rule, as the migrations leave the database ═══
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url);
let oneDealPerCustomer = false;
for (const f of [...Deno.readDirSync(MIGRATIONS)].map((e) => e.name).filter((n) => /^\d{4}_.+\.sql$/.test(n)).sort()) {
  const sql = Deno.readTextFileSync(new URL(f, MIGRATIONS)).replace(/--[^\n]*/g, '');
  for (const m of sql.matchAll(/(create unique index|drop index)[^;]*presence_deals_converted_client_uq/gi)) oneDealPerCustomer = /^create/i.test(m[1]);
}
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const world = { stripe: [], mail: [] };
const fakeDb = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    const body = init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : {};
    world.stripe.push({ method, path, body });
    if (method === 'POST' && path === 'prices') return jres(200, { id: 'price_1' });
    if (method === 'POST' && path === 'payment_links') return jres(200, { id: 'plink_1', url: 'https://pay.example/retainer' });
    return jres(200, { id: 'x' });
  }
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body || '{}')); world.mail.push({ to: String(b.to), subject: b.subject, html: b.html }); return jres(200, { id: 'm' }); }
  // the unique index, while the migrations keep it: a second deal stamped with the same customer is refused
  if (oneDealPerCustomer && method === 'PATCH' && u.pathname === '/rest/v1/presence_deals') {
    const body = JSON.parse(String(init.body || '{}'));
    if (body.converted_client_id && (db.tables.presence_deals || []).some((d) => d.converted_client_id === body.converted_client_id)) return jres(409, { code: '23505', message: 'duplicate key value violates unique constraint "presence_deals_converted_client_uq"' });
  }
  return fakeDb(input, init);
};

const S = await import('../../supabase/functions/presence/routes/sales.ts');

const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const CUSTOMER = '99999999-2222-4222-8222-999999999999';
const D1 = '33333333-3333-4333-8333-333333333331', D2 = '33333333-3333-4333-8333-333333333332';
const CONTACT = '44444444-4444-4444-8444-444444444444';
const P1 = '66666666-6666-4666-8666-666666666661';
const INV2 = '55555555-5555-4555-8555-555555555552';
const site = { id: STUDIO.id, client_id: STUDIO.client_id, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333339', email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const cors = {};
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const deal = (id, over = {}) => ({ id, site_id: STUDIO.id, title: 'Upsell, likes to haggle', stage: 'contract', contact_id: CONTACT, expected_value_cents: 240000, converted_client_id: null, converted_site_id: null, converted_at: null, created_project_id: null, retainer: null, deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...over });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id }],
    clients: [{ id: STUDIO.client_id, name: 'Test Studio', email: 'owner@studio.example' }, { id: CUSTOMER, name: 'Park Bakery', status: 'active' }],
    presence_contacts: [{ id: CONTACT, site_id: STUDIO.id, name: 'Riley Park', email: 'riley@client.example', company: 'Park Bakery', client_id: CUSTOMER, deleted_at: null }],
    presence_customer_agency: [{ customer_client_id: CUSTOMER, agency_site_id: STUDIO.id }],
    presence_service_links: [{ id: crypto.randomUUID(), agency_site_id: STUDIO.id, project_id: P1, customer_client_id: CUSTOMER, customer_site_id: null, status: 'active', created_at: '2026-06-01T00:00:00Z' }],
    presence_projects: [{ id: P1, site_id: STUDIO.id, name: 'Park Bakery website', status: 'active', client_id: CUSTOMER }],
    presence_deals: o.deals || [],
    presence_proposals: o.proposals || [],
    presence_identity: [{ site_id: STUDIO.id, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_invoices: o.invoices || [], presence_deal_events: [], presence_plan_notices: [], presence_tasks: [], presence_agency_clients: [], presence_agency_members: [],
  });
  Object.assign(world, { stripe: [], mail: [] });
}
const row = (t, id) => (db.tables[t] || []).find((x) => x.id === id);

// ═══ L15 #1 · a returning customer's second deal ═══
{
  // their first job was converted in June; this is new work, signed, with a deposit sent before convert
  seed({
    deals: [deal(D1, { stage: 'won', converted_client_id: CUSTOMER, converted_at: '2026-06-01T00:00:00Z', created_project_id: P1, created_at: '2026-05-01T00:00:00Z' }), deal(D2, { stage: 'contract' })],
    invoices: [{ id: INV2, site_id: STUDIO.id, deal_id: D2, customer_client_id: null, customer_site_id: null, number: 31, title: 'Deposit', amount_cents: 120000, status: 'open', purpose: 'deposit', first_sent_at: '2026-12-02T00:00:00Z', deleted_at: null, created_at: '2026-12-02T00:00:00Z' }],
  });
  const r = await quiet(async () => res(await S.handleSalesConvert(req('POST', `/sales/deals/${D2}/convert`, {}), site, owner, D2, cors)));
  ok('L15 #1: the second deal converts to the same customer (was 409 "already linked to another deal")', r.status === 200 && r.body?.data?.client_id === CUSTOMER && row('presence_deals', D2).converted_client_id === CUSTOMER && row('presence_deals', D2).stage === 'won', JSON.stringify(r.body));
  ok('L15 #1: …its deposit is stamped with the customer, so it reaches their portal (was saved with no customer)', row('presence_invoices', INV2).customer_client_id === CUSTOMER, JSON.stringify(row('presence_invoices', INV2)));
  ok('L15 #1: …and the new work gets its own project (none was made)', !!r.body?.data?.project_id && r.body.data.project_id !== P1 && !!row('presence_projects', r.body.data.project_id), JSON.stringify(r.body?.data));
  ok('L15 #1: the first deal is still theirs', row('presence_deals', D1).converted_client_id === CUSTOMER);
}

// ═══ L15 #4 · a retainer's new price is saved before the client hears ═══
const RUNNING = { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', stripe_payment_link_id: null, checkout_url: null, current_period_end: '2027-01-05T00:00:00.000Z', canceled_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' };
const soon = '2026-12-23';   // inside the 30 days from the pinned Dec 13: the client is told at once
const WORK = [{ id: '77777777-7777-4777-8777-777777777771', site_id: STUDIO.id, deal_id: D1, title: 'Website care plan', status: 'accepted', line_items: [{ label: 'Care', qty: 1, unit_cents: 30000 }], deleted_at: null, created_at: '2026-09-01T00:00:00Z' }];
{
  seed({ deals: [deal(D1, { stage: 'won', converted_client_id: CUSTOMER, retainer: RUNNING })], proposals: WORK });
  db.failMethod.set('presence_deals', 'PATCH');
  const r = await quiet(async () => res(await S.handleSalesRetainerAmount(req('POST', `/sales/deals/${D1}/retainer/amount`, { amount_cents: 35000, starts_on: soon }), site, owner, D1, cors)));
  db.failMethod.delete('presence_deals');
  ok('L15 #4: when the new price doesn’t save, the client is not emailed about it (was emailed first)', r.status === 502 && world.mail.length === 0, JSON.stringify({ r, mail: world.mail.map((m) => m.subject) }));
  const again = await quiet(async () => res(await S.handleSalesRetainerAmount(req('POST', `/sales/deals/${D1}/retainer/amount`, { amount_cents: 35000, starts_on: soon }), site, owner, D1, cors)));
  ok('L15 #4: saved, the client is told once, and "told" is written down', again.status === 200 && again.body?.data?.told === true && world.mail.length === 1 && !!row('presence_deals', D1).retainer.change?.told_at, JSON.stringify({ mail: world.mail.length, change: row('presence_deals', D1).retainer.change }));
  ok('L15 #6: the price-change email names the work, not the deal’s title', /Website care plan/.test(world.mail[0]?.subject || '') && !/haggle/i.test(`${world.mail[0]?.subject} ${world.mail[0]?.html}`), world.mail[0]?.subject);
}

// ═══ L15 #6 · the retainer's Stripe page ═══
{
  seed({ deals: [deal(D1, { stage: 'won', converted_client_id: CUSTOMER })], proposals: WORK });
  const r = await quiet(async () => res(await S.handleSalesRetainer(req('POST', `/sales/deals/${D1}/retainer`, { amount_cents: 30000, interval: 'month' }), site, owner, D1, cors)));
  const price = world.stripe.find((c) => c.method === 'POST' && c.path === 'prices');
  ok('L15 #6: Stripe’s pay page, receipt and renewals say "Retainer — Website care plan", never the deal’s title (was "Retainer — Upsell, likes to haggle")', r.status === 201 && price?.body['product_data[name]'] === 'Retainer — Website care plan', JSON.stringify({ status: r.status, name: price?.body['product_data[name]'] }));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`\n════ MONEY FIXES DEC 13, PART 5 (a returning customer, a retainer's words): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
