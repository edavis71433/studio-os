// ── Builder item 517 and sales item 231: one rule for what needs you, one count of customers and sites ──
//   deno run --allow-read --allow-env tests/presence/one_count_517_231_test.mjs
// 517: a client site's waiting enquiry or booking is one rule (lib/client_site_needs.ts), its row
// names the customer (client_id, so filters find them), and Home's list hands every one of them to
// the studio's Inbox (`client_sites`), not cut at the first 48. 231: the one count of customers and
// of sites (lib/studio_counts.ts), sent with Home's read. Drives the real code; the database is
// tests/presence/fake_pgrst.mjs.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({ service: 'svc-key' });
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const P = '../../supabase/functions/presence';
const N = await import(`${P}/agency/needs_you.ts`);
const R = await import(`${P}/lib/client_site_needs.ts`);
const C = await import(`${P}/lib/studio_counts.ts`);

const NOW = '2026-11-30T18:00:00.000Z';
const id = (n, k = 'a') => `${k.repeat(8)}-${String(n).padStart(4, '0')}-4000-8000-${String(n).padStart(12, '0')}`;

// ── 1. the one rule for a waiting enquiry ──
{
  ok('rule: a new enquiry that isn’t spam waits for a reply', R.enquiryWaitsForReply({ status: 'new', spam: false }));
  ok('rule: read, replied or filed ones don’t', !R.enquiryWaitsForReply({ status: 'read' }) && !R.enquiryWaitsForReply({ status: 'replied' }) && !R.enquiryWaitsForReply({ status: 'archived' }));
  ok('rule: spam never does', !R.enquiryWaitsForReply({ status: 'new', spam: true }));
  eq('rule: the reads ask for exactly that', R.WAITING_ENQUIRY_QUERY, 'status=eq.new&spam=is.false');
}

// ── 2. Needs you: client-site rows name their customer, and the Inbox gets every one (item 517) ──
{
  const S1 = id(1, 's'), S2 = id(2, 's'), C1 = id(1, 'c'), C2 = id(2, 'c');
  const links = [{ site_id: S1, status: 'active' }, { site_id: S2, status: 'active' }];
  const sites = [{ id: S1, client_id: C1, edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z' }, { id: S2, client_id: C2, edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z' }];
  const enquiries = Array.from({ length: 60 }, (_, k) => ({ id: id(k + 1, 'e'), site_id: k % 2 ? S2 : S1, name: `Visitor ${k + 1}`, email: null, form_kind: 'contact', created_at: new Date(Date.parse('2026-11-01T00:00:00Z') + k * 3600_000).toISOString() }));
  const bookings = [{ id: id(1, 'b'), site_id: S2, type_name: 'Home visit', slot_start: '2026-12-03T22:00:00Z', slot_start_local: '2026-12-03T14:00', customer_name: 'Sam', created_at: '2026-11-29T19:37:00Z', status: 'pending' }];
  const own = { site_id: id(9, 's'), enquiries: [{ id: id(99, 'e'), name: 'Own visitor', status: 'new', tier: 'needs_you', created_at: '2026-11-29T10:00:00Z' }] };
  const input = { nowIso: NOW, links, clientNames: { [S1]: 'Alder Plumbing', [S2]: 'Birch Bakery' }, sites, enquiries, bookings, own };
  const p = N.needsYouPayload(input);
  const enq = p.client_sites.filter((r) => r.kind === 'enquiry');
  eq('inbox: every client-site enquiry, past the 48 the list carries', [p.rows.length + p.rest.length <= 48, enq.length], [true, 60]);
  ok('inbox: and the waiting booking', p.client_sites.some((r) => r.kind === 'booking' && r.site_id === S2));
  ok('inbox: never the studio’s own enquiries (its Inbox has those already)', !p.client_sites.some((r) => r.site_id === null || /own/.test(r.key)));
  ok('inbox: oldest first', p.client_sites.every((r, k, a) => !k || String(a[k - 1].at || '') <= String(r.at || '')));
  const first = enq.find((r) => r.site_id === S1);
  eq('rows: an enquiry names its customer by their record, so filters find them', [first.client_id, first.name, first.verb], [C1, 'Alder Plumbing', 'Reply']);
  eq('rows: so does a booking', p.client_sites.find((r) => r.kind === 'booking').client_id, C2);
  ok('rows: Home’s roster and Customers find the customer by record too', !!p.next_by_client[C1] && !!p.next_by_client[C2]);
  eq('total: the card’s total counts them all', p.total, 60 + 1 + 1);
  const quiet = N.needsYouPayload({ ...input, quiet: [S1] });
  ok('quiet: a site the studio turned off leaves its visitors’ enquiries out, here and in the Inbox alike', !quiet.client_sites.some((r) => r.site_id === S1 && r.kind === 'enquiry'));
  const asleep = N.needsYouPayload({ ...input, snoozed: { [`enquiry:${enquiries[0].id}`]: '2026-12-05T00:00:00Z' } });
  ok('snoozed: one asleep on Home is asleep in the Inbox too', !asleep.client_sites.some((r) => r.key === `enquiry:${enquiries[0].id}`) && asleep.client_sites.filter((r) => r.kind === 'enquiry').length === 59);
  eq('cap: at most 200 for the Inbox', N.CLIENT_SITE_ROWS_MAX, 200);
}

