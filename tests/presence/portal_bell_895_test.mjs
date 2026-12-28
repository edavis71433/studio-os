// ── Builder item 895: the bell in a client's own portal ──────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_bell_895_test.mjs
// It counted what the client did itself as news (of "14 updates since you last looked", six were its own files) and
// no line said what it was about. Real handlers against the in-memory PostgREST (fake_pgrst.mjs). Made-up names only.
//   1  what their side did is not news to them: a file, a ticked to-do, an answer, a request, by the portal or by email
//   2  their own work never pushes the studio's news out of the list
//   3  each line carries what it is about, and nothing else the event keeps
//   4  one reply on a request is one line, not two
//   5  the number on the badge, and "updates from your studio" in the bell of the app, count the same things
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-22T20:00:00Z', { ticking: true });

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const rid = (k, n) => `${k}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const STUDIO = uuid('a'), SITE = uuid('c'), OWNER = uuid('1'), CUST = uuid('3'), PROJ = rid('a', 1), ASK = rid('f', 1);
const USERS = { 'jwt-cust': { id: uuid('6'), email: 'ivy@harbor.example' }, 'jwt-rev': { id: uuid('9'), email: 'jo@review.example' } };
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-cust': SITE }, unique: { presence_service_links: [['project_id']] } });
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => (/\/rpc\/rate_hit/.test(String(url)) ? new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } }) : pg(url, init));
const mod = (p) => import(new URL(`../../supabase/functions/presence/${p}`, import.meta.url).href);
const CD = await mod('routes/client_delivery.ts'), W = await mod('routes/workspace.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 500) : ''}`); };
const quiet = async (fn) => { const k = ['log', 'warn', 'error'].map((m) => [m, console[m]]); for (const [m] of k) console[m] = () => {}; try { return await fn(); } finally { for (const [m, f] of k) console[m] = f; } };

const T0 = '2026-11-02T18:00:00Z';
const at = (minutes) => new Date(Date.parse('2026-12-22T19:00:00Z') - minutes * 60000).toISOString();
const event = (n, minutes, kind, detail) => ({ id: rid('9', n), site_id: STUDIO, project_id: PROJ, kind, actor: 'x', actor_kind: 'client', client_visible: true, detail, created_at: at(minutes) });
/** What a client's own side does, through the portal's doors and by an emailed answer. */
const OWN = [
  ['client_upload', { from: 'client', title: 'Shop front.jpg', media_id: rid('e', 2) }], ['client_upload', { from: 'client', title: 'Menu.pdf', media_id: rid('e', 3) }],
  ['task_done', { from: 'client', title: 'Write a few words about your shop' }], ['approval_decided', { from: 'client', approval_id: ASK, decision: 'approved' }],
  ['survey_submitted', { from: 'client', survey_id: rid('7', 1) }], ['support_opened', { from: 'client', request_id: rid('2', 1), subject: 'New hours' }],
  ['support_message', { from: 'client', request_id: rid('2', 1), via: 'email' }], ['message', { from: 'client', message_id: rid('2', 9) }],
];
const NEWS = [
  ['approval_requested', { approval_id: ASK, title: 'Menu words' }], ['status_change', { from: 'active', to: 'on_hold' }], ['deliverable_added', { deliverable_id: rid('e', 1), title: 'Logo files.zip' }],
  ['client_action', { task_id: rid('7', 3), title: 'Send your opening hours' }], ['message', { from: 'studio', message_id: rid('2', 8) }],
];
const world = (events, over = {}) => ({
  presence_sites: [{ id: STUDIO, client_id: OWNER, status: 'live', edition: 'presence' }, { id: SITE, client_id: CUST, status: 'draft', edition: 'presence' }],
  clients: [{ id: OWNER, name: 'Studio A', email: 'owner@studio-a.example', contact_email: null, contact_id: null }, { id: CUST, name: 'Harbor Bakery', email: 'ivy@harbor.example', contact_email: null, contact_id: null }],
  presence_projects: [{ id: PROJ, site_id: STUDIO, client_id: CUST, deal_id: null, name: 'Harbor Bakery website', description: '', status: 'active', owner_user_id: null, client_visible: true, start_date: null, target_date: null, created_at: T0, updated_at: T0, deleted_at: null }],
  presence_service_links: [{ id: rid('6', 1), project_id: PROJ, agency_site_id: STUDIO, customer_client_id: CUST, customer_site_id: SITE, deal_id: null, status: 'active', created_at: T0 }],
  presence_customer_agency: [{ customer_client_id: CUST, agency_site_id: STUDIO }],
  // what the lines are about, as it stands (builder item 1039: a line about something gone or hidden goes with it)
  presence_approvals: [{ id: ASK, site_id: STUDIO, project_id: PROJ, title: 'Menu words', status: 'approved', client_visible: true, deleted_at: null }],
  presence_deliverables: [{ id: rid('e', 1), site_id: STUDIO, project_id: PROJ, title: 'Logo files.zip', status: 'shared', client_visible: true, deleted_at: null }],
  presence_tasks: [{ id: rid('7', 3), site_id: STUDIO, project_id: PROJ, title: 'Send your opening hours', status: 'todo', client_visible: true, client_action_required: true, deleted_at: null }],
  presence_project_events: events, presence_activity_reads: [], presence_support_requests: [], presence_support_messages: [],
  presence_agencies: [], presence_agency_members: [], presence_agency_clients: [], presence_identity: [], memberships: [], contacts: [], presence_site_members: [{ id: rid('5', 1), site_id: SITE, user_id: uuid('9'), email: 'jo@review.example', role: 'client_reviewer', status: 'active', created_at: T0 }], presence_plan_notices: [], presence_settings: [],
  presence_media: [], presence_infra_plans: [], presence_connection_writes: [], presence_moments: [], presence_publishes: [], presence_item_shares: [], presence_form_submissions: [], presence_section_comments: [],
  presence_entitlements: [], presence_connections: [], presence_launches: [], presence_snapshots: [], presence_deals: [], presence_contacts: [], presence_thread_reads: [], presence_customer_endings: [], presence_relationship_notes: [],
  ...over,
});
const c = (jwt = 'jwt-cust') => ({ principal: { kind: 'client', userId: USERS[jwt].id, email: USERS[jwt].email, jwt, role: 'client', tenantId: 'tenant-1', requestId: 't' }, site: { ...db.tables.presence_sites.find((s) => s.id === SITE) } });
const get = (path) => new Request(`https://fn.test/functions/v1/presence${path}`, { headers: { Authorization: 'Bearer x' } });
const bell = async (q = '') => { const w = c(); return await (await quiet(() => CD.handleClientNotifications(get('/client/notifications' + q), w.site, w.principal, {}))).json(); };
const mixed = () => [...OWN.map(([k, d], i) => event(i + 1, i + 1, k, d)), ...NEWS.map(([k, d], i) => event(i + 50, i + 60, k, d))];

