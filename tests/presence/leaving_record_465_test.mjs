// ── Sales item 465: the record of a customer who is leaving asks for nothing (Dec 27 2026) ──
// "Your work together ended" stood over "No website yet … Create website" and "Not invited yet … Invite to
// their portal". What a record offers goes by their leaving list too. Runs the real door on a made-up studio
// (harbor_world.mjs). Made-up names.
import { A, CU, CUST, SITE_A, SITE_C, call, cors, db, done, fresh, net, ok, quiet, rid, row } from './harbor_world.mjs';

const read = async () => (await quiet(() => call(CU.handleCustomerRead(A().site, A().principal, CUST, cors)))).body?.data || {};
const list = (last_day, more = {}) => db.tables.presence_customer_endings.push({ id: rid('0', 7), studio_site_id: SITE_A, client_id: CUST, last_day, portal_until: null, started_at: '2026-12-20T18:00:00Z', started_by: 'owner@studio-a.example', stopped_at: null, done_at: null, invoice_done_at: null, retainer_done_at: null, recurring_done_at: null, report_done_at: null, pack_done_at: null, site_done_at: null, portal_done_at: null, steps: {}, ...more });
const nobody = () => { const c = row('clients', CUST); c.email = null; row('presence_sites', SITE_C).edition = 'monitor'; };   // no website, never invited
const asks = (o) => ['create_website', 'move_here', 'invite'].filter((k) => o?.[k]);

fresh(); nobody();
let d = await read();
ok('a customer with no website and no portal is offered both (as before)', asks(d.offers).join() === 'create_website,invite', JSON.stringify(d.offers));

fresh(); nobody(); list('2027-01-15');
d = await read();
ok('once a last day is set, neither is asked for', asks(d.offers).length === 0 && d.offers.delete === true, JSON.stringify(d.offers));

fresh(); nobody(); list('2026-12-20');
d = await read();
ok('…nor once it has passed', asks(d.offers).length === 0, JSON.stringify(d.offers));

fresh(); nobody(); list('2026-12-20', { stopped_at: '2026-12-21T18:00:00Z' });
d = await read();
ok('called off: both are offered again', asks(d.offers).join() === 'create_website,invite', JSON.stringify(d.offers));

fresh(); row('presence_sites', SITE_C).edition = 'monitor'; row('presence_sites', SITE_C).custom_domain = 'harborbakery.example'; list('2027-01-15');
d = await read();
ok('a website on its own host isn’t asked to move here', d.website.state === 'elsewhere' && asks(d.offers).length === 0, JSON.stringify([d.website, d.offers]));

fresh(); nobody(); list('2027-01-15'); net.failWhen = (m, u) => /presence_customer_endings/.test(u);
d = await read();
ok('when their list can’t be read, nothing is said about them having left', asks(d.offers).join() === 'create_website,invite', JSON.stringify(d.offers));

const offers = CU.customerOffers;
ok('someone invited who never came in can still be sent their link: their files and last invoice are there', offers('ours', 'waiting', 'leaving').invite_again === true && offers('ours', 'expired', 'leaving').invite_again === true);
ok('…until their portal closes, thirty days after', offers('ours', 'waiting', 'closed').invite_again === false);

fresh(); row('clients', CUST).contact_id = rid('c', 9); db.tables.contacts.push({ id: rid('c', 9), auth_user_id: rid('c', 8), created_at: '2026-10-01T18:00:00Z' }); list('2026-11-10');
d = await read();
ok('…by the studio’s own day, read from the list', d.portal.state !== 'none' && d.offers.invite_again === false, JSON.stringify([d.portal, d.offers]));
row('presence_customer_endings', rid('0', 7)).last_day = '2026-12-10';
d = await read();
ok('…and it is offered while the portal is open', d.offers.invite_again === true, JSON.stringify([d.portal, d.offers]));

done('A LEAVING CUSTOMER’S RECORD ASKS FOR NOTHING (sales 465)');
