// ── The Customers list says the same email as the customer's own page (sales item 616) ──────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/customer_email_616_test.mjs
// Somebody made with Start building or Add a customer has their email on their contact alone until they are invited. Their page
// showed it, and the list said "—", left them out of Send an update, and customers.csv in Download my data had a blank. And an
// email that couldn't be read is said so, never "no email". Runs the real doors on a made-up studio (harbor_world.mjs).
import { A, CU, CUST, H, PERSON, call, cors, done, fresh, net, ok, quiet, row } from './harbor_world.mjs';
const { handleSalesExport } = await import('../../supabase/functions/presence/routes/sales_export.ts');
const them = () => row('clients', CUST);
const listed = async () => ((await quiet(() => H.roster())).body?.data || []).find((c) => c.client_id === CUST) || {};
const page = async () => (await quiet(() => call(CU.handleCustomerRead(A().site, A().principal, CUST, cors)))).body?.data?.portal?.email;
const csv = async () => {   // the files lie in the zip as they are
  const r = await quiet(() => handleSalesExport(A().site, A().principal, cors)), all = new TextDecoder().decode(new Uint8Array(await r.arrayBuffer()));
  return all.slice(all.indexOf('Customer,Email,Working together,Since')).split('PK\u0003')[0];
};
const notInvited = () => { fresh(); them().email = null; row('presence_contacts', PERSON).client_id = CUST; };

notInvited();
let c = await listed();
ok('never invited: the list has the email their page has, their contact’s', c.email === 'nora@pine.example' && c.email === await page() && !('email_unread' in c), JSON.stringify(c));
ok('…and customers.csv has it too', /,nora@pine\.example,active,/.test(await csv()), await csv());

fresh(); them().email = 'ivy@harbor.example'; row('presence_contacts', PERSON).client_id = CUST;
ok('once they sign in, the address they sign in with is theirs in all three', (await listed()).email === 'ivy@harbor.example' && await page() === 'ivy@harbor.example' && /,ivy@harbor\.example,active,/.test(await csv()), JSON.stringify(await listed()));

fresh(); them().email = null;
c = await listed();
ok('nobody and nothing on file: no email, and it isn’t called unread', c.email === '' && !('email_unread' in c) && !/nora@|couldn/.test(await csv()), JSON.stringify(c));

notInvited(); them().status = 'deleted'; them().email = 'gone@deleted.invalid';
c = await listed();
ok('a closed account has none in any of them', c.email === '' && !('email_unread' in c) && !/deleted\.invalid|nora@/.test((await csv()).split('\n').filter((l) => /,active,/.test(l)).join()), JSON.stringify(c) + await csv());

for (const [what, table] of [['their contact', 'presence_contacts'], ['the record itself', 'clients']]) {
  notInvited(); net.failWhen = (m, u) => m === 'GET' && new RegExp(`/rest/v1/${table}\\?`).test(u);
  c = await listed();
  ok(`${what} couldn’t be read: the list says so, never “no email”`, table === 'clients' ? c.email === 'nora@pine.example' || c.email_unread === true : c.email === '' && c.email_unread === true, JSON.stringify(c));
  net.failWhen = null;
}
// they sign in with one address and their contact has another: the contact's is never shown for theirs while theirs couldn't be read
fresh(); them().email = 'ivy@harbor.example'; row('presence_contacts', PERSON).client_id = CUST;
net.failWhen = (m, u) => m === 'GET' && /\/rest\/v1\/clients\?/.test(u);
c = await listed(); net.failWhen = null;
ok('their record couldn’t be read: it says so, and never shows their contact’s address for the one they sign in with', c.email === '' && c.email_unread === true, JSON.stringify(c));
done('THE SAME EMAIL EVERYWHERE (sales 616)');
