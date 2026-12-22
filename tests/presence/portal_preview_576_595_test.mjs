// ── Builder items 576 and 595 (Dec 6 2026): what the portal may show, and seeing it as a client ──
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_preview_576_595_test.mjs
// Drives the real routes on the in-memory PostgREST:
//   576 · before a site is live, the portal's picture is the draft the studio SENT for review (a
//         website approval still put to the client, its snapshot a version of this very site), never
//         the site as it stands; with none sent there is no picture at all.
//   595 · the Client portal page lists the studio's customers with no portal yet, and a client site
//         with no project can be linked (its business becomes the studio's customer, with a project)
//         by someone who may manage clients, never by others, never for a site that isn't theirs.
Deno.env.set('SITE_URL', 'https://app.test');
import { installFakePostgrest } from './fake_pgrst.mjs';

const STUDIO = '11111111-1111-4111-8111-111111111111', SITE = '22222222-2222-4222-8222-222222222222', CLIENT = '33333333-3333-4333-8333-333333333333';
const PROJECT = '44444444-4444-4444-8444-444444444444', SNAP = '55555555-5555-4555-8555-555555555555', OTHER_SITE = '66666666-6666-4666-8666-666666666666';
const LONE_SITE = '77777777-7777-4777-8777-777777777777', LONE_CLIENT = '88888888-8888-4888-8888-888888888888', SAVED = '99999999-9999-4999-8999-999999999999';
const UID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });

const CD = await import('../../supabase/functions/presence/routes/client_delivery.ts');
const DR = await import('../../supabase/functions/presence/routes/client_drafts.ts');
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const P = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };

// ═══ 576 — no picture of the unfinished site before the studio sends it ═══
{
  const unpublished = { id: SITE, client_id: CLIENT, edition: 'presence', status: 'draft', last_published_at: null, template_slug: 'x', template_version: 1 };
  db.tables.presence_service_links = [{ id: 'l1', agency_site_id: STUDIO, project_id: PROJECT, customer_client_id: CLIENT, customer_site_id: SITE, status: 'active', created_at: '2026-11-01T00:00:00Z' }];
  db.tables.presence_projects = [{ id: PROJECT, site_id: STUDIO, name: 'Bakery website', client_visible: true, deleted_at: null }];   // builder 954: a link is always to a real project, shown to its client
  db.tables.presence_approvals = [];
  db.tables.presence_snapshots = [{ id: SNAP, site_id: SITE }];
  const thumb = async (site) => { const r = await CD.handleClientWebsiteThumb(new Request('https://x/client/website-thumb'), site, P, {}); return { status: r.status, body: await r.json() }; };
  const none = await thumb(unpublished);
  ok('576: nothing sent yet: no picture at all, in words', none.status === 404 && none.body.error === 'not_shared_yet');
  ok('576: …and no draft is found for it', await DR.sharedDraftSnapshot(unpublished) === '');
  db.tables.presence_approvals = [{ id: 'ap0', site_id: STUDIO, project_id: PROJECT, subject_type: 'website', subject_id: SNAP, status: 'superseded', client_visible: true, deleted_at: null, created_at: '2026-11-20T00:00:00Z' }];
  ok('576: a draft the studio took back (superseded) is not one sent', await DR.sharedDraftSnapshot(unpublished) === '');
  db.tables.presence_approvals.push({ id: 'ap1', site_id: STUDIO, project_id: PROJECT, subject_type: 'website', subject_id: SNAP, status: 'pending', client_visible: true, deleted_at: null, created_at: '2026-11-21T00:00:00Z' });
  ok('576: a draft sent for their OK is the one drawn: its snapshot, a version of this site', await DR.sharedDraftSnapshot(unpublished) === SNAP);
  db.tables.presence_approvals[1].status = 'approved';
  ok('576: …and still once they approved it', await DR.sharedDraftSnapshot(unpublished) === SNAP);
  db.tables.presence_snapshots = [{ id: SNAP, site_id: OTHER_SITE }];
  ok('576: a snapshot of another site is never drawn', await DR.sharedDraftSnapshot(unpublished) === '');
  db.tables.presence_snapshots = [{ id: SNAP, site_id: SITE }];
  db.tables.presence_approvals[1].site_id = OTHER_SITE;
  ok('576: an ask that isn’t the linked studio’s own is never drawn', await DR.sharedDraftSnapshot(unpublished) === '');
  db.tables.presence_approvals[1].site_id = STUDIO; db.tables.presence_approvals[1].client_visible = false;
  ok('576: an ask the studio keeps from the client is never drawn', await DR.sharedDraftSnapshot(unpublished) === '');
  const away = await thumb({ ...unpublished, edition: 'monitor' });
  ok('576: a site hosted elsewhere is never drawn here', away.status === 404 && away.body.error === 'hosted_elsewhere');
}

