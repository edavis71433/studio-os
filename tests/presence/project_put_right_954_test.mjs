// ── Builder item 954: a project can be put right once it is made ─────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/project_put_right_954_test.mjs
// Its date could only be typed in the New project box, a job begun with Start building never got one, and a
// project made by mistake could be neither hidden from the client nor deleted. Real handlers against the
// in-memory PostgREST (fake_pgrst.mjs); the mail service is stood in for at the network, so every email that
// would go is counted. Made-up names only.
//   1  the date: a real day or none, said in words when it isn't one
//   2  Start building takes a date, never needs one, and never writes over one
//   3  hidden from the client: their portal, their bell, their emails and "waiting on them" all follow
//   4  what is on it, counted before Delete; a count that couldn't be read is never "nothing"
//   5  Delete is one column on one row: its files, OKs, messages and invoices stay as they were
//   6  after it, nothing points at it: Projects, the portal, Needs you, Customers, the record, search
//   7  Undo, and Recently deleted's Restore, put it back where it was
//   8  the walls: another studio, a client's seat, a Designer
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// every date below is read against this day: Tuesday Dec 22 2026, noon Pacific
pinClock('2026-12-22T20:00:00Z', { ticking: true });

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const rid = (k, n) => `${k}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE_A = uuid('a'), SITE_B = uuid('b'), SITE_C = uuid('c'), SITE_D = uuid('d');
const CLIENT_A = uuid('1'), CLIENT_B = uuid('2'), CUST = uuid('3'), SOLO = uuid('4');
const AGENCY = uuid('e');
const USERS = {
  'jwt-a': { id: uuid('7'), email: 'owner@studio-a.example' },
  'jwt-b': { id: uuid('8'), email: 'owner@studio-b.example' },
  'jwt-rev': { id: uuid('9'), email: 'reviewer@client.example' },
  'jwt-cust': { id: uuid('6'), email: 'ivy@harbor.example' },
};
Deno.env.set('RESEND_KEY', 'test-key');
Deno.env.delete('OPS_ALERT_EMAIL');
const db = installFakePostgrest({
  users: USERS,
  ownSite: { 'jwt-a': SITE_A, 'jwt-b': SITE_B, 'jwt-cust': SITE_C },
  unique: {
    presence_service_links: [['project_id']], presence_customer_agency: [['customer_client_id']],
    presence_plan_notices: [['client_id', 'kind', 'period']],
    presence_deals: [{ cols: ['created_project_id'], where: (r) => r.created_project_id != null }],
  },
});
const pg = globalThis.fetch;
let emails = [], failWhen = null;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = String(init.method || 'GET').toUpperCase();
  const out = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (failWhen && failWhen(method, decodeURIComponent(String(url)))) return out({ message: 'boom' }, 503);
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); emails.push({ to: String(b.to), subject: b.subject, html: String(b.html || '') }); return out({ id: 'e' + emails.length }); }
  if (/\/rpc\/rate_hit/.test(u.pathname)) return out(true);
  return pg(url, init);
};
const mod = (p) => import(new URL(`../../supabase/functions/presence/${p}`, import.meta.url).href);
const P = await mod('routes/projects.ts'), C = await mod('routes/project_comms.ts'), AS = await mod('routes/project_asks.ts');
const CD = await mod('routes/client_delivery.ts'), S = await mod('routes/sales.ts'), W = await mod('routes/workspace.ts');
const R = await mod('routes/crm.ts'), WT = await mod('routes/waiting.ts'), L = await mod('commerce/lifecycle.ts');
const SB = await mod('lib/service_bridge.ts'), DR = await mod('routes/client_drafts.ts'), TL = await mod('routes/timeline.ts');
const DN = await mod('lib/domain_notify.ts'), CU = await mod('routes/customers.ts'), RO = await mod('lib/site_roles.ts');
// before the fix there is no such module: its doors answer 501, so each check fails by itself
const D = await mod('routes/project_delete.ts').catch(() => ({}));
const WR = await mod('routes/project_wrap.ts');
const missing = () => new Response(JSON.stringify({ error: 'not_built' }), { status: 501 });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 400) : ''}`); };
const quiet = async (fn) => { const k = ['log', 'warn', 'error'].map((m) => [m, console[m]]); for (const [m] of k) console[m] = () => {}; try { return await fn(); } finally { for (const [m, f] of k) console[m] = f; } };