// ═══ 1. what their own side did ═══
{
  db.reset(world(mixed()));
  const b = await bell();
  ok('what they did themselves is not in the list: a file, a to-do, an answer, a request, a message', !b.data.some((i) => ['client_upload', 'task_done', 'approval_decided', 'survey_submitted', 'support_opened', 'support_message'].includes(i.kind)), JSON.stringify(b.data.map((i) => i.kind)));
  ok('what the studio did is, newest first', JSON.stringify(b.data.map((i) => i.kind)) === JSON.stringify(NEWS.map(([k]) => k)), JSON.stringify(b.data.map((i) => i.kind)));
  ok('the number counts those alone', b.unread_count === NEWS.length, b.unread_count);
  db.reset(world(OWN.map(([k, d], i) => event(i + 1, i + 1, k, d))));
  const own = await bell();
  ok('nothing but their own work: nothing new, and no number', own.data.length === 0 && own.unread_count === 0, JSON.stringify(own));
  // the step that ticks itself when they answer, sign or pay has no name on it
  const step = (i, title, status, auto) => event(i, i, 'task_status_change', { title, status, auto });
  db.reset(world([step(1, 'Send back your project questionnaire', 'done', 'questionnaire_returned'), step(2, 'Agreement signed', 'done', 'agreement_signed'), step(3, 'Deposit paid', 'done', 'deposit_paid')]));
  const ticked = await bell();
  ok('a step that ticked itself because they answered, signed or paid is theirs too', ticked.data.length === 0 && ticked.unread_count === 0, JSON.stringify(ticked));
  db.reset(world([step(1, 'Your website is live', 'done', 'site_live'), step(2, 'Deposit paid', 'todo', 'deposit_paid'), event(3, 3, 'task_status_change', { title: 'Pick your colors', status: 'done' })]));
  ok('…one that ticked because the site went up is news, and so are a step put back and one the studio ticked', (await bell()).data.length === 3, JSON.stringify(await bell()));
}

