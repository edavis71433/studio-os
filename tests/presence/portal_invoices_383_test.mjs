// ── Sales 383: a customer's portal lists a job's invoices while they wait ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_invoices_383_test.mjs
// An invoice is stamped with its customer only when its deal is made into one (Start building). Until then the portal
// listed nothing, though the invoice was sent and chased. It is found through the deal's person now, the way Sites'
// Unpaid mark does. Who may see it: only the customer that person is linked to, never a shared email or phone.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-21T20:00:00.000Z');
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-383');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ': ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const db = installFakePostgrest({ ownSite: { 'jwt-383': id('b', 1) } });
const P = '../../supabase/functions/presence';
const D = await import(`${P}/routes/client_delivery.ts`);
const K = await import(`${P}/routes/customers.ts`);

const STUDIO = id('a', 1), OTHER_STUDIO = id('a', 2), ME = id('c', 1), THEM = id('c', 2);
const cors = {}, portal = (client) => ({ id: id('b', 1), client_id: client });
const contact = (n, o) => ({ id: id('d', n), site_id: STUDIO, name: 'Person ' + n, email: `p${n}@example.com`, phone: '', client_id: null, deleted_at: null, ...o });
const deal = (n, person, o) => ({ id: id('e', n), site_id: STUDIO, title: 'Job ' + n, contact_id: person ? id('d', person) : null, converted_client_id: null, deleted_at: null, ...o });
const inv = (n, job, o) => ({ id: id('f', n), site_id: STUDIO, deal_id: job ? id('e', job) : null, customer_client_id: null, title: 'Invoice ' + n, description: '', amount_cents: 8000, status: 'open', due_date: '2026-12-21', number: n,
  stripe_url: 'https://pay.example/' + n, first_sent_at: '2026-12-14T00:00:00Z', link_gen: 1, created_at: `2026-12-${String(10 + n).padStart(2, '0')}T00:00:00Z`, deleted_at: null, ...o });
// who signs in: person 1 as ME, person 2 as THEM (the rule reads the email a customer signs in with)
const signIns = [{ id: ME, name: 'Me', email: 'p1@example.com', contact_email: 'family@example.com' }, { id: THEM, name: 'Them', email: 'family2@example.com', contact_email: null }];
const billing = async (client) => { const r = await D.handleClientBilling(new Request('https://fn.test/client/billing'), portal(client), { kind: 'client', userId: 'u', email: 'p1@example.com' }, cors); return { status: r.status, ...(await r.json()) }; };
const names = (b) => (b.data?.invoices || []).map((i) => i.name);

// ═══ the customer's own waiting invoices ═══
{
  db.reset({
    clients: signIns,
    presence_contacts: [contact(1, { client_id: ME })],
    presence_deals: [deal(1, 1, { converted_client_id: ME }), deal(2, 1)],
    presence_invoices: [inv(1, 1, { customer_client_id: ME, status: 'paid', paid_at: '2026-12-01T00:00:00Z' }), inv(2, 2), inv(3, 2, { due_date: '2026-12-18', amount_cents: 100 }), inv(4, 2, { first_sent_at: null, link_gen: 0, stripe_url: null })],
  });
  const b = await billing(ME);
  eq('1: the next job’s sent invoices are listed while they wait, newest first, beside the first job’s', names(b), ['Invoice 3', 'Invoice 2', 'Invoice 1']);
  eq('2: …each can be paid, and the counts say so', [(b.data.invoices || []).filter((i) => i.pay_url).length, b.data.summary.open_count, b.data.summary.overdue_count, b.data.summary.paid_count], [2, 2, 1, 1]);
  ok('3: an invoice nobody sent still isn’t the client’s to see', !names(b).includes('Invoice 4'));
}
{
  db.reset({ clients: signIns, presence_contacts: [contact(1, { client_id: ME })], presence_deals: [deal(2, 1)],
    presence_invoices: [inv(2, 2), inv(5, 2, { status: 'paid', paid_at: '2026-12-15T00:00:00Z', payment_for: id('f', 2), amount_cents: 2000, paid_method: 'check' })] });
  const b = await billing(ME);
  eq('4: a part payment sits under its invoice, as after Start building', [names(b), b.data.invoices[0]?.paid_so_far], [['Invoice 2'], 20]);
}

