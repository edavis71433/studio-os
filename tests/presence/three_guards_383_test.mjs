// ── Three guards from the second read of sales 383, each held by a test of its own ───────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/three_guards_383_test.mjs
// All three worked and nothing would have noticed one of them going:
//   · how many people a customer has can't be read: whose work it is isn't known, never "nobody's";
//   · who holds a card link can't be read: the link is left alone, since it may be the one the client was sent;
//   · a site handed over: taking the old owner off that customer fails once, and is tried again. All made up.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-3'); Deno.env.set('STRIPE_SECRET', 'rk_test_3'); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T20:00:00.000Z', { ticking: true });
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), STUDIO_CLIENT = id('a', 2), OAK = id('c', 1), WS = id('b', 1), INV = id('f', 1);
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
// one request that fails, picked by what it asks, `times` times over
let trap = null; const stripe = [], inner = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url), method = init.method || 'GET';
  if (u.hostname === 'api.stripe.com') { stripe.push(`${method} ${u.pathname} ${init.body || ''}`); return Response.json({ id: u.pathname.split('/').pop(), active: false }); }
  if (trap && trap.times > 0 && trap.hit(u, method)) { trap.times--; return Response.json({ message: 'boom' }, { status: 500 }); }
  return inner(input, init);
};
const P = '../../supabase/functions/presence/lib';
const [RULE, LINK, T] = await Promise.all(['customer_invoices', 'pay_link', 'site_transfer'].map((f) => import(`${P}/${f}.ts`)));
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const contact = (n, o) => ({ id: id('d', n), site_id: STUDIO, name: 'Person ' + n, email: `p${n}@example.com`, client_id: OAK, deleted_at: null, ...o });
const seed = (over = {}) => { trap = null; stripe.length = 0; db.reset({
  presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, status: 'live' }, { id: WS, client_id: OAK, status: 'live' }], clients: [{ id: OAK, name: 'Oak Bakery', email: null, contact_email: null, contact_id: null }, { id: STUDIO_CLIENT, name: 'Studio' }],
  presence_contacts: [contact(1)], presence_deals: [], presence_invoices: [], contacts: [], presence_site_members: [], presence_agency_clients: [], presence_service_links: [], presence_identity: [], presence_plan_notices: [], presence_site_transfers: [], ...over }); };

// ═══ how many people they have ═══
// nobody signs in to Oak Bakery yet, so the one person linked is them, and with two it waits: the count decides
const counting = (u, method) => method === 'GET' && u.pathname.endsWith('/presence_contacts') && u.searchParams.get('select') === 'client_id';
seed();
ok('one person, nobody invited: the work is Oak Bakery’s', await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 1) }) === OAK);
trap = { hit: counting, times: 9 };
const one = await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 1) }), many = await RULE.customersOfPeople(STUDIO, [id('d', 1)]);
ok('how many people they have can’t be read: it isn’t known, never "nobody’s"', trap.times === 7 && one === null && many === null, [trap.times, one, many && [...many]]);

// ═══ who holds the card link ═══
const invoice = { id: INV, site_id: STUDIO }, held = (link) => ({ presence_invoices: [{ id: INV, site_id: STUDIO, title: 'Website', amount_cents: 50000, status: 'open', stripe_payment_link_id: link, deleted_at: null }] });
seed(held('plink_other')); await LINK.dropUnheldLink(invoice, 'plink_1');
ok('a card link its invoice doesn’t hold is switched off', stripe.length === 1 && /payment_links\/plink_1 .*active=false/.test(stripe[0]), stripe);
seed(held('plink_1')); await LINK.dropUnheldLink(invoice, 'plink_1');
ok('…one it holds is left on', !stripe.length, stripe);
seed(held('plink_1')); db.fail.add('presence_invoices'); await LINK.dropUnheldLink(invoice, 'plink_1'); db.fail.clear();
ok('…and one is left alone when who holds it can’t be read: it may be the one the client has', !stripe.length, stripe);

// ═══ the second try at taking the old owner off ═══
const handOver = async (times) => {
  seed({ clients: [{ id: OAK, name: 'Oak Bakery', email: 'olga@example.com', contact_email: 'olga@example.com', contact_id: id('2', 1) }, { id: STUDIO_CLIENT, name: 'Studio' }], contacts: [{ id: id('2', 1), name: 'Olga', email: 'olga@example.com', auth_user_id: id('9', 4) }],
    presence_contacts: [contact(1, { name: 'Olga', email: 'olga@example.com' }), contact(2, { name: 'Nina', email: 'nina@oak.example' })],
    presence_deals: [{ id: id('e', 1), site_id: STUDIO, title: 'Website', stage: 'won', contact_id: id('d', 1), converted_client_id: OAK, converted_at: '2026-11-02T00:00:00Z', deleted_at: null }],
    presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, customer_client_id: OAK, customer_site_id: WS, status: 'active', created_at: '2026-11-01T00:00:00Z' }], presence_identity: [{ site_id: WS, business_name: 'Oak Bakery' }],
    presence_site_transfers: [{ id: id('1', 1), site_id: WS, client_id: OAK, from_email: 'olga@example.com', to_email: 'nina@oak.example', status: 'asked_new', keep_old: false, created_at: '2026-12-10T00:00:00Z' }] });
  trap = { hit: (u, method) => method === 'PATCH' && u.pathname.endsWith('/presence_contacts'), times };
  const said = console.error; console.error = () => {};
  const r = await T.handOver({ ...db.tables.presence_site_transfers[0] }, { userId: id('9', 3), email: 'nina@oak.example', name: 'Nina' }, '2026-12-11T00:00:00Z'); console.error = said;
  return { ok: r.ok, left: trap.times, on: db.tables.presence_contacts.filter((c) => c.client_id === OAK).map((c) => c.name), notes: db.tables.presence_plan_notices.map((n) => n.headline) };
};
let r = await handOver(1);
ok('taking the old owner off fails once: it is tried again and works, and there is nothing to tell the studio', r.ok && r.left === 0 && same(r.on, ['Nina']) && !r.notes.length, r);
r = await handOver(2);
ok('…twice: it stops there, and the studio is told', r.ok && r.left === 0 && same(r.on, ['Olga', 'Nina']) && r.notes.length === 1, r);

console.log(`\n════ THREE GUARDS (sales 383's second read): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
