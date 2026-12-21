// ── Round ten, privacy-r10: the studio's home reached by role (Dec 20 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/privacy_r10_test.mjs
// Since PR 711 the studio's /agency routes read the studio's own site (its home) for every teammate, and many ask
// only for `read`. Plan 2.4: the roles that reach the whole book are Owner, Admin and Account manager
// (agency/auth.ts homeReach); website-only and no-reach roles see nothing of its book, settings or customers.
// The audit (reports/full-review-2026-12-13/scratch/ownsite-audit-r10.md) found L1 to L5, A, C, D, E and the
// seats given on the home; each is driven here through the real handlers on the in-memory PostgREST.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-20T18:00:00Z');
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const AG = 'a7a7a7a7-0000-4000-8000-000000000001';
const HOME = '5a5a5a5a-0000-4000-8000-000000000001', C1 = 'c1c1c1c1-0000-4000-8000-000000000001', X = 'b0b0b0b0-0000-4000-8000-000000000001', HOME2 = '5a5a5a5a-0000-4000-8000-000000000002';
const CL = { home: 'cc000000-0000-4000-8000-00000000000a', c1: 'cc000000-0000-4000-8000-00000000000b', x: 'cc000000-0000-4000-8000-00000000000c', lead: 'cc000000-0000-4000-8000-00000000000d' };
const uid = (n) => `0e000000-0000-4000-8000-00000000000${n}`;
const USERS = { 'jwt-owner': { id: uid(1), email: 'owner@pine.example' }, 'jwt-admin': { id: uid(2), email: 'admin@pine.example' }, 'jwt-am': { id: uid(3), email: 'am@pine.example' },
  'jwt-des': { id: uid(4), email: 'des@pine.example' }, 'jwt-ro': { id: uid(5), email: 'ro@pine.example' }, 'jwt-books': { id: uid(6), email: 'books@ledger.example' } };
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-owner': HOME } });
const { handleAgency, forgetKeptNeeds } = await import('../../supabase/functions/presence/agency/routes.ts');
const { resolveAgencyMember, forgetAgencyMembers } = await import('../../supabase/functions/presence/agency/auth.ts');
const { forgetWhoAsks } = await import('../../supabase/functions/_shared/auth.ts');
const { resolveSeat, forgetSeats } = await import('../../supabase/functions/presence/lib/who_asks.ts');