// ═══ nobody else's ═══
{
  db.reset({
    clients: signIns,
    presence_contacts: [
      contact(1, { client_id: ME, email: 'family@example.com', phone: '555-0100' }),
      contact(2, { client_id: THEM, email: 'family2@example.com', phone: '555-0100' }),
      contact(3, { client_id: null, email: 'family3@example.com', phone: '555-0100', company: 'Same Name' }),
      contact(4, { client_id: ME, deleted_at: '2026-12-01T00:00:00Z' }),
      contact(5, { site_id: OTHER_STUDIO, client_id: null, email: 'family@example.com' }),
    ],
    presence_deals: [deal(1, 2), deal(2, 3), deal(3, 1, { converted_client_id: THEM }), deal(4, 4), deal(5, 5, { site_id: OTHER_STUDIO }), deal(6, 1, { deleted_at: '2026-12-02T00:00:00Z' }), deal(7, null), deal(8, 1)],
    presence_invoices: [inv(1, 1), inv(2, 2), inv(3, 3), inv(4, 4), inv(5, 5, { site_id: OTHER_STUDIO }), inv(6, 6), inv(7, 7), inv(8, 8, { customer_client_id: THEM }), inv(9, null)],
  });
  eq('5: not another customer’s, a shared phone’s, a shared email’s, a job already made someone else’s, a removed person’s, a deleted job’s, or one with no person', names(await billing(ME)), []);
  eq('6: …and the other customer sees theirs: their person’s, the job made theirs, and the one stamped as theirs', names(await billing(THEM)), ['Invoice 8', 'Invoice 3', 'Invoice 1']);
}
{
  // an invoice in one studio pointing at a job in another never crosses over
  db.reset({ clients: signIns, presence_contacts: [contact(1, { client_id: ME })], presence_deals: [deal(1, 1), deal(2, 1, { site_id: OTHER_STUDIO })], presence_invoices: [inv(1, 1, { site_id: OTHER_STUDIO }), inv(2, 2, { site_id: OTHER_STUDIO })] });
  eq('7: the person, the job and the invoice must be the same business’s', names(await billing(ME)), []);
}

// ═══ a read that fails is never "nothing to pay" ═══
for (const t of ['presence_contacts', 'presence_deals']) {
  db.reset({ clients: signIns, presence_contacts: [contact(1, { client_id: ME })], presence_deals: [deal(2, 1)], presence_invoices: [inv(2, 2)] });
  db.fail.add(t);
  const b = await billing(ME);
  ok(`8: ${t} can’t be read: the portal is told, not shown an empty list`, b.status === 502 && b.error === 'read_failed', JSON.stringify(b).slice(0, 160));
  db.fail.clear();
}
{
  db.reset({ clients: signIns, presence_contacts: [], presence_deals: [], presence_invoices: [inv(1, null, { customer_client_id: ME })] });
  eq('9: a customer with no person on file: as before', names(await billing(ME)), ['Invoice 1']);
}

{
  // the words stored beside an older invoice's title can end in the deal's own title, the studio's label for it (lib/older_words.ts)
  db.reset({ clients: signIns, presence_contacts: [contact(1, { client_id: ME })], presence_deals: [deal(2, 1, { title: 'Job 2, likes to haggle' })], presence_invoices: [inv(2, 2, { description: 'Invoice 2 — Job 2, likes to haggle' })] });
  const b = await billing(ME);
  ok('9a: the portal shows an invoice’s title, so its title is all it is sent', names(b).join() === 'Invoice 2' && !JSON.stringify(b).includes('haggle'), JSON.stringify(b.data?.invoices));
}

