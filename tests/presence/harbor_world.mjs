// ── A made-up studio with two customers, for driving the real routes about projects (Dec 27 2026) ──
// Not a test itself (the sweep runs *_test.mjs only). Drawn out of project_put_right_954_test.mjs: Studio A with
// Harbor Bakery (two projects, one of them started from a deal), Willow Spa (one project, a live website) and a
// deal not yet begun for Pine Street Books. Harbor signs in as 'jwt-cust'. The mail service is stood in for at the
// network, so every email that would go is in net.emails. The day is Tuesday Dec 22 2026, noon Pacific.
// Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// every date below is read against this day: Tuesday Dec 22 2026, noon Pacific
pinClock('2026-12-22T20:00:00Z', { ticking: true });

export const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
export const rid = (k, n) => `${k}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
export const SITE_A = uuid('a'), SITE_B = uuid('b'), SITE_C = uuid('c'), SITE_D = uuid('d');
export const CLIENT_A = uuid('1'), CLIENT_B = uuid('2'), CUST = uuid('3'), SOLO = uuid('4');
export const AGENCY = uuid('e');
export const USERS = {
  'jwt-a': { id: uuid('7'), email: 'owner@studio-a.example' },
  'jwt-b': { id: uuid('8'), email: 'owner@studio-b.example' },
  'jwt-rev': { id: uuid('9'), email: 'reviewer@client.example' },
  'jwt-cust': { id: uuid('6'), email: 'ivy@harbor.example' },
};
Deno.env.set('RESEND_KEY', 'test-key');
Deno.env.delete('OPS_ALERT_EMAIL');
export const db = installFakePostgrest({
  users: USERS,
  ownSite: { 'jwt-a': SITE_A, 'jwt-b': SITE_B, 'jwt-cust': SITE_C },
  unique: {
    presence_service_links: [['project_id']], presence_customer_agency: [['customer_client_id']],
    presence_plan_notices: [['client_id', 'kind', 'period']],
    presence_deals: [{ cols: ['created_project_id'], where: (r) => r.created_project_id != null }],
  },
});
const pg = globalThis.fetch;
/** The emails that would have gone, and a read or write that is to fail: `net.failWhen = (method, url) => true`. */
export const net = { emails: [], failWhen: null };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = String(init.method || 'GET').toUpperCase();
  const out = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (net.failWhen && net.failWhen(method, decodeURIComponent(String(url)))) return out({ message: 'boom' }, 503);
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); net.emails.push({ to: String(b.to), subject: b.subject, html: String(b.html || ''), text: String(b.text || '') }); return out({ id: 'e' + net.emails.length }); }
  if (/\/rpc\/rate_hit/.test(u.pathname)) return out(true);
  return pg(url, init);
};
export const mod = (p) => import(new URL(`../../supabase/functions/presence/${p}`, import.meta.url).href);
export const P = await mod('routes/projects.ts'), C = await mod('routes/project_comms.ts'), AS = await mod('routes/project_asks.ts');
export const CD = await mod('routes/client_delivery.ts'), S = await mod('routes/sales.ts'), W = await mod('routes/workspace.ts');
export const R = await mod('routes/crm.ts'), WT = await mod('routes/waiting.ts'), L = await mod('commerce/lifecycle.ts');
export const SB = await mod('lib/service_bridge.ts'), CU = await mod('routes/customers.ts'), RO = await mod('lib/site_roles.ts');
/** What a door that isn't built yet answers, so each check fails by itself. */
export const missing = () => new Response(JSON.stringify({ error: 'not_built' }), { status: 501 });

/** A suite's own ledger: `ok(name, passed, note)`, and `done('WHAT IT IS')` at the end. */
const results = [];
export const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 400) : ''}`); };
export const done = (what) => { const good = results.filter((r) => r.p).length; console.log(`
════ ${what}: ${good}/${results.length} ${good === results.length ? 'PASSED' : 'FAILED'} ════`); if (good !== results.length) Deno.exit(1); };
export const quiet = async (fn) => { const k = ['log', 'warn', 'error'].map((m) => [m, console[m]]); for (const [m] of k) console[m] = () => {}; try { return await fn(); } finally { for (const [m, f] of k) console[m] = f; } };