// ═══ 595 — See a client's portal: customers, and a site with no project linked ═══
{
  db.tables.presence_agency_clients = [
    { agency_id: 'ag-1', site_id: SITE, status: 'active', tags: [], owner_email: 'pat@bakery.example' },
    { agency_id: 'ag-1', site_id: LONE_SITE, status: 'active', tags: [], owner_email: null },
  ];
  db.tables.presence_sites = [
    { id: STUDIO, client_id: crypto.randomUUID(), status: 'live', edition: 'presence', portal_slug: null },
    { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' },
    { id: LONE_SITE, client_id: LONE_CLIENT, status: 'draft', edition: 'presence' },
  ];
  db.tables.clients = [{ id: CLIENT, name: 'Bakery', email: 'pat@bakery.example' }, { id: LONE_CLIENT, name: 'Review Test Shop' }, { id: SAVED, name: 'Saved Customer' }];
  db.tables.presence_service_links = [
    { id: 'l1', agency_site_id: STUDIO, project_id: PROJECT, customer_client_id: CLIENT, customer_site_id: SITE, status: 'active', created_at: '2026-11-01T00:00:00Z' },
    { id: 'l2', agency_site_id: STUDIO, project_id: crypto.randomUUID(), customer_client_id: SAVED, customer_site_id: null, status: 'active', created_at: '2026-11-02T00:00:00Z' },
  ];
  const member = (role) => ({ agency_id: 'ag-1', agency_name: 'Bright Studio', role, email: 'owner@studio.test', member_id: 'm1', plan: 'studio', seat_limit: 5, client_limit: 25, branding: {}, home_site_id: STUDIO });   // privacy-r10: the studio's home on record (APPLY-0610)
  const call = async (method, route, role = 'owner') => {
    const r = await handleAgency(new Request(`https://x/functions/v1/presence${route}`, { method, headers: { 'x-dds-user-jwt': 'jwt-owner', 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined }), route, method, member(role), P, {});
    return { status: r.status, body: await r.json() };
  };
  const ov = await call('GET', '/agency/portal/overview');
  const lone = (ov.body.data?.clients || []).find((c) => c.site_id === LONE_SITE);
  ok('595: the site with no project is listed, unlinked', ov.status === 200 && lone && lone.linked === false, JSON.stringify(ov.body).slice(0, 300));
  ok('595: a customer saved with no portal yet is listed too, by name', JSON.stringify(ov.body.data.no_portal) === JSON.stringify([{ client_id: SAVED, name: 'Saved Customer' }]));
  ok('595: someone who may not manage clients can’t link a site', (await call('POST', `/agency/portal/sites/${LONE_SITE}/link`, 'viewer')).status === 403);
  ok('595: a site that isn’t one of theirs can’t be linked', (await call('POST', `/agency/portal/sites/${OTHER_SITE}/link`)).status === 404);
  const before = (db.tables.presence_projects || []).length;
  const linked = await call('POST', `/agency/portal/sites/${LONE_SITE}/link`);
  const link = (db.tables.presence_service_links || []).find((l) => l.customer_client_id === LONE_CLIENT && l.agency_site_id === STUDIO);
  ok('595: linking makes its business the studio’s customer, with a project tied to that site', linked.status === 200 && linked.body.data.linked === true && link && link.customer_site_id === LONE_SITE && link.status === 'active' && (db.tables.presence_projects || []).length === before + 1, JSON.stringify(linked.body));
  const ov2 = await call('GET', '/agency/portal/overview');
  ok('595: …so its portal can be seen now', (ov2.body.data.clients || []).find((c) => c.site_id === LONE_SITE)?.linked === true);
  const again = await call('POST', `/agency/portal/sites/${LONE_SITE}/link`);
  ok('595: linking again makes no second project', again.status === 200 && (db.tables.presence_projects || []).length === before + 1);
}

console.log(`\n════ PORTAL PICTURE AND PREVIEW (builder items 576, 595): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:', failed); Deno.exit(1); }
