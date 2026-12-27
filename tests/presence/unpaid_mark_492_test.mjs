// ── Builder item 492: a client who owes the studio says so on their Sites card ──────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/unpaid_mark_492_test.mjs
//
// Getting paid never touched the client's site: a past-due retainer only raised a notice. The
// card now carries `unpaid` (how many invoices past due, how much, since when), by the one money
// rule (lib/money_state.ts). A draft nobody sent, a payment under way, a paid or void invoice is
// never unpaid, and nothing is ever taken down by itself. Fake names only.
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-06T18:00:00Z');
const db = installFakePostgrest({});   // before the routes load: they read the database's address once
const { unpaidBySite, handleAgencySites } = await import('../../supabase/functions/presence/agency/sites.ts');
const TODAY = '2026-12-06';
const inv = (over) => ({ customer_site_id: 's1', status: 'open', due_date: '2026-11-03', amount_cents: 30000, stripe_url: 'https://pay.example/1', first_sent_at: '2026-10-20T10:00:00Z', link_gen: 1, processing_since: null, dispute_status: null, ...over });
{
  const m = unpaidBySite([inv({}), inv({ due_date: '2026-11-20', amount_cents: 15000 }), inv({ customer_site_id: 's2', due_date: '2026-12-10' })], TODAY);
  const s1 = m.get('s1');
  ok('two invoices past due: how many, how much, and the oldest due day', s1 && s1.count === 2 && s1.cents === 45000 && s1.since === '2026-11-03', JSON.stringify(s1));
  ok('one not yet due is not unpaid', !m.has('s2'));
  const none = unpaidBySite([
    inv({ status: 'paid' }), inv({ status: 'void' }),
    inv({ processing_since: '2026-12-05T10:00:00Z' }),                                         // a payment under way
    inv({ stripe_url: null, first_sent_at: null, link_gen: 0 }),                              // a draft nobody sent
    inv({ due_date: TODAY }),                                                                  // due today is not past due
    inv({ customer_site_id: null }),
  ], TODAY);
  ok('paid, void, processing, a draft, due today, or no client site: never unpaid', none.size === 0, JSON.stringify([...none]));
  ok('an empty or missing list is nothing', unpaidBySite([], TODAY).size === 0 && unpaidBySite(null, TODAY).size === 0);
}

// ── live check Dec 21: an invoice made from a deal carries the deal, not the site ──
// Read through the Sites list itself, for each way a customer is known. A read that fails says part is missing.
{
  const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const OWN = id('a', 0), AG = id('b', 0), U = id('c', 0);
  const names = ['Bakery', 'Cafe', 'Dentist', 'Early', 'Florist'];
  const sites = names.map((name, k) => ({ id: id('a', k + 1), client_id: id('d', k + 1), edition: 'presence', status: 'live', custom_domain: null, last_published_at: '2026-11-01T00:00:00Z' }));
  const deal = (n, over) => ({ id: id('e', n), site_id: OWN, title: 'Website', converted_client_id: null, converted_site_id: null, contact_id: null, deleted_at: null, ...over });
  const world = () => db.reset({
    presence_invoices: [
      inv({ id: id('f', 1), site_id: OWN, deal_id: id('e', 1), customer_site_id: null, customer_client_id: null }),                 // its deal became a customer, no site noted
      inv({ id: id('f', 2), site_id: OWN, deal_id: id('e', 2), customer_site_id: null, customer_client_id: null, amount_cents: 5000 }),   // its deal's person is the client
      inv({ id: id('f', 3), site_id: OWN, deal_id: null, customer_site_id: null, customer_client_id: id('d', 3) }),                 // the invoice names the client
      inv({ id: id('f', 4), site_id: OWN, deal_id: id('e', 4), customer_site_id: null, customer_client_id: null, stripe_url: null, first_sent_at: null, link_gen: 0 }),   // a draft nobody sent
      inv({ id: id('f', 6), site_id: OWN, deal_id: id('e', 6), customer_site_id: null, customer_client_id: null, amount_cents: 77700 }),   // Sam's own deposit
      inv({ id: id('f', 7), site_id: OWN, deal_id: id('e', 7), customer_site_id: null, customer_client_id: null, amount_cents: 60000 }),   // Florist was never invited: nobody signs in, and its one person's next job waits
      inv({ id: id('f', 5), site_id: id('a', 9), deal_id: null, customer_site_id: null, customer_client_id: id('d', 5) }),           // another business's invoice
    ].map((i) => ({ deleted_at: null, payment_for: null, ...i })),
    presence_deals: [deal(1, { converted_client_id: id('d', 1) }), deal(2, { contact_id: id('9', 2) }), deal(6, { contact_id: id('9', 6) }), deal(7, { contact_id: id('9', 7) }), deal(4, { converted_client_id: id('d', 4) })],
    // Cafe's own person signs in; Sam is on Cafe too and has work of their own nobody has started. Sites is the studio's own page, so
    // it counts under Cafe here, as it does on Customers and Home (sales item 453); Cafe's own portal never shows it (388)
    presence_contacts: [{ id: id('9', 2), site_id: OWN, client_id: id('d', 2), email: 'cafe@example.com', deleted_at: null }, { id: id('9', 6), site_id: OWN, client_id: id('d', 2), email: 'sam@example.com', deleted_at: null }, { id: id('9', 7), site_id: OWN, client_id: id('d', 5), email: 'flo@example.com', deleted_at: null }],
    presence_settings: [], presence_agency_clients: [], presence_sites: sites, clients: [{ id: id('d', 2), email: 'Cafe@example.com', contact_email: null, contact_id: null }, { id: id('d', 5), email: null, contact_email: null, contact_id: null }],
  });
  const list = async (role = 'owner') => {
    const input = { nowIso: '2026-12-06T18:00:00Z', links: sites.map((s) => ({ site_id: s.id, agency_id: AG, status: 'active' })), sites, moments: [], evidence: [], opportunities: [], plans: [], drafts: [], connections: [], reviewReports: [], brandReports: [], lastChange: {}, clientNames: Object.fromEntries(sites.map((s, k) => [s.id, names[k]])) };
    const r = await handleAgencySites(new Request('https://fn.test/agency/sites'), '/agency/sites', 'GET', { member_id: id('8', 1), agency_id: AG, role, agency_name: 'Studio' }, { kind: 'client', userId: U, email: 'o@studio.test' }, {}, { gather: async () => input, ownSite: async () => ({ id: OWN }) });
    const d = await r.json(); return { partial: d.partial, marks: Object.fromEntries((d.data || []).filter((s) => s.unpaid).map((s) => [s.name, s.unpaid.cents])) };
  };
  world();
  let got = await list();
  ok('a deal’s invoice marks its client’s card: by the deal, its person (invited yet or not, whoever else is on them), or the invoice’s client; never a draft or another business’s', JSON.stringify(got.marks) === JSON.stringify({ Bakery: 30000, Cafe: 82700, Dentist: 30000, Florist: 60000 }), JSON.stringify(got));
  ok('a Designer is told nothing about money', Object.keys((await list('designer')).marks).length === 0);
  db.fail.add('presence_deals');
  got = await list();
  ok('a read that fails says part is missing, never "paid"', got.partial === true, JSON.stringify(got));
}
const failed = results.filter((r) => !r.p);
console.log(`\n════ UNPAID MARK, ITEM 492: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