export const T0 = '2026-11-02T18:00:00Z', T1 = '2026-12-10T18:00:00Z', NEWS = '2026-12-21T18:00:00Z';
export const RUN = rid('a', 1), BAD = rid('a', 2), ONE = rid('a', 3), OTHER = rid('a', 9);   // Harbor's two, Willow's only one, studio B's
export const DEAL_BAD = rid('d', 2), DEAL_ONE = rid('d', 3), DEAL_NEW = rid('d', 4);
export const FILE = rid('e', 1), MEDIA = rid('e', 2), OK_LATE = rid('f', 1), OK_OLD = rid('f', 2), OK_DRAFT = rid('f', 3), SNAP = rid('f', 9);
export const INV = rid('b', 1), PERSON = rid('c', 1), PERSON2 = rid('c', 2);
export const project = (id, site_id, name, extra = {}) => ({ id, site_id, client_id: null, deal_id: null, name, description: '', status: 'active', owner_user_id: null, client_visible: true, start_date: null, target_date: null, created_at: T0, updated_at: T0, deleted_at: null, ...extra });
export const deal = (id, title, extra = {}) => ({ id, site_id: SITE_A, title, stage: 'won', contact_id: null, expected_value_cents: 240000, converted_client_id: null, converted_site_id: null, converted_at: T0, created_project_id: null, source_submission_id: null, notes: '', next_step: null, next_step_at: null, created_at: T0, updated_at: T0, deleted_at: null, ...extra });
export const event = (n, project_id, kind, detail, extra = {}) => ({ id: rid('9', n), site_id: SITE_A, project_id, kind, actor: 'x', actor_kind: 'client', client_visible: true, detail, created_at: NEWS, ...extra });
export const world = () => ({
  presence_sites: [
    { id: SITE_A, client_id: CLIENT_A, status: 'live', edition: 'presence' }, { id: SITE_B, client_id: CLIENT_B, status: 'live', edition: 'presence' },
    { id: SITE_C, client_id: CUST, status: 'draft', edition: 'presence' }, { id: SITE_D, client_id: SOLO, status: 'live', edition: 'presence', custom_domain: 'willowspa.example', last_published_at: T1 },
  ],
  clients: [
    { id: CLIENT_A, name: 'Studio A', email: 'owner@studio-a.example', contact_email: null, contact_id: null }, { id: CLIENT_B, name: 'Studio B', email: 'owner@studio-b.example', contact_email: null, contact_id: null },
    { id: CUST, name: 'Harbor Bakery', email: 'ivy@harbor.example', contact_email: null, contact_id: null }, { id: SOLO, name: 'Willow Spa', email: 'sam@willow.example', contact_email: null, contact_id: null },
  ],
  presence_agencies: [{ id: AGENCY, name: 'Studio A', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: SITE_A, created_at: T0 }],
  presence_agency_members: [{ id: rid('8', 1), agency_id: AGENCY, email: 'owner@studio-a.example', user_id: uuid('7'), role: 'owner', status: 'active', created_at: T0 }],
  presence_agency_clients: [], presence_identity: [{ site_id: SITE_A, business_name: 'Studio A', email: 'hello@studio-a.example' }],
  memberships: [], contacts: [],
  presence_site_members: [{ id: rid('5', 1), site_id: SITE_A, user_id: uuid('9'), email: 'reviewer@client.example', role: 'client_reviewer', status: 'active', created_at: T0 }],
  presence_projects: [
    project(RUN, SITE_A, 'Harbor Bakery website', { client_id: CUST }),
    project(BAD, SITE_A, 'Harbor Bakery website 2', { client_id: CUST, deal_id: DEAL_BAD, target_date: '2027-01-15', created_at: T1, updated_at: T1 }),
    project(ONE, SITE_A, 'Willow Spa website', { client_id: SOLO, deal_id: DEAL_ONE }),
    project(OTHER, SITE_B, 'Next door'),
  ],
  presence_service_links: [
    { id: rid('6', 1), project_id: RUN, agency_site_id: SITE_A, customer_client_id: CUST, customer_site_id: SITE_C, deal_id: null, status: 'active', created_at: T0 },
    { id: rid('6', 2), project_id: BAD, agency_site_id: SITE_A, customer_client_id: CUST, customer_site_id: SITE_C, deal_id: DEAL_BAD, status: 'active', created_at: T1 },
    { id: rid('6', 3), project_id: ONE, agency_site_id: SITE_A, customer_client_id: SOLO, customer_site_id: SITE_D, deal_id: DEAL_ONE, status: 'active', created_at: T0 },
  ],
  presence_customer_agency: [{ customer_client_id: CUST, agency_site_id: SITE_A }, { customer_client_id: SOLO, agency_site_id: SITE_A }],
  presence_deals: [
    deal(DEAL_BAD, 'Second website', { converted_client_id: CUST, converted_site_id: SITE_C, created_project_id: BAD }),
    deal(DEAL_ONE, 'Willow Spa website', { converted_client_id: SOLO, converted_site_id: SITE_D, created_project_id: ONE, contact_id: PERSON2 }),
    deal(DEAL_NEW, 'Pine Street Books website', { stage: 'contract', converted_at: null, contact_id: PERSON }),
  ],
  presence_contacts: [
    { id: PERSON, site_id: SITE_A, name: 'Nora Pine', email: 'nora@pine.example', phone: '', company: 'Pine Street Books', client_id: null, deleted_at: null, created_at: T0, updated_at: T0 },
    { id: PERSON2, site_id: SITE_A, name: 'Sam Willow', email: 'sam@willow.example', phone: '', company: 'Willow Spa', client_id: SOLO, deleted_at: null, created_at: T0, updated_at: T0 },
  ],
  presence_deliverables: [{ id: FILE, site_id: SITE_A, project_id: BAD, title: 'Logo files', note: '', status: 'shared', client_visible: true, media_id: MEDIA, created_at: T1, updated_at: T1, deleted_at: null }],
  presence_media: [{ id: MEDIA, site_id: SITE_A, storage_path: 'x/logo.png', mime: 'image/png', alt: '', metadata: {}, created_at: T1, deleted_at: null }],
  presence_approvals: [
    { id: OK_LATE, site_id: SITE_A, project_id: BAD, subject_type: 'custom', subject_id: null, title: 'The home page', summary: '', status: 'pending', content_hash: 'h', client_visible: true, due_date: '2026-12-21', last_reminded_at: null, requested_at: T1, created_at: T1, decided_at: null, decision_note: '', deleted_at: null },
    { id: OK_OLD, site_id: SITE_A, project_id: BAD, subject_type: 'custom', subject_id: null, title: 'The home page', summary: '', status: 'superseded', content_hash: 'h', client_visible: true, due_date: null, last_reminded_at: null, requested_at: T1, created_at: T1, decided_at: null, decision_note: '', deleted_at: null },
    { id: OK_DRAFT, site_id: SITE_A, project_id: BAD, subject_type: 'website', subject_id: SNAP, title: 'Your website draft', summary: '', status: 'pending', content_hash: 'h', client_visible: true, due_date: null, last_reminded_at: null, requested_at: T1, created_at: T1, decided_at: null, decision_note: '', deleted_at: null },
  ],
  presence_snapshots: [{ id: SNAP, site_id: SITE_C, created_at: T1 }],
  presence_tasks: [
    { id: rid('7', 1), site_id: SITE_A, project_id: BAD, milestone_id: null, title: 'Send your bakery photos', detail: '', status: 'todo', priority: 'normal', client_visible: true, client_action_required: true, assigned_to: null, due_date: null, sort_order: 0, source: 'manual', completed_at: null, created_at: T1, updated_at: T1, deleted_at: null },
    { id: rid('7', 2), site_id: SITE_A, project_id: ONE, milestone_id: null, title: 'Go live', detail: '', status: 'todo', priority: 'normal', client_visible: false, client_action_required: false, assigned_to: null, due_date: null, sort_order: 0, source: 'checklist:site_live', completed_at: null, created_at: T1, updated_at: T1, deleted_at: null },
  ],
  presence_milestones: [],
  presence_project_messages: [
    { id: rid('2', 1), site_id: SITE_A, project_id: BAD, audience: 'client', body: 'Is the croissant photo too dark?', author: 'u', author_kind: 'client', attachment_media_id: null, created_at: NEWS, deleted_at: null },
    { id: rid('2', 2), site_id: SITE_A, project_id: BAD, audience: 'internal', body: 'Ask about the croissant photo', author: 'u', author_kind: 'staff', attachment_media_id: null, created_at: NEWS, deleted_at: null },
  ],
  presence_project_events: [
    event(1, BAD, 'message', { from: 'client', message_id: rid('2', 1) }), event(2, BAD, 'approval_requested', { approval_id: OK_LATE, title: 'The home page' }),
    event(3, RUN, 'status_change', { to: 'active' }),
  ],
  presence_invoices: [
    { id: INV, site_id: SITE_A, deal_id: DEAL_BAD, customer_client_id: CUST, customer_site_id: SITE_C, number: 31, title: 'Deposit', amount_cents: 120000, status: 'open', payment_for: null, first_sent_at: T1, due_date: '2027-01-10', created_at: T1, deleted_at: null },
    { id: rid('b', 2), site_id: SITE_A, deal_id: DEAL_BAD, customer_client_id: CUST, customer_site_id: SITE_C, number: 30, title: 'Withdrawn', amount_cents: 100, status: 'void', payment_for: null, first_sent_at: T1, due_date: null, created_at: T1, deleted_at: null },
  ],
  presence_surveys: [], presence_survey_responses: [], presence_support_requests: [], presence_support_messages: [],
  presence_plan_notices: [{ id: rid('0', 1), site_id: SITE_A, client_id: CLIENT_A, kind: 'approval_overdue', period: `approval:${BAD}:${OK_LATE}`, headline: 'Still waiting on the client', body: '', status: 'active', created_at: NEWS }],
  presence_deleted_customers: [], presence_deal_tasks: [], presence_deal_events: [], presence_person_events: [], presence_form_submissions: [],
  presence_thread_reads: [], presence_activity_reads: [], presence_settings: [], suppressed_emails: [], presence_customer_endings: [], presence_entitlements: [],
  presence_monitor_connections: [{ id: rid('0', 5), site_id: SITE_D, domain: 'old.willowspa.example' }], presence_old_sites: [{ site_id: SITE_D, host: 'old.willowspa.example', facts: {} }],
  presence_appointments: [], presence_broadcast_sends: [], presence_proposals: [], presence_estimates: [], presence_contracts: [], presence_section_comments: [],
  presence_moments: [], presence_publishes: [], presence_infra_plans: [], presence_connection_writes: [], presence_item_shares: [], presence_connections: [], presence_relationship_notes: [],
  presence_push_subscriptions: [], presence_change_events: [], presence_launches: [], presence_testimonials: [],
});

