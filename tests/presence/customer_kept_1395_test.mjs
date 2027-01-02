// ── A deleted customer isn't "deleted for good" after 30 days, and Recently deleted says so (builder item 1395) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/customer_kept_1395_test.mjs
// The sweep keeps the record of any customer with an email address, a website, a portal or an invoice, which is nearly
// everyone, while the page said that things there are deleted for good. The real sweep runs on four made-up customers
// deleted 49 days ago, and the sentence has to say what it did.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const db = installFakePostgrest(), restore = pinClock('2027-01-01T18:00:00Z');
const { runCustomerTrashSweep } = await import('../../supabase/functions/presence/ops/customer_trash.ts');
const { answerHelp } = await import('../../supabase/functions/presence/lib/help_assistant.ts');
const results = [], ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 500) : ''}`); };
const STUDIO = '13950000-0000-4000-8000-0000000000aa', id = (n) => `13950000-0000-4000-8000-00000000000${n}`, GONE = '2026-11-13T18:00:00Z';
const client = (n, o) => ({ id: id(n), name: `Made-up Shop ${n}`, business_name: `Made-up Shop ${n}`, email: '', contact_email: null, contact_id: null, ...o });
db.reset({
  clients: [client(1, { email: 'ana@example.com' }), client(2, {}), client(3, {}), client(4, {}), client(5, {})],
  presence_sites: [{ id: id(6), client_id: id(2) }], presence_service_links: [{ id: id(7), customer_client_id: id(3), agency_site_id: STUDIO, status: 'active' }], presence_invoices: [{ id: id(8), customer_client_id: id(4), site_id: STUDIO }],
  presence_deleted_customers: [1, 2, 3, 4, 5].map((n) => ({ id: id(n).replace('13950000', '13951111'), client_id: id(n), studio_site_id: STUDIO, name: `Made-up Shop ${n}`, email: '', deleted_at: GONE, restored_at: null, closed_at: null })),
  presence_customer_time: [], presence_deals: [],
});
const out = await runCustomerTrashSweep();
const left = db.tables.clients.map((c) => Number(c.id.slice(-1)));
ok('the sweep keeps a customer with an email address, a website, a portal or an invoice, and lets a bare one go', [1, 2, 3, 4].every((n) => left.includes(n)) && !left.includes(5), JSON.stringify([out, left]));
const page = Deno.readTextFileSync(new URL('../../recently-deleted.html', import.meta.url)), note = (page.match(/things here are deleted for good[^`]*/) || [''])[0].replace(/<[^>]+>/g, '');
ok('…and Recently deleted says so, naming what is kept and when', /A customer’s own record is kept too, with their name, business and email, if they have an email address, a website, a portal or an invoice\./.test(note), note);
ok('…and where to erase someone who asked to be forgotten, by the name that place has', /erase them in Settings, under Someone asks about their data\./.test(note) && />Someone asks about their data<\/h2>/.test(Deno.readTextFileSync(new URL('../../settings.html', import.meta.url))));
ok('Help’s answer about deleting a customer says the same', /Deleting isn’t erasing: if someone asks to be forgotten, use Settings, Someone asks about their data\./.test(answerHelp('How do I delete a customer?', 'studio').answer));
{
  // what Erase really does, on the real route: the page may not promise that it clears the record it has just named
  const { handlePeopleErase } = await import('../../supabase/functions/presence/routes/erase_person.ts');
  const ANA = 'ana@example.com', has = (t) => JSON.stringify(db.tables[t] || []).includes(ANA);
  Object.assign(db.tables, { presence_identity: [{ site_id: STUDIO, business_name: 'Bright Studio' }], presence_form_submissions: [], presence_appointments: [], presence_reviews: [],
    presence_contacts: [{ id: id(9), site_id: STUDIO, name: 'Ana Pine', email: ANA, phone: '', phone2: '', company: '', merged_into: null, deleted_at: GONE, created_at: GONE }] });
  const r = await handlePeopleErase(new Request('http://stub.local/people/erase', { method: 'POST', body: JSON.stringify({ email: ANA, confirm: ANA }) }), 'POST', { id: STUDIO, client_id: id(0), status: 'live' }, { kind: 'client', userId: 'u', email: 'owner@studio.test' }, {});
  ok('Erase clears their contact record and leaves the customer’s own record, and the page says that it stays', r.status === 200 && !has('presence_contacts') && has('clients') === /That clears the rest of what you keep about them; this record stays\./.test(note), JSON.stringify([r.status, db.tables.clients, note]));
}
restore?.();
const good = results.filter(Boolean).length;
console.log(`\n════ A KEPT CUSTOMER (1395): ${good}/${results.length} ${good === results.length ? 'PASSED' : 'FAILED'} ════`);
if (good !== results.length) Deno.exit(1);