const T0 = '2026-11-02T18:00:00Z', T1 = '2026-12-10T18:00:00Z', NEWS = '2026-12-21T18:00:00Z';
const RUN = rid('a', 1), BAD = rid('a', 2), ONE = rid('a', 3), OTHER = rid('a', 9);   // Harbor's two, Willow's only one, studio B's
const DEAL_BAD = rid('d', 2), DEAL_ONE = rid('d', 3), DEAL_NEW = rid('d', 4);
const FILE = rid('e', 1), MEDIA = rid('e', 2), OK_LATE = rid('f', 1), OK_OLD = rid('f', 2), OK_DRAFT = rid('f', 3), SNAP = rid('f', 9);
const INV = rid('b', 1), PERSON = rid('c', 1), PERSON2 = rid('c', 2);
const project = (id, site_id, name, extra = {}) => ({ id, site_id, client_id: null, deal_id: null, name, description: '', status: 'active', owner_user_id: null, client_visible: true, start_date: null, target_date: null, created_at: T0, updated_at: T0, deleted_at: null, ...extra });
const deal = (id, title, extra = {}) => ({ id, site_id: SITE_A, title, stage: 'won', contact_id: null, expected_value_cents: 240000, converted_client_id: null, converted_site_id: null, converted_at: T0, created_project_id: null, source_submission_id: null, notes: '', next_step: null, next_step_at: null, created_at: T0, updated_at: T0, deleted_at: null, ...extra });
const event = (n, project_id, kind, detail, extra = {}) => ({ id: rid('9', n), site_id: SITE_A, project_id, kind, actor: 'x', actor_kind: 'client', client_visible: true, detail, created_at: NEWS, ...extra });
const world = () => ({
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

const cors = {};
const person = (jwt) => ({ kind: 'client', userId: USERS[jwt].id, email: USERS[jwt].email, jwt, role: 'client', tenantId: 'tenant-1', requestId: 't' });
const HOME = { 'jwt-a': SITE_A, 'jwt-rev': SITE_A, 'jwt-b': SITE_B, 'jwt-cust': SITE_C };
const as = (jwt, siteId = HOME[jwt]) => ({ jwt, principal: person(jwt), site: { ...db.tables.presence_sites.find((s) => s.id === siteId) } });
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer x' }, body: b === undefined ? undefined : JSON.stringify(b) });
const call = async (p) => { const r = await p; const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch { /* */ } return { status: r.status, body, text }; };
const row = (table, id) => (db.tables[table] || []).find((r) => r.id === id);
const fresh = () => { db.reset(world()); emails = []; failWhen = null; };
const A = () => as('jwt-a');
const H = {
  get: (w, id) => call(P.handleProject(req('GET', `/projects/${id}`), w.jwt, w.site, w.principal, id, cors)),
  patch: (w, id, b) => call(P.handleProject(req('PATCH', `/projects/${id}`, b), w.jwt, w.site, w.principal, id, cors)),
  list: (w) => call(P.handleProjects(req('GET', '/projects?limit=100'), w.jwt, w.site, w.principal, cors)),
  facts: (w, ids) => call(P.handleProjectsProgress(req('GET', `/projects/progress?ids=${ids.join(',')}`), w.jwt, w.site, w.principal, cors)),
  onIt: (w, id) => call(D.handleProjectContents ? D.handleProjectContents(w.jwt, w.site, w.principal, id, cors) : missing()),
  del: (w, id) => call(D.handleProjectDelete ? D.handleProjectDelete(w.jwt, w.site, w.principal, id, cors) : missing()),
  back: (w, id) => call(D.handleProjectRestore ? D.handleProjectRestore(w.jwt, w.site, w.principal, id, cors) : missing()),
  say: (w, id, b) => call(C.handleMessages(req('POST', `/projects/${id}/messages`, b), w.jwt, w.site, w.principal, id, cors)),
  ask: (w, id, b) => call(AS.handleProjectAsks(req('POST', `/projects/${id}/asks`, b), w.jwt, w.site, w.principal, id, cors)),
  convert: (id, b) => quiet(() => call(S.handleSalesConvert(req('POST', `/sales/deals/${id}/convert`, b), A().site, A().principal, id, cors))),
  roster: () => call(CD.handleStudioCustomers(req('GET', '/studio/customers'), 'jwt-a', A().site, A().principal, cors)),
  deleted: () => call(S.handleSalesDeleted(A().site, cors, A().principal)),
  waiting: () => call(WT.handleSalesWaiting(A().site, cors)),
};
const theirs = (siteId = SITE_C) => { const c = as('jwt-cust', siteId); return {
  projects: () => call(CD.handleClientProjects(req('GET', '/client/projects'), c.site, c.principal, cors)),
  open: (id) => call(CD.handleClientProject(req('GET', `/client/projects/${id}`), c.site, c.principal, id, cors)),
  bell: () => call(CD.handleClientNotifications(req('GET', '/client/notifications'), c.site, c.principal, cors)),
  decide: (id) => call(CD.handleClientApprovalDecide(req('POST', `/client/approvals/${id}/decide`, { decision: 'approved', content_hash: 'h' }), c.site, c.principal, id, cors)),
  tick: (p, t) => call(CD.handleClientTaskDone(req('POST', `/client/projects/${p}/tasks/${t}/done`, {}), c.site, c.principal, p, t, cors)),
  write: (p) => call(CD.handleClientMessages(req('POST', `/client/projects/${p}/messages`, { body: 'Hello' }), c.site, c.principal, p, cors)),
  file: (id) => call(CD.handleClientDeliverableDownload(req('GET', `/client/deliverables/${id}/download`), c.site, c.principal, id, cors)),
}; };
/** a customer of the studio with the two projects, or the one with only one */
const customer = async (id) => ((await H.roster()).body?.data || []).find((c) => c.client_id === id);
const feedOf = (w) => quiet(() => W.buildPortalFeed(w.jwt, w.site, w.principal));

// ═══ 1. the date ═══
{
  fresh();
  const set = await H.patch(A(), RUN, { target_date: '2027-02-11' });
  ok('a project’s date can be set after it is made', set.status === 200 && row('presence_projects', RUN).target_date === '2027-02-11', set.text);
  const off = await H.patch(A(), RUN, { target_date: null });
  ok('…and taken off again', off.status === 200 && row('presence_projects', RUN).target_date === null, off.text);
  db.refusedOnPurpose = true;   // before the fix the database was the one to refuse it, with no words
  const no = await H.patch(A(), RUN, { target_date: '2027-02-31' });
  db.refusedOnPurpose = false;
  ok('a day that doesn’t exist is refused in plain words, and nothing is written', no.status === 422 && /date/i.test(no.body?.message || '') && !/YYYY/.test(no.body?.message || '') && row('presence_projects', RUN).target_date === null, no.text);
  failWhen = (m, u) => m === 'PATCH' && u.includes('presence_projects');
  const lost = await H.patch(A(), RUN, { target_date: '2027-02-11' });
  failWhen = null;
  ok('a change that didn’t save says so in words', lost.status === 502 && String(lost.body?.message || '').length > 10, lost.text);
}

// ═══ 2. Start building ═══
{
  fresh();
  const r = await H.convert(DEAL_NEW, { target_date: '2027-02-11' });
  const p = db.tables.presence_projects.find((x) => x.deal_id === DEAL_NEW);
  ok('Start building with a date: their project has it, and the answer says so', r.status === 200 && p?.target_date === '2027-02-11' && r.body?.data?.target_date === '2027-02-11', JSON.stringify([r.body, p]));
  const portal = db.tables.presence_projects.filter((x) => x.client_id && x.client_id === p?.client_id);
  ok('…on the one project made for them', portal.length === 1);
  fresh();
  const none = await H.convert(DEAL_NEW, {});
  const p2 = db.tables.presence_projects.find((x) => x.deal_id === DEAL_NEW);
  ok('it is never required: no date, the project is made without one', none.status === 200 && !!p2 && !p2.target_date && !none.body?.data?.target_date, none.text);
  fresh();
  const bad = await H.convert(DEAL_NEW, { target_date: '2027-02-31' });
  ok('a day that doesn’t exist stops it before anything is made', bad.status === 422 && /date/i.test(bad.body?.message || '') && row('presence_deals', DEAL_NEW).converted_at === null && !db.tables.presence_projects.some((x) => x.deal_id === DEAL_NEW), bad.text);
  fresh();
  const again = await H.convert(DEAL_ONE, { target_date: '2027-03-01' });
  ok('a customer already: their project gets the date when it has none', again.status === 200 && row('presence_projects', ONE).target_date === '2027-03-01' && again.body?.data?.target_date === '2027-03-01', again.text);
  const keep = await H.convert(DEAL_BAD, { target_date: '2027-03-01' });
  ok('…and one it has already is left as it is, and said', keep.status === 200 && row('presence_projects', BAD).target_date === '2027-01-15' && keep.body?.data?.target_date === '2027-01-15', keep.text);
  fresh();
  failWhen = (m, u) => m === 'PATCH' && u.includes(`presence_projects?id=eq.${ONE}`);
  const lost = await H.convert(DEAL_ONE, { target_date: '2027-03-01' });
  failWhen = null;
  ok('a date that didn’t save is never said as saved', lost.status === 200 && !lost.body?.data?.target_date, lost.text);
  // a read of the project that failed is not "the project is gone"
  fresh();
  failWhen = (m, u) => m === 'GET' && u.includes(`presence_projects?id=eq.${ONE}`);
  await H.convert(DEAL_ONE, {}).catch(() => null);
  failWhen = null;
  ok('a project that couldn’t be read is not made a second time', db.tables.presence_projects.filter((x) => x.deal_id === DEAL_ONE).length === 1, JSON.stringify(db.tables.presence_projects.filter((x) => x.deal_id === DEAL_ONE).map((x) => [x.id, x.deleted_at])));
}

// ═══ 3. hidden from the client ═══
{
  fresh();
  const c = theirs();
  const before = await c.bell();
  ok('(before it is hidden the client’s bell has its news)', (before.body?.data || []).some((n) => String(n.href).includes(BAD)), before.text);
  const hid = await H.patch(A(), BAD, { client_visible: false });
  ok('Hide from the client is saved', hid.status === 200 && row('presence_projects', BAD).client_visible === false, hid.text);
  const list = await c.projects(), one = await c.open(BAD);
  ok('their portal no longer lists it or opens it', list.status === 200 && (list.body?.data || []).map((p) => p.id).join() === RUN && one.status === 404, JSON.stringify([list.body, one.status]));
  const [d, t, m, f] = [await c.decide(OK_LATE), await c.tick(BAD, rid('7', 1)), await c.write(BAD), await c.file(FILE)];
  ok('an old email’s button does nothing on it: no OK, no tick, no message, no file', [d, t, m, f].every((x) => x.status === 404) && row('presence_approvals', OK_LATE).status === 'pending' && row('presence_tasks', rid('7', 1)).status === 'todo' && db.tables.presence_project_messages.length === 2, JSON.stringify([d.status, t.status, m.status, f.status]));
  const bell = await c.bell();
  ok('their bell doesn’t name it, or count it', bell.status === 200 && !(bell.body?.data || []).some((n) => String(n.href).includes(BAD)) && bell.body?.unread_count === 1, bell.text);
  const cf = await feedOf(as('jwt-cust'));
  ok('…and nor does the update their website’s page counts', /An update from your studio/.test(JSON.stringify(cf?.notices || [])), JSON.stringify((cf?.notices || []).map((n) => n.headline)));
  const tl = await quiet(() => call(TL.handleWebsiteTimeline(as('jwt-cust').site, cors)));
  ok('their website’s timeline leaves it out', tl.status === 200 && !tl.text.includes('The home page'), tl.text.slice(0, 300));
  ok('…and the picture of a draft shared on it is not drawn', (await DR.sharedDraftSnapshot(as('jwt-cust').site)) === '');
  // the studio's side
  const say = await H.say(A(), BAD, { body: 'The draft is ready' });
  ok('a message to them on it is refused in words, and not kept', say.status === 409 && /hidden/i.test(say.body?.message || '') && db.tables.presence_project_messages.length === 2 && !emails.length, say.text);
  const note = await H.say(A(), BAD, { body: 'Wait for the photos', audience: 'internal' });
  ok('…a note to yourselves still goes on it', note.status === 201 && db.tables.presence_project_messages.length === 3, note.text);
  const ask = await H.ask(A(), BAD, { kind: 'ok', title: 'The menu' });
  ok('…and so is asking them for something', ask.status === 409 && /hidden/i.test(ask.body?.message || '') && db.tables.presence_approvals.length === 3 && !emails.length, ask.text);
  const w = await H.waiting(), b = await H.facts(A(), [BAD]);
  ok('it isn’t "waiting on them": not on Home, not on the board', w.status === 200 && !(w.body?.data?.projects || []).some((p) => p.id === BAD) && b.body?.data?.[BAD] && b.body.data[BAD].waiting === null, JSON.stringify([w.body, b.body]));
  const rem = await quiet(() => L.runApprovalReminders(50));
  ok('no reminder goes about it, and it isn’t said to be late', rem.reminded === 0 && rem.overdue_notices === 0 && !emails.length && row('presence_approvals', OK_LATE).last_reminded_at === null, JSON.stringify([rem, emails.map((e) => e.subject)]));
  const sf = await feedOf(A());
  ok('"Still waiting on the client" is gone from Needs you', !(sf?.notices || []).some((n) => n.kind === 'approval_overdue'), JSON.stringify((sf?.notices || []).map((n) => n.kind)));
  // …and shown again
  await H.patch(A(), BAD, { client_visible: true });
  const bell2 = await c.bell(), w2 = await H.waiting(), sf2 = await feedOf(A());
  ok('shown again, all of it is back', (bell2.body?.data || []).some((n) => String(n.href).includes(BAD)) && (w2.body?.data?.projects || []).some((p) => p.id === BAD) && (sf2?.notices || []).some((n) => n.kind === 'approval_overdue') && (await H.say(A(), BAD, { body: 'The draft is ready' })).status === 201 && emails.length === 1, JSON.stringify([bell2.body, emails.length]));
  // a read that fails is never "not yours" or "nothing new"
  failWhen = (mm, u) => mm === 'GET' && u.includes('presence_projects?id=in.(') && u.includes('client_visible=is.true');
  const lost = await c.bell().catch((e) => ({ status: e?.name === 'ReadFailed' ? 502 : 0, body: null }));
  const lostOk = await c.decide(OK_LATE).catch((e) => ({ status: e?.name === 'ReadFailed' ? 502 : 0 }));
  failWhen = null;
  ok('which projects they may see couldn’t be read: try again, never "nothing new" and never "that isn’t here"', lost.status === 502 && lostOk.status === 502, JSON.stringify([lost, lostOk]));
}
{
  // what the client wrote on it before it was hidden: the box that would answer it is closed, so it can't go on asking
  fresh();
  const wrote = async () => ((await feedOf(A()))?.client_messages || []).find((x) => x.type === 'message' && x.project_id === BAD);
  const open = await wrote();
  await H.patch(A(), BAD, { client_visible: false });
  const hid = await wrote();
  await H.patch(A(), BAD, { client_visible: true });
  const back = await wrote();
  ok('(what they wrote on it waits for an answer while they can see it)', open?.needs_reply === true && open.tier === 'needs_you', JSON.stringify(open || null));
  ok('hidden, it stays in the Inbox and no longer waits for an answer', hid?.needs_reply === false && hid.tier === 'update', JSON.stringify(hid || null));
  ok('…and shown again, it waits again', back?.needs_reply === true && back.tier === 'needs_you', JSON.stringify(back || null));
}
{
  // an approval the studio kept to itself, and decided itself: nothing the client is told about
  fresh();
  const PD = await mod('routes/project_delivery.ts'), w = A(), c = theirs();
  const decide = (id) => quiet(() => call(PD.handleApprovalDecide(req('POST', `/approvals/${id}/decide`, { decision: 'approved' }), w.jwt, w.site, w.principal, id, cors)));
  row('presence_approvals', OK_LATE).client_visible = false;
  const was = (await c.bell()).body?.unread_count, r = await decide(OK_LATE), now = (await c.bell()).body;
  ok('an approval kept internal and decided by the studio is not on the client’s bell', r.status === 200 && now?.unread_count === was && !(now?.data || []).some((n) => n.kind === 'approval_decided'), JSON.stringify([r.body, was, now?.unread_count]));
  const shown = await decide(OK_DRAFT), after = (await c.bell()).body;
  ok('…one they can see is', shown.status === 200 && (after?.data || []).some((n) => n.kind === 'approval_decided'), JSON.stringify([shown.body, (after?.data || []).map((n) => n.kind)]));
}
{
  // "No email about it goes to them": the Wrap up card's own button, on a page opened before it was hidden
  fresh();
  await H.patch(A(), BAD, { client_visible: false, status: 'complete' });
  const w = A(), r = await quiet(() => call(WR.handleProjectWrapReview(req('POST', `/projects/${BAD}/wrap/review`, {}), w.jwt, w.site, w.principal, BAD, cors)));
  ok('asking them for a review of a hidden project is refused in words, and nothing is sent', r.status === 409 && r.body?.error === 'hidden' && /hidden from them/.test(r.body?.message || '') && !emails.length, r.text);
}

// ═══ 4. what is on it ═══
{
  fresh();
  const r = await H.onIt(A(), BAD);
  ok('what is on it is counted: files, OKs asked for, messages, steps and the deal’s invoices, and what of theirs waits for an answer (1039)', r.status === 200 && JSON.stringify(r.body?.data) === JSON.stringify({ files: 1, asks: 2, messages: 2, steps: 1, invoices: 1, waiting: { messages: 1, newest: '2026-12-21T18:00:00Z' } }), r.text);
  const empty = await H.onIt(A(), RUN);
  ok('…nothing on it is 0 of each, and nothing waits', empty.status === 200 && JSON.stringify(empty.body?.data) === JSON.stringify({ files: 0, asks: 0, messages: 0, steps: 0, invoices: 0, waiting: null }), empty.text);
  for (const t of ['presence_deliverables', 'presence_approvals', 'presence_project_messages', 'presence_invoices', 'presence_deals']) {
    failWhen = (m, u) => u.includes(`/rest/v1/${t}?`);
    const x = await H.onIt(A(), BAD);
    failWhen = null;
    ok(`…a count that couldn’t be read is said, never 0 (${t})`, x.status === 502 && !!x.body?.message && !x.body?.data, x.text);
  }
  ok('…of a project that isn’t here, or another studio’s: not found', (await H.onIt(A(), rid('a', 77))).status === 404 && (await H.onIt(as('jwt-b'), BAD)).status === 404);
}

// ═══ 5 + 6. Delete ═══
const WATCHED = ['presence_deliverables', 'presence_media', 'presence_approvals', 'presence_project_messages', 'presence_invoices', 'presence_tasks', 'presence_milestones', 'presence_surveys', 'presence_project_events', 'presence_customer_agency', 'clients', 'presence_contacts'];
const kept = () => JSON.stringify(WATCHED.map((t) => db.tables[t]));
{
  fresh();
  const was = kept();
  const r = await H.del(A(), BAD);
  ok('Delete takes the project away and says which', r.status === 200 && r.body?.data?.deleted === true && r.body?.data?.name === 'Harbor Bakery website 2' && !!row('presence_projects', BAD)?.deleted_at, r.text);
  ok('…and deletes nothing that was on it: files, OKs, messages, steps and invoices are as they were', kept() === was && !db.log.some((x) => x.method === 'DELETE'), JSON.stringify(db.log.filter((x) => x.method !== 'GET' && x.method !== 'HEAD').map((x) => x.method + ' ' + x.url).slice(-8)));
  const list = await H.list(A()), one = await H.get(A(), BAD), facts = await H.facts(A(), [BAD, RUN]);
  ok('it is off Projects, so off its board and calendar, and its page is gone', !(list.body?.data || []).some((p) => p.id === BAD) && one.status === 404 && !facts.body?.data?.[BAD] && !!facts.body?.data?.[RUN], JSON.stringify([list.body, one.status]));
  const c = theirs();
  const plist = await c.projects(), pbell = await c.bell(), [d, m, f] = [await c.decide(OK_LATE), await c.write(BAD), await c.file(FILE)];
  ok('the client’s portal has only the running one, and an old link opens nothing', (plist.body?.data || []).map((p) => p.id).join() === RUN && (await c.open(BAD)).status === 404 && [d, m, f].every((x) => x.status === 404) && row('presence_approvals', OK_LATE).status === 'pending', JSON.stringify([plist.body, d.status, m.status, f.status]));
  ok('…and nor does their bell name it', !(pbell.body?.data || []).some((n) => String(n.href).includes(BAD)), pbell.text);
  const w = await H.waiting(), sf = await feedOf(A());
  ok('Needs you follows: nothing waits on them for it, no late OK, no conversation without a name', !(w.body?.data?.projects || []).some((p) => p.id === BAD) && !(sf?.notices || []).some((n) => n.kind === 'approval_overdue') && !(sf?.client_messages || []).some((x) => x.project_id === BAD), JSON.stringify([w.body, (sf?.client_messages || []).map((x) => [x.project, x.project_id])]));
  await quiet(() => L.runApprovalReminders(50));
  ok('no reminder goes about it', !emails.length && row('presence_approvals', OK_LATE).last_reminded_at === null, JSON.stringify(emails.map((e) => e.subject)));
  const cu = await customer(CUST);
  ok('Customers shows them with the running project, and one of it', cu?.project_id === RUN && cu?.project_name === 'Harbor Bakery website' && cu?.project_count === 1, JSON.stringify(cu));
  // their record: what was said stays, and an answer goes to the project that is there
  const conv = await quiet(() => call(R.handleCrmMessages(req('GET', `/crm/messages?client_id=${CUST}`), 'jwt-a', A().site, A().principal, cors)));
  ok('what they wrote on it stays on their record', conv.status === 200 && (conv.body?.data?.items || []).some((i) => /croissant photo too dark/.test(i.body)), conv.text.slice(0, 300));
  ok('…and a reply goes to the running project, never to the deleted one', conv.body?.data?.reply_to === `/projects/${RUN}/messages`, String(conv.body?.data?.reply_to));
  const rec = await quiet(() => call(R.handleCrmRecord(req('GET', `/crm/record?client_id=${CUST}`), 'jwt-a', A().site, A().principal, cors)));
  ok('…their record’s project is the running one', rec.status === 200 && rec.body?.data?.identity?.project_id === RUN, JSON.stringify(rec.body?.data?.identity));
  const find = await quiet(() => call(R.handleCrmSearch(req('GET', '/crm/search?q=croissant'), 'jwt-a', A().site, A().principal, cors)));
  const find2 = await quiet(() => call(R.handleCrmSearch(req('GET', '/crm/search?q=bakery'), 'jwt-a', A().site, A().principal, cors)));
  ok('search finds no step, message or project that opens nothing', find.status === 200 && find2.status === 200 && !(find.text + find2.text).includes(BAD), (find.text + find2.text).slice(0, 400));
  // the deal it came from is free to start again
  ok('its deal no longer points at it', row('presence_deals', DEAL_BAD).created_project_id === null);
  const again = await H.convert(DEAL_BAD, {});
  const newer = db.tables.presence_projects.filter((x) => x.deal_id === DEAL_BAD && !x.deleted_at);
  ok('…so Start building makes them a new one', again.status === 200 && newer.length === 1 && newer[0].id !== BAD && again.body?.data?.project_id === newer[0].id, again.text);
  ok('a second press on Delete says it isn’t here', (await H.del(A(), BAD)).status === 404);
}
{
  // the customer's only project
  fresh();
  const r = await H.del(A(), ONE);
  const cu = await customer(SOLO);
  ok('the only project deleted: they stay a customer, with no project', r.status === 200 && !!cu && !cu.project_id && cu.project_name === '' && cu.project_count === 0, JSON.stringify(cu));
  const c = theirs(SITE_D);
  const list = await c.projects();
  ok('…and their portal stays theirs, with nothing of it', list.status === 200 && Array.isArray(list.body?.data) && !list.body.data.length && row('presence_service_links', rid('6', 3)).status === 'active', list.text);
  const rec = await quiet(() => call(R.handleCrmRecord(req('GET', `/crm/record?client_id=${SOLO}`), 'jwt-a', A().site, A().principal, cors)));
  ok('…their record opens with no project', rec.status === 200 && rec.body?.data?.identity?.client_id === SOLO && !rec.body?.data?.identity?.project_id, JSON.stringify(rec.body?.data?.identity));
  const conv = await quiet(() => call(R.handleCrmMessages(req('GET', `/crm/messages?client_id=${SOLO}`), 'jwt-a', A().site, A().principal, cors)));
  ok('…and a reply has no project to go to', conv.status === 200 && !conv.body?.data?.reply_to, String(conv.body?.data?.reply_to));
  // a link kept from before (a bookmark, a Home row drawn a minute ago): the person, without the project
  const old = await quiet(() => call(R.handleCrmRecord(req('GET', `/crm/record?project_id=${ONE}`), 'jwt-a', A().site, A().principal, cors)));
  ok('…an old link to it opens the customer, not an empty project', old.status === 200 && old.body?.data?.identity?.client_id === SOLO && !old.body?.data?.identity?.project_id && old.body?.data?.sections?.delivery === false, JSON.stringify([old.status, old.body?.data?.identity, old.body?.data?.sections]));
  const oldConv = await quiet(() => call(R.handleCrmMessages(req('GET', `/crm/messages?project=${ONE}`), 'jwt-a', A().site, A().principal, cors)));
  ok('…and its conversation has no project to answer on', oldConv.status === 200 && !oldConv.body?.data?.reply_to, JSON.stringify([oldConv.status, oldConv.body?.data?.reply_to]));
  db.tables.presence_support_requests.push({ id: rid('3', 1), site_id: SITE_A, project_id: ONE, client_id: SOLO, requester: 'sam@willow.example', subject: 'The booking button', body: 'It does nothing on my phone', status: 'open', priority: 'normal', created_at: NEWS, updated_at: NEWS, deleted_at: null });
  const help = ((await feedOf(A()))?.client_messages || []).find((x) => x.type === 'support');
  ok('…what they asked for help with on it still waits in the Inbox, as theirs, with no project', !!help && help.client_id === SOLO && !help.project && !help.project_id, JSON.stringify(help));
  const live = await quiet(() => SB.emailCustomerSiteLive(SITE_D));
  ok('their website going live is still told, and its button opens their portal', live === true && emails.length === 1 && /live/i.test(emails[0].subject) && !emails[0].html.includes(ONE), JSON.stringify(emails));
  const todo = await quiet(() => DN.oldHostTodo(SITE_D, 'willowspa.example', '2026-12-22T20:00:00Z'));
  ok('…and no to-do is written where nobody would see it', todo === false && !db.tables.presence_tasks.some((t) => t.source === 'move_old_host'), JSON.stringify(db.tables.presence_tasks.map((t) => t.source)));
  // a project started for them since
  const made = await call(P.handleProjects(req('POST', '/projects', { name: 'Willow Spa, spring', customer_client_id: SOLO, client_visible: true }), 'jwt-a', A().site, A().principal, cors));
  const cu2 = await customer(SOLO);
  ok('a new one made for them is their project', made.status === 201 && cu2?.project_id === made.body?.data?.id && cu2?.project_count === 1, JSON.stringify([made.body, cu2]));
  const back = await H.back(A(), ONE);
  const cu3 = await customer(SOLO);
  ok('…and the old one brought back stands beside it', back.status === 200 && cu3?.project_count === 2, JSON.stringify([back.body, cu3]));
}

{
  // someone with no studio team: the number on their bell is counted here (a studio's is its Needs-you list)
  fresh();
  const b = as('jwt-b'), late = rid('f', 5);
  const bell = async () => (await quiet(() => call(W.handlePortalContext('jwt-b', b.site, b.principal, cors)))).body?.data?.attention_count;
  const none = await bell();
  db.tables.presence_project_events.push(event(4, OTHER, 'message', { from: 'client' }, { site_id: SITE_B }));
  db.tables.presence_plan_notices.push({ id: rid('0', 2), site_id: SITE_B, client_id: CLIENT_B, kind: 'approval_overdue', period: `approval:${OTHER}:${late}`, headline: 'Still waiting on the client', body: '', status: 'active', created_at: NEWS });
  const rang = await bell();
  await H.del(b, OTHER);
  const quietNow = await bell();
  ok('the bell stops counting a deleted project’s message and its late OK', none === 0 && rang === 2 && quietNow === 0, JSON.stringify([none, rang, quietNow]));
  await H.back(b, OTHER);
  ok('…and counts them again when it is brought back', (await bell()) === 2);
}

// ═══ 7. putting it back ═══
{
  fresh();
  // all of it but updated_at, which the database stamps on every change by itself
  const all = () => JSON.stringify([kept(), db.tables.presence_projects, db.tables.presence_service_links, db.tables.presence_deals, db.tables.presence_plan_notices], (k, v) => (k === 'updated_at' ? undefined : v));
  const was = all();
  await H.del(A(), BAD);
  ok('(before Undo it isn’t the same)', all() !== was);
  const gone = await H.deleted();
  const line = (gone.body?.data?.projects || [])[0];
  ok('Recently deleted lists it, with whose it was', gone.status === 200 && (gone.body?.data?.projects || []).length === 1 && line?.id === BAD && line?.name === 'Harbor Bakery website 2' && line?.customer === 'Harbor Bakery' && !!line?.deleted_at, JSON.stringify(gone.body?.data?.projects));
  const r = await H.back(A(), BAD);
  ok('Undo puts everything back exactly: the project, its place in their portal, its deal, what waited', r.status === 200 && r.body?.data?.restored === true && all() === was, JSON.stringify([r.body, row('presence_projects', BAD), row('presence_service_links', rid('6', 2)), row('presence_deals', DEAL_BAD)]));
  ok('…the portal has both again, and Recently deleted is empty', ((await theirs().projects()).body?.data || []).length === 2 && !((await H.deleted()).body?.data?.projects || []).length);
  ok('a second press says it isn’t in Recently deleted', (await H.back(A(), BAD)).status === 404);
  // a hidden one comes back hidden
  await H.patch(A(), BAD, { client_visible: false }); await H.del(A(), BAD); await H.back(A(), BAD);
  ok('one that was hidden comes back hidden', row('presence_projects', BAD).client_visible === false && !row('presence_projects', BAD).deleted_at);
  // its deal moved on
  fresh();
  await H.del(A(), BAD); await H.convert(DEAL_BAD, {});
  const newer = row('presence_deals', DEAL_BAD).created_project_id;
  await H.back(A(), BAD);
  ok('brought back after its deal started a new one: both stay, and the deal keeps the new one', !!newer && row('presence_deals', DEAL_BAD).created_project_id === newer && !row('presence_projects', BAD).deleted_at && !row('presence_projects', newer).deleted_at, String(newer));
  // failures
  fresh();
  failWhen = (m, u) => m === 'PATCH' && u.includes('presence_projects');
  const lost = await H.del(A(), BAD);
  failWhen = null;
  ok('a Delete that didn’t save says so, and changed nothing', lost.status === 502 && !!lost.body?.message && !row('presence_projects', BAD).deleted_at && row('presence_service_links', rid('6', 2)).status === 'active' && row('presence_deals', DEAL_BAD).created_project_id === BAD, lost.text);
  failWhen = (m, u) => m === 'GET' && u.includes('presence_service_links');
  const blind = await H.del(A(), BAD).catch((e) => ({ status: e?.name === 'ReadFailed' ? 502 : 0, body: {} }));
  failWhen = null;
  ok('…and one that couldn’t read whose it is stops first', blind.status === 502 && !row('presence_projects', BAD).deleted_at, JSON.stringify(blind));
  await H.del(A(), BAD);
  failWhen = (m, u) => m === 'PATCH' && u.includes('presence_projects');
  const lostBack = await H.back(A(), BAD);
  failWhen = null;
  ok('a Restore that didn’t save says so', lostBack.status === 502 && !!lostBack.body?.message && !!row('presence_projects', BAD).deleted_at, lostBack.text);
  failWhen = (m, u) => m === 'GET' && u.includes('presence_projects?') && u.includes('deleted_at=gte');
  const part = await H.deleted();
  failWhen = null;
  ok('Recently deleted says when the projects couldn’t be read', (part.body?.data?.partial || []).includes('projects') && !(part.body?.data?.projects || []).length, JSON.stringify(part.body?.data?.partial));
  // with a deleted customer
  fresh();
  row('presence_invoices', INV).status = 'void';   // Delete customer asks about open bills first (sales item 469)
  await H.del(A(), BAD);
  const cust = await quiet(() => call(CU.handleCustomerDelete(req('POST', `/sales/customers/${CUST}/delete`, { site: 'keep' }), A().site, A().principal, CUST, cors)));
  const g2 = await H.deleted();
  ok('one delete, one row: the projects that went with a deleted customer aren’t listed again', cust.status === 200 && (g2.body?.data?.projects || []).map((p) => p.id).join() === BAD && (g2.body?.data?.customers || []).length === 1, JSON.stringify([cust.body, g2.body?.data?.projects]));
  const early = await H.back(A(), BAD);
  ok('a project whose customer is deleted too waits for them, and says so', early.status === 409 && /Harbor Bakery/.test(early.body?.message || '') && !!row('presence_projects', BAD).deleted_at, early.text);
  await quiet(() => call(CU.handleCustomerRestore(A().site, A().principal, CUST, cors)));
  ok('…the customer back, it can come back', (await H.back(A(), BAD)).status === 200 && row('presence_service_links', rid('6', 2)).status === 'active');
  // a copy the app itself dropped (two presses of Start building at once) is nobody's delete
  fresh();
  db.tables.presence_projects.push(project(rid('a', 50), SITE_A, '', { deleted_at: NEWS, client_id: CUST, deal_id: DEAL_BAD }));
  ok('a copy the app dropped itself isn’t listed as something you deleted', !((await H.deleted()).body?.data?.projects || []).length);
}
{
  // two presses of Start building at once: the loser's copy is dropped without a name, so it is never offered back
  fresh();
  const inner = globalThis.fetch; let stolen = false;
  globalThis.fetch = async (url, init = {}) => {
    if (!stolen && String(init.method || '').toUpperCase() === 'PATCH' && decodeURIComponent(String(url)).includes(`presence_deals?id=eq.${DEAL_NEW}`) && String(init.body || '').includes('created_project_id')) {
      stolen = true; const won = project(rid('a', 60), SITE_A, 'Pine Street Books website', { deal_id: DEAL_NEW }); db.tables.presence_projects.push(won); row('presence_deals', DEAL_NEW).created_project_id = won.id;
    }
    return inner(url, init);
  };
  const r = await H.convert(DEAL_NEW, { target_date: '2027-02-11' });
  globalThis.fetch = inner;
  ok('two presses at once: one project, and the other press’s copy isn’t in Recently deleted', stolen && r.body?.data?.project_id === rid('a', 60) && !((await H.deleted()).body?.data?.projects || []).length, JSON.stringify([r.body, (await H.deleted()).body?.data?.projects]));
}

// ═══ 8. the walls ═══
{
  fresh();
  const b = as('jwt-b'), rev = as('jwt-rev');
  ok('another studio can’t delete it, or bring it back', (await H.del(b, BAD)).status === 404 && !row('presence_projects', BAD).deleted_at);
  await H.del(A(), BAD);
  ok('…not even once it is deleted', (await H.back(b, BAD)).status === 404 && !!row('presence_projects', BAD).deleted_at);
  fresh();
  const [d, k, o] = [await H.del(rev, BAD), await H.back(rev, BAD), await H.onIt(rev, BAD)];
  ok('a client’s own seat can’t', [d, k, o].every((x) => x.status === 403) && !row('presence_projects', BAD).deleted_at, JSON.stringify([d.status, k.status, o.status]));
  ok('a teammate needs a role that may delete; bringing it back loses nothing', RO.memberWriteNeeds(`/projects/${BAD}`, 'DELETE') === 'delete' && RO.memberWriteNeeds(`/projects/${BAD}/restore`, 'POST') === 'edit', JSON.stringify([RO.memberWriteNeeds(`/projects/${BAD}`, 'DELETE'), RO.memberWriteNeeds(`/projects/${BAD}/restore`, 'POST')]));
  ok('a Designer reaches none of it', ['DELETE', 'GET'].every((m) => !RO.designerAllowed(`/projects/${BAD}`, m)) && !RO.designerAllowed(`/projects/${BAD}/contents`, 'GET') && !RO.designerAllowed(`/projects/${BAD}/restore`, 'POST'));
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (failed.length) { console.log('Failed:\n  ' + failed.map((f) => f.n).join('\n  ')); Deno.exit(1); }