export const cors = {};
export const person = (jwt) => ({ kind: 'client', userId: USERS[jwt].id, email: USERS[jwt].email, jwt, role: 'client', tenantId: 'tenant-1', requestId: 't' });
export const HOME = { 'jwt-a': SITE_A, 'jwt-rev': SITE_A, 'jwt-b': SITE_B, 'jwt-cust': SITE_C };
export const as = (jwt, siteId = HOME[jwt]) => ({ jwt, principal: person(jwt), site: { ...db.tables.presence_sites.find((s) => s.id === siteId) } });
export const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer x' }, body: b === undefined ? undefined : JSON.stringify(b) });
export const call = async (p) => { const r = await p; const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch { /* */ } return { status: r.status, body, text }; };
export const row = (table, id) => (db.tables[table] || []).find((r) => r.id === id);
export const fresh = () => { db.reset(world()); net.emails = []; net.failWhen = null; };
export const A = () => as('jwt-a');
export const H = {
  get: (w, id) => call(P.handleProject(req('GET', `/projects/${id}`), w.jwt, w.site, w.principal, id, cors)),
  patch: (w, id, b) => call(P.handleProject(req('PATCH', `/projects/${id}`, b), w.jwt, w.site, w.principal, id, cors)),
  list: (w) => call(P.handleProjects(req('GET', '/projects?limit=100'), w.jwt, w.site, w.principal, cors)),
  facts: (w, ids) => call(P.handleProjectsProgress(req('GET', `/projects/progress?ids=${ids.join(',')}`), w.jwt, w.site, w.principal, cors)),
  say: (w, id, b) => call(C.handleMessages(req('POST', `/projects/${id}/messages`, b), w.jwt, w.site, w.principal, id, cors)),
  ask: (w, id, b) => call(AS.handleProjectAsks(req('POST', `/projects/${id}/asks`, b), w.jwt, w.site, w.principal, id, cors)),
  convert: (id, b) => quiet(() => call(S.handleSalesConvert(req('POST', `/sales/deals/${id}/convert`, b), A().site, A().principal, id, cors))),
  roster: () => call(CD.handleStudioCustomers(req('GET', '/studio/customers'), 'jwt-a', A().site, A().principal, cors)),
  deleted: () => call(S.handleSalesDeleted(A().site, cors, A().principal)),
  waiting: () => call(WT.handleSalesWaiting(A().site, cors)),
};
export const theirs = (siteId = SITE_C) => { const c = as('jwt-cust', siteId); return {
  projects: () => call(CD.handleClientProjects(req('GET', '/client/projects'), c.site, c.principal, cors)),
  open: (id) => call(CD.handleClientProject(req('GET', `/client/projects/${id}`), c.site, c.principal, id, cors)),
  bell: () => call(CD.handleClientNotifications(req('GET', '/client/notifications'), c.site, c.principal, cors)),
  decide: (id) => call(CD.handleClientApprovalDecide(req('POST', `/client/approvals/${id}/decide`, { decision: 'approved', content_hash: 'h' }), c.site, c.principal, id, cors)),
  tick: (p, t) => call(CD.handleClientTaskDone(req('POST', `/client/projects/${p}/tasks/${t}/done`, {}), c.site, c.principal, p, t, cors)),
  write: (p) => call(CD.handleClientMessages(req('POST', `/client/projects/${p}/messages`, { body: 'Hello' }), c.site, c.principal, p, cors)),
  file: (id) => call(CD.handleClientDeliverableDownload(req('GET', `/client/deliverables/${id}/download`), c.site, c.principal, id, cors)),
}; };
export const customer = async (id) => ((await H.roster()).body?.data || []).find((c) => c.client_id === id);
export const feedOf = (w) => quiet(() => W.buildPortalFeed(w.jwt, w.site, w.principal));