// ═══ Settings' line about it ═══
{
  const C = await import(`${P}/routes/commerce.ts`);
  const has = async (client) => {
    db.reset({ clients: signIns, presence_contacts: [contact(1, { client_id: ME })], presence_deals: [deal(2, 1)], presence_invoices: [inv(2, 2)], presence_sites: [{ id: id('b', 1), client_id: client, status: 'live', deleted_at: null }],
      presence_entitlements: [{ client_id: client, product: 'presence', plan: 'presence', status: 'active', term: 'monthly' }] });
    const r = await C.handleCommerce(new Request('https://fn.test/commerce/subscription'), '/commerce/subscription', 'GET', { kind: 'client', userId: 'u', email: 'x@example.com', jwt: 'jwt-383' }, cors);
    return (await r.json()).data?.has_service_billing;
  };
  eq('9b: Settings says project invoices are billed apart for a first deposit waiting, and not to someone with none', [await has(ME), await has(THEM)], [true, false]);
}

// ═══ a shared phone never makes someone else's person yours ═══
{
  const world = () => ({ presence_contacts: [contact(1, { name: 'Rosa Marsh', email: 'rosa@example.com', phone: '555-0100' })], clients: [], presence_projects: [], presence_service_links: [], presence_customer_agency: [] });
  const save = async (name) => { const r = await K.saveNewCustomer({ id: STUDIO, client_id: id('c', 9) }, { email: '', phone: '555-0100', name, businessName: '', label: name }, cors); return { status: r.status, ...(await r.json()) }; };
  db.reset(world());
  const other = await save('Theo Marsh');
  const rosa = db.tables.presence_contacts.find((c) => c.name === 'Rosa Marsh');
  ok('10: a new customer with the same phone and another name gets a person of their own', other.status === 201 && other.data.contact_id !== id('d', 1) && !rosa.client_id, JSON.stringify({ other, rosa }));
  db.reset(world());
  const same = await save('Rosa  marsh');
  ok('11: the same name and phone is still the same person', same.status === 201 && same.data.contact_id === id('d', 1), JSON.stringify(same));
  db.reset(world());
  const short = await save('Rosa');
  ok('12: …and so is a short form of it', short.status === 201 && short.data.contact_id === id('d', 1), JSON.stringify(short));
}

// ═══ sales item 426, the reader's 2: "Add as new anyway" for two people with one phone and nearly the same name ═══
for (const [first, second] of [['Աննա Պետրոսյան', 'Անի Պետրոսյան'], ['Mario López', 'María López'], ['Trần Thị Hồng', 'Trần Thị Hoa'], ['Mario Lopez', 'Maria Lopez']]) for (const customer of [true, false]) {
  db.reset({ presence_contacts: [contact(1, { name: first, email: '', phone: '555-0100', client_id: customer ? THEM : null })], clients: [{ id: THEM, name: first, status: 'active' }], presence_projects: [], presence_customer_agency: [],
    presence_service_links: customer ? [{ id: id('6', 1), agency_site_id: STUDIO, customer_client_id: THEM, customer_site_id: null, project_id: null, status: 'active' }] : [] });
  const r = await (await K.saveNewCustomer({ id: STUDIO, client_id: id('c', 9) }, { email: '', phone: '555-0100', name: second, businessName: '', label: second }, cors)).json();
  const was = db.tables.presence_contacts.find((c) => c.id === id('d', 1));
  ok(`426: ${second} is saved as somebody new beside ${first}, ${customer ? 'a customer' : 'a contact'} with the same phone`, !r.data?.already && r.data?.created === true && r.data?.contact_id !== id('d', 1) && was.client_id === (customer ? THEM : null) && was.name === first, JSON.stringify([r, was.client_id]));
}
db.reset({ presence_contacts: [contact(1, { name: 'José Núñez', email: '', phone: '555-0100' })], clients: [], presence_projects: [], presence_customer_agency: [], presence_service_links: [] });
{ const r = await (await K.saveNewCustomer({ id: STUDIO, client_id: id('c', 9) }, { email: '', phone: '555-0100', name: 'Jose Nunez', businessName: '', label: 'Jose Nunez' }, cors)).json();
  ok('426: …while Jose Nunez is José Núñez, with no second record', r.data?.contact_id === id('d', 1) && db.tables.presence_contacts.length === 1, JSON.stringify(r)); }

const passed = results.filter(Boolean).length;
console.log(`\n════ PORTAL INVOICES (sales 383): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