// ── 3. one count of customers, one of sites (sales item 231) ──
{
  eq('customers: one per customer record among active links', C.customersCount([{ customer_client_id: 'c1', status: 'active' }, { customer_client_id: 'c1', status: 'active' }, { customer_client_id: 'c2', status: 'active' }, { customer_client_id: 'c3', status: 'ended' }, { customer_client_id: null }]), 2);
  eq('sites: the active client sites', C.sitesCount([{ site_id: 's1', status: 'active' }, { site_id: 's2', status: 'active' }, { site_id: 's3', status: 'archived' }, { site_id: 's4', status: 'trashed' }]), 2);
  eq('words', [C.customersWord(1), C.customersWord(6), C.sitesWord(1), C.sitesWord(8)], ['1 customer', '6 customers', '1 site', '8 sites']);
  const AG = id(1, 'f'), STUDIO = id(2, 'f');
  db.tables.presence_agency_clients = [
    ...Array.from({ length: 8 }, (_, k) => ({ agency_id: AG, site_id: id(k + 1, 's'), status: 'active' })),
    { agency_id: AG, site_id: id(20, 's'), status: 'archived' },
    { agency_id: id(3, 'f'), site_id: id(30, 's'), status: 'active' },   // another studio's
  ];
  db.tables.presence_service_links = [
    ...Array.from({ length: 6 }, (_, k) => ({ agency_site_id: STUDIO, customer_client_id: id(k + 1, 'c'), customer_site_id: id(k + 1, 's'), status: 'active' })),
    { agency_site_id: STUDIO, customer_client_id: id(1, 'c'), customer_site_id: id(7, 's'), status: 'active' },   // a second site of one customer
    { agency_site_id: STUDIO, customer_client_id: id(9, 'c'), customer_site_id: null, status: 'ended' },
  ];
  eq('read: the studio’s 6 customers and 8 sites, the numbers Customers and Sites show', await C.readStudioCounts({ agencyId: AG, studioSiteId: STUDIO }), { customers: 6, sites: 8 });
  eq('read: with the links already in hand, only the customers are read', await C.readStudioCounts({ links: [{ site_id: 's1', status: 'active' }], studioSiteId: STUDIO }), { customers: 6, sites: 1 });
  eq('read: no studio site, no customer count (never a guess)', await C.readStudioCounts({ agencyId: AG }), { customers: null, sites: 8 });
}

const failed = results.filter((r) => !r.p).length;
console.log(`one count (517, 231): ${results.length - failed} passed, ${failed} failed`);
if (failed) Deno.exit(1);