const site = (id, cid) => ({ id, client_id: cid, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: id === HOME ? 'pine.example' : null, netlify_site_id: null, last_published_at: '2026-12-01T00:00:00Z' });
const mem = (n, email, role) => ({ id: `1d000000-0000-4000-8000-00000000000${n}`, agency_id: AG, email, role, status: 'active', user_id: uid(n), created_at: `2026-0${n}-01T00:00:00Z`, last_seen_at: null });
const world = ({ home = true } = {}) => ({
  presence_agencies: [{ id: AG, name: 'Pine Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: home ? HOME : null }],
  presence_agency_members: [mem(1, 'owner@pine.example', 'owner'), mem(2, 'admin@pine.example', 'admin'), mem(3, 'am@pine.example', 'account_manager'), mem(4, 'des@pine.example', 'designer'), mem(5, 'ro@pine.example', 'readonly')],
  presence_agency_clients: [{ site_id: C1, agency_id: AG, status: 'active', created_at: '2026-06-01T00:00:00Z', tags: [], owner_email: '', assigned: [], notes: '' }],
  presence_site_members: [
    { id: 'f0000000-0000-4000-8000-000000000001', site_id: C1, email: 'des@pine.example', role: 'designer', status: 'active', user_id: uid(4), can_publish: false, created_at: '2026-06-02T00:00:00Z' },
    { id: 'f0000000-0000-4000-8000-000000000002', site_id: X, email: 'am@pine.example', role: 'business_staff', status: 'active', user_id: uid(3), can_publish: false, created_at: '2026-01-02T00:00:00Z' },   // the Account manager helps at another business
  ],
  clients: [{ id: CL.home, name: 'Pine Studio', email: 'owner@pine.example', contact_id: null }, { id: CL.c1, name: 'Harbor Dental', email: 'dana@harbor.example', contact_id: null },
    { id: CL.x, name: 'Corner Shop', email: 'shop@corner.example', contact_id: null }, { id: CL.lead, name: 'Quiet Lead', email: 'quiet@lead.example', contact_id: null }],
  presence_sites: [site(HOME, CL.home), site(C1, CL.c1), site(X, CL.x)],
  presence_identity: [{ site_id: HOME, business_name: 'Pine Studio' }, { site_id: C1, business_name: 'Harbor Dental' }, { site_id: X, business_name: 'Corner Shop' }],
  presence_reserved: [], presence_needs_snoozes: [], presence_entitlements: [],
  presence_service_links: [{ project_id: 'e0000000-0000-4000-8000-000000000001', agency_site_id: HOME, customer_client_id: CL.lead, customer_site_id: null, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
  presence_portal_asks: [{ id: 'e1000000-0000-4000-8000-000000000001', studio_site_id: HOME, site_id: C1, question: 'How much do I still owe?', answer: 'Invoice INV-0042 for $1,200.00 is due on Jan 5.', created_at: '2026-12-19T10:00:00Z' }],
  presence_invoices: [{ id: 'e2000000-0000-4000-8000-000000000001', site_id: HOME, customer_site_id: C1, status: 'open', due_date: '2026-12-01', amount_cents: 120000, deleted_at: null, created_at: '2026-11-01T00:00:00Z', first_sent_at: '2026-11-02T00:00:00Z' }],
});
const P = (jwt) => ({ kind: 'client', userId: USERS[jwt].id, email: USERS[jwt].email, jwt, role: 'client', tenantId: 'tenant-1', requestId: 't' });
const call = async (jwt, method, path, body) => {
  const m = await resolveAgencyMember(jwt);
  const req = new Request('http://stub.local' + path, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const r = await handleAgency(req, path.split('?')[0], method, m, P(jwt), {});
  return { status: r.status, body: await r.json().catch(() => null) };
};
const reset = (w) => { db.reset(w); forgetAgencyMembers(); forgetWhoAsks(); forgetKeptNeeds(); forgetSeats(); };

// ═══ L1: the clients' questions and answers ═══
{
  reset(world());
  const [own, des, ro] = [await call('jwt-owner', 'GET', '/agency/portal/asks'), await call('jwt-des', 'GET', '/agency/portal/asks'), await call('jwt-ro', 'GET', '/agency/portal/asks')];
  ok('L1: a Designer or Read only teammate can’t read the clients’ questions and answers; the owner can', des.status === 403 && ro.status === 403 && own.status === 200 && JSON.stringify(own.body).includes('INV-0042'), JSON.stringify([own.status, des.status, ro.status]));
}
// ═══ L2: customers with no portal ═══
{
  reset(world());
  const [own, des] = [await call('jwt-owner', 'GET', '/agency/portal/overview'), await call('jwt-des', 'GET', '/agency/portal/overview')];
  ok('L2: a Designer’s portal overview lists none of the studio’s customers with no portal; the owner’s lists them', des.status === 200 && Array.isArray(des.body?.data?.no_portal) && des.body.data.no_portal.length === 0 && (own.body?.data?.no_portal || []).some((c) => c.name === 'Quiet Lead'), JSON.stringify([own.body?.data?.no_portal, des.body?.data?.no_portal]));
}
// ═══ L3: the studio's notification choices ═══
{
  reset(world());
  const [own, des, ro] = [await call('jwt-owner', 'GET', '/agency/notify'), await call('jwt-des', 'GET', '/agency/notify'), await call('jwt-ro', 'GET', '/agency/notify')];
  ok('L3: the studio’s notification choices are for the whole-book roles', own.status === 200 && des.status === 403 && ro.status === 403, JSON.stringify([own.status, des.status, ro.status]));
}
// ═══ L4, L5: the studio's own domain ═══
{
  reset(world());
  const ro = await call('jwt-ro', 'GET', `/agency/domains/${HOME}`);
  const list = await call('jwt-ro', 'GET', '/agency/domains');
  ok('L4: Read only can’t open the studio’s own domain, and the domain list doesn’t carry it', ro.status === 404 && !JSON.stringify(list.body || {}).includes(HOME), JSON.stringify([ro.status, list.status]));
  const am = await call('jwt-am', 'PUT', `/agency/domains/${HOME}/notes`, { note: 'changed by the AM' });
  const amCheck = await call('jwt-am', 'POST', `/agency/domains/${HOME}/check`);
  const admin = await call('jwt-admin', 'PUT', `/agency/domains/${HOME}/notes`, { note: 'renews in March' });
  ok('L5: an Account manager can’t change the studio’s own domain notes or check it; an Admin can', am.status === 403 && amCheck.status === 403 && admin.status === 200 && !JSON.stringify(db.tables.presence_reserved).includes('changed by the AM'), JSON.stringify([am.status, amCheck.status, admin.status]));
}
// ═══ C: Your menu says who may change it as the server does ═══
{
  reset(world());
  const [am, admin] = [await call('jwt-am', 'GET', '/agency/nav'), await call('jwt-admin', 'GET', '/agency/nav')];
  ok('C: Your menu tells an Account manager it can’t change it (the save needs an Owner or Admin); an Admin can', am.body?.data?.can_edit === false && admin.body?.data?.can_edit === true, JSON.stringify([am.body?.data?.can_edit, admin.body?.data?.can_edit]));
}
// ═══ D: Snooze and Wake within the caller's reach ═══
{
  reset(world());
  const money = await call('jwt-des', 'POST', '/agency/needs-you/snooze', { key: 'money:e2000000-0000-4000-8000-000000000001', days: 7 });
  const deal = await call('jwt-ro', 'POST', '/agency/needs-you/wake', { key: 'deal:de000000-0000-4000-8000-000000000001' });
  const site_ = await call('jwt-des', 'POST', '/agency/needs-you/snooze', { key: `publish:${C1}`, days: 7 });
  const own = await call('jwt-owner', 'POST', '/agency/needs-you/snooze', { key: 'money:e2000000-0000-4000-8000-000000000001', days: 7 });
  ok('D: a Designer or Read only teammate can’t snooze or wake the studio’s money or deal rows; a website row and the owner’s money row can', money.status === 403 && deal.status === 403 && site_.status === 200 && own.status === 200 && db.tables.presence_needs_snoozes.length === 2, JSON.stringify([money.status, deal.status, site_.status, own.status]));
}
// ═══ E: what each client owes, on Sites ═══
{
  reset(world());
  const [own, des] = [await call('jwt-owner', 'GET', '/agency/sites'), await call('jwt-des', 'GET', '/agency/sites')];
  ok('E: Sites shows what a client owes to the whole-book roles only', own.status === 200 && JSON.stringify(own.body).includes('"unpaid"') && des.status === 200 && !JSON.stringify(des.body).includes('"unpaid"'), JSON.stringify([own.status, des.status]).slice(0, 200));
}
// ═══ A: with no home on record, never another business's site ═══
{
  reset(world({ home: false }));
  db.log.length = 0;
  const put = await call('jwt-am', 'PUT', `/agency/notify/${C1}`, { dashboard: false });
  const notify = await call('jwt-am', 'GET', '/agency/notify');
  const namedX = db.log.filter((c) => c.url.includes(X) || JSON.stringify(c.body ?? '').includes(X));
  ok('A: with no home on record, the studio’s settings are read and kept on its own site for sure, never on a business the teammate helps at', put.status === 200 && notify.status === 200 && namedX.length === 0, JSON.stringify([put.status, notify.status, namedX.map((c) => c.method + ' ' + c.url.slice(0, 80))]));
  reset(world({ home: false }));
  db.tables.presence_sites.push(site(HOME2, CL.home));   // the first owner owns two sites: which is the studio's can't be told
  const unsure = await call('jwt-am', 'GET', '/agency/nav');
  ok('A: …and when it can’t be told for sure, the setting says so and nothing of any business is read', unsure.status === 409 && unsure.body?.error === 'no_studio_site', JSON.stringify(unsure));
}
// ═══ seats given on the home follow the team role ═══
{
  reset(world());
  db.tables.presence_site_members.push({ id: 'f0000000-0000-4000-8000-000000000003', site_id: HOME, email: 'ro@pine.example', role: 'business_owner', status: 'active', user_id: uid(5), can_publish: false, created_at: '2026-12-01T00:00:00Z' });
  db.tables.presence_site_members.push({ id: 'f0000000-0000-4000-8000-000000000004', site_id: HOME, email: 'books@ledger.example', role: 'business_staff', status: 'active', user_id: uid(6), can_publish: false, created_at: '2026-12-01T00:00:00Z' });
  const audit = { requestId: 't', route: '/portal/context', method: 'GET' };
  const ro = await resolveSeat('jwt-ro', { ...P('jwt-ro') }, null, audit);
  const books = await resolveSeat('jwt-books', { ...P('jwt-books') }, null, audit);
  ok('seats: a Co-owner seat given on the home to a teammate now Read only opens nothing there: the team role wins', !ro.ok && ro.error === 'not_on_team', JSON.stringify(ro.ok ? ro.seat.member : ro));
  ok('seats: …and an outside bookkeeper keeps the Staff seat they were given', books.ok && books.seat.site.id === HOME && books.seat.siteRole === 'business_staff', JSON.stringify(books.ok ? books.seat.member : books));
}

// ═══ F (older than 711): the clients' bookings, forms and enquiries in Plan my week and on Home ═══
{
  const withVisitors = () => { const w = world(); w.presence_appointments = [
    { id: 'e3000000-0000-4000-8000-000000000001', site_id: C1, type_name: 'Cleaning', slot_start: '2026-12-22T17:00:00Z', slot_start_local: '2026-12-22T09:00:00', customer_name: 'Pat Visitor', status: 'pending', created_at: '2026-12-19T10:00:00Z', timezone: 'America/Los_Angeles' }];
    w.presence_form_submissions = [{ id: 'e4000000-0000-4000-8000-000000000001', site_id: C1, name: 'Robin Writer', email: 'robin@visitor.example', form_kind: 'contact', status: 'new', spam: false, created_at: '2026-12-19T11:00:00Z' }];
    w.presence_sales_templates = []; w.presence_locations = []; return w; };
  reset(withVisitors());
  const [desWeek, amWeek] = [await call('jwt-des', 'GET', '/agency/week?today=2026-12-20'), await call('jwt-am', 'GET', '/agency/week?today=2026-12-20')];
  ok('F: a Designer’s Plan my week has no client’s bookings or their customers’ names; an Account manager’s still does', desWeek.status === 200 && !JSON.stringify(desWeek.body).includes('Pat Visitor') && amWeek.status === 200 && JSON.stringify(amWeek.body).includes('Pat Visitor'), JSON.stringify([desWeek.status, amWeek.status]));
  reset(withVisitors());
  const [desHome, amHome] = [await call('jwt-des', 'GET', '/agency/needs-you?fresh=1'), await call('jwt-am', 'GET', '/agency/needs-you?fresh=1')];
  const has = (r, w) => JSON.stringify(r.body).includes(w);
  ok('F: …nor on a Designer’s Home: no waiting booking or visitor’s enquiry, named; an Account manager’s Home has both', desHome.status === 200 && !has(desHome, 'Pat Visitor') && !has(desHome, 'Robin Writer') && amHome.status === 200 && has(amHome, 'Pat Visitor') && has(amHome, 'Robin Writer'), JSON.stringify([desHome.status, amHome.status, has(amHome, 'Pat Visitor'), has(amHome, 'Robin Writer')]));
}

// ═══ a client's conversation (PR 719's /agency/client-conversation) ═══
{
  reset(world());
  const [des, ro] = [await call('jwt-des', 'GET', `/agency/client-conversation?site=${C1}`), await call('jwt-ro', 'GET', `/agency/client-conversation?site=${C1}`)];
  ok('a Designer or Read only teammate can’t read a client’s conversation from the studio’s Inbox', des.status === 403 && ro.status === 403, JSON.stringify([des.status, ro.status]));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ THE STUDIO'S HOME REACHED BY ROLE (privacy-r10): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
Deno.exit(passed === results.length ? 0 : 1);