// ═══ 2. their own work never pushes the studio's news out ═══
{
  const photos = Array.from({ length: 40 }, (_, i) => event(i + 100, i + 1, 'client_upload', { from: 'client', title: `Photo ${i + 1}.jpg` }));
  db.reset(world([...photos, event(1, 90, 'approval_requested', { approval_id: ASK, title: 'Menu words' })]));
  const b = await bell();
  ok('forty photos sent after it, and the studio’s question is still there', b.data.length === 1 && b.data[0].kind === 'approval_requested' && b.unread_count === 1, JSON.stringify(b).slice(0, 300));
  db.reset(world(Array.from({ length: 40 }, (_, i) => event(i + 100, i + 1, 'deliverable_added', { title: `File ${i + 1}` }))));
  ok('a long list still stops where it was asked to', (await bell()).data.length === 25 && (await bell('?limit=10')).data.length === 10);
}

// ═══ 3. what each line is about ═══
{
  db.reset(world(mixed()));
  const by = Object.fromEntries((await bell()).data.map((i) => [i.kind, i]));
  ok('an ask, a file and a to-do carry their names', by.approval_requested.detail?.title === 'Menu words' && by.deliverable_added.detail?.title === 'Logo files.zip' && by.client_action.detail?.title === 'Send your opening hours', JSON.stringify(by));
  ok('a change of status carries what it is now', by.status_change.detail?.to === 'on_hold', JSON.stringify(by.status_change));
  db.reset(world([event(1, 1, 'project_created', { from: 'studio', name: 'Harbor Bakery website', to: 'someone@else.example' })]));
  ok('an address an event keeps stays here', !JSON.stringify(await bell()).includes('someone@else.example'));
  ok('nothing else the event keeps is sent', Object.values(by).every((i) => Object.keys(i.detail || {}).every((k) => ['title', 'subject', 'to', 'decision', 'care_month'].includes(k))), JSON.stringify(Object.values(by).map((i) => i.detail)));
  ok('the words an older page shows are still sent, and the way to it', by.approval_requested.label === 'Your approval is requested' && by.approval_requested.href === `/projects/${PROJ}#approval-${ASK}`, JSON.stringify(by.approval_requested));
}

// ═══ 4. one reply, one line ═══
{
  const REQ = rid('2', 1);
  const support = {
    presence_support_requests: [{ id: REQ, site_id: STUDIO, project_id: PROJ, subject: 'New hours', status: 'open', requester: USERS['jwt-cust'].id, resolved_at: null, created_at: at(300), updated_at: at(30), deleted_at: null }],
    presence_support_messages: [{ id: rid('2', 2), site_id: STUDIO, request_id: REQ, author: 'owner@studio-a.example', author_kind: 'client', body: 'Done.', created_at: at(30), deleted_at: null }],
  };
  db.reset(world([event(1, 30, 'support_message', { request_id: REQ })], support));
  const b = await bell();
  ok('the studio’s reply to their request is one line, with its name', b.data.length === 1 && b.data[0].label === 'Your studio replied: New hours' && b.unread_count === 1, JSON.stringify(b.data));
  db.reset(world([event(1, 30, 'support_message', { request_id: rid('2', 7) })], support));
  ok('a reply on a request someone else on their side opened still shows', (await bell()).data.some((i) => i.kind === 'support_message' && i.href.includes(rid('2', 7))));
}

// ═══ 5. the other two counts ═══
{
  // the badge the app draws for someone on the customer's site who sees only what is shared
  const badge = async () => { const w = c('jwt-rev'); const r = await quiet(() => W.handlePortalContext('jwt-rev', w.site, w.principal, {})); return (await r.json()).data?.attention_count; };
  const feed = async () => { const w = c(); return await quiet(() => W.buildPortalFeed('jwt-cust', w.site, w.principal)); };
  const updates = (f) => (f.notices || []).find((n) => n.kind === 'client_updates');
  db.reset(world(mixed()));
  ok('“updates from your studio” counts the studio’s alone', updates(await feed())?.headline === `${NEWS.length} updates from your studio`, JSON.stringify(updates(await feed()) || null));
  ok('the badge counts the same', (await badge()) === NEWS.length, await badge());
  db.reset(world(OWN.map(([k, d], i) => event(i + 1, i + 1, k, d))));
  ok('…and neither is there for their own work', !updates(await feed()) && (await badge()) === 0, JSON.stringify([updates(await feed()) || null, await badge()]));
}

const bad = results.filter((r) => !r.p).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
if (bad) Deno.exit(1);
