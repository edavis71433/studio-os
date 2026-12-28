// ── Builder item 1084: what a past client's portal is told ───────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/past_client_reads_1084_test.mjs
// After a client's last day their portal said the work had ended, and right under it that the website was being
// built: the days until a launch, to-dos, an OK to give, and buttons the server refuses. For those 30 days it shows
// what they can still do: see and download their files, invoices and agreements, and pay what they owe. The truth is
// told by the server (lib/portal_closing.ts), so the page and the studio's own preview can't say two things.
// Real handlers against the in-memory PostgREST (fake_pgrst.mjs); the mail service is stood in for. Made-up names only.
//   1  before and on the last day nothing changes: every read answers as it did
//   2  after it: no project under way, no launch day, nothing asked of them, no website on its way
//   3  what is theirs stays: finished steps, files, OKs they gave, their messages
//   4  the portal's settings: no booking, no services, no news, no promise to reply; the studio's own are kept
//   5  Needs you has no OK in it for them, and still has one for the studio working inside their site
//   6  nothing else asks: Connect Google, the domain card, Ask
//   7  what may still be written: stopping a retainer, a new card for it, reading the bell; the rest is refused
//   8  no reminder goes out about something they can't answer any more
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const rid = (k, n) => `${k}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const STUDIO = uuid('a'), SITE = uuid('c'), OWNER = uuid('1'), CUST = uuid('3'), RUN = rid('a', 1), OLD = rid('a', 2);
const USERS = { 'jwt-cust': { id: uuid('6'), email: 'ivy@harbor.example' } };
Deno.env.set('RESEND_KEY', 'test-key');
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-cust': SITE }, unique: { presence_service_links: [['project_id']] } });
const pg = globalThis.fetch, HERE = new URL(Deno.env.get('SUPABASE_URL')).hostname;
let emails = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), out = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.hostname === 'api.resend.com') { emails.push(JSON.parse(String(init.body))); return out({ id: 'e' + emails.length }); }
  if (/\/rpc\/rate_hit/.test(u.pathname)) return out(true);
  if (!u.hostname.endsWith(HERE)) return out({});   // nobody outside is asked
  return pg(url, init);
};
const mod = (p) => import(new URL(`../../supabase/functions/presence/${p}`, import.meta.url).href);
const CD = await mod('routes/client_delivery.ts'), W = await mod('routes/workspace.ts'), P = await mod('lib/portal_closing.ts');
const AD = await mod('routes/admin.ts'), CN = await mod('routes/connections.ts'), ASK = await mod('routes/portal_ask.ts'), CR = await mod('lib/client_reminders.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 600) : ''}`); };
const quiet = async (fn) => { const k = ['log', 'warn', 'error'].map((m) => [m, console[m]]); for (const [m] of k) console[m] = () => {}; try { return await fn(); } finally { for (const [m, f] of k) console[m] = f; } };

const T0 = '2026-11-02T18:00:00Z', T1 = '2026-12-10T18:00:00Z';
const project = (id, name, over) => ({ id, site_id: STUDIO, client_id: CUST, deal_id: null, name, description: '', status: 'active', owner_user_id: null, client_visible: true, start_date: null, target_date: null, created_at: T0, updated_at: T0, deleted_at: null, ...over });
const task = (n, title, over = {}) => ({ id: rid('7', n), site_id: STUDIO, project_id: RUN, title, detail: '', status: 'todo', priority: 'normal', client_action_required: false, client_visible: true, source: null, due_date: null, sort_order: n, completed_at: null, created_at: T0, deleted_at: null, ...over });
const approval = (n, title, over = {}) => ({ id: rid('f', n), site_id: STUDIO, project_id: RUN, subject_type: 'milestone', subject_id: null, title, summary: '', content_hash: null, status: 'pending', decided_at: null, due_date: '2027-01-05', client_visible: true, created_at: T1, deleted_at: null, ...over });
const world = (over = {}) => ({
  presence_sites: [{ id: STUDIO, client_id: OWNER, status: 'live', edition: 'presence', custom_domain: null }, { id: SITE, client_id: CUST, status: 'draft', edition: 'presence', custom_domain: 'harbor.example', netlify_site_id: 'net-1', last_published_at: null }],
  clients: [{ id: OWNER, name: 'Pine Studio', email: 'owner@pine.example', contact_email: null, contact_id: null }, { id: CUST, name: 'Harbor Bakery', email: 'ivy@harbor.example', contact_email: null, contact_id: null }],
  presence_projects: [project(RUN, 'Bakery website', { target_date: '2027-01-29', updated_at: T0 }), project(OLD, 'Logo', { status: 'complete', target_date: '2026-10-01', updated_at: T1 })],
  presence_service_links: [RUN, OLD].map((p, i) => ({ id: rid('6', i + 1), project_id: p, agency_site_id: STUDIO, customer_client_id: CUST, customer_site_id: SITE, deal_id: null, status: 'active', created_at: T0 })),
  presence_customer_agency: [{ customer_client_id: CUST, agency_site_id: STUDIO }],
  presence_customer_endings: [{ id: rid('e', 1), studio_site_id: STUDIO, client_id: CUST, last_day: '2026-12-31', portal_until: '2027-01-30', stopped_at: null }],
  presence_tasks: [task(1, 'Send your opening hours', { client_action_required: true, due_date: '2027-01-12' }), task(2, 'Send your logo', { client_action_required: true, status: 'done', completed_at: T1 }), task(3, 'Draw the home page', {})],
  presence_milestones: [{ id: rid('8', 1), site_id: STUDIO, project_id: RUN, title: 'Design', status: 'complete', due_date: null, sort_order: 1, completed_at: T1, client_visible: true, created_at: T0, deleted_at: null }],
  presence_deliverables: [{ id: rid('d', 1), site_id: STUDIO, project_id: RUN, title: 'Logo files.zip', note: '', status: 'shared', client_visible: true, created_at: T1, deleted_at: null }],
  presence_approvals: [approval(1, 'Home page words'), approval(2, 'Colors', { status: 'approved', decided_at: T1 })],
  presence_surveys: [{ id: rid('5', 1), site_id: STUDIO, project_id: RUN, title: 'How did we do?', questions: [], status: 'active', client_visible: true, created_at: T1, deleted_at: null }], presence_survey_responses: [],
  presence_project_messages: [{ id: rid('2', 1), site_id: STUDIO, project_id: RUN, body: 'Thank you for everything.', audience: 'client', author_kind: 'staff', author: 'x', created_at: T1, deleted_at: null }],
  presence_locations: [{ site_id: STUDIO, timezone: 'America/Los_Angeles' }], presence_identity: [{ site_id: STUDIO, business_name: 'Pine Studio', email: 'hello@pine.example' }],
  presence_connections: [{ id: rid('4', 1), site_id: SITE, provider_key: 'google_analytics', status: 'pending', config: { ask_at: Date.parse(T1), ask_by: 'owner@pine.example' }, created_at: T1, updated_at: T1 }],
  presence_project_events: [], presence_activity_reads: [], presence_support_requests: [], presence_support_messages: [], presence_agencies: [], presence_agency_members: [], presence_agency_clients: [], memberships: [], contacts: [], presence_site_members: [], presence_media: [], presence_infra_plans: [], presence_connection_writes: [], presence_moments: [], presence_publishes: [], presence_item_shares: [], presence_form_submissions: [], presence_section_comments: [], presence_entitlements: [], presence_launches: [], presence_snapshots: [], presence_deals: [], presence_contacts: [], presence_thread_reads: [], presence_relationship_notes: [], presence_plan_notices: [], presence_portal_asks: [], presence_domains: [],
  ...over,
});
const siteRow = () => ({ ...db.tables.presence_sites.find((s) => s.id === SITE) });
const me = { kind: 'client', userId: USERS['jwt-cust'].id, email: USERS['jwt-cust'].email, jwt: 'jwt-cust', role: 'client', tenantId: 'tenant-1', requestId: 't' };
const studioInside = { ...me, kind: 'staff', userId: uuid('7'), email: 'owner@pine.example', scope: { site_id: SITE, name: 'Harbor Bakery' } };
const get = (path) => new Request(`https://fn.test/functions/v1/presence${path}`, { headers: { Authorization: 'Bearer x' } });
const read = async (fn) => { P.forgetPortalPhases(); const r = await quiet(fn); return (await r.json()).data; };
const all = async () => ({
  projects: await read(() => CD.handleClientProjects(get('/client/projects'), siteRow(), me, {})),
  one: await read(() => CD.handleClientProject(get('/client/projects/x'), siteRow(), me, RUN, {})),
  report: await read(() => CD.handleClientReport(get('/client/projects/x/report'), siteRow(), me, RUN, {})),
  site: await read(() => CD.handleClientWebsiteStats(get('/client/website-stats'), siteRow(), me, {})),
  feed: await read(() => W.handlePortalFeed('jwt-cust', siteRow(), me, {})),
  domain: await read(() => AD.handleClientDomain(siteRow(), {})),
  connect: await read(() => CN.handleConnectionAskStatus(get('/connections/ask'), siteRow(), {})),
});
const named = (d, id) => d.projects.find((p) => p.id === id);

// ═══ 1. on the last day itself, nothing changes ═══
let restore = pinClock('2026-12-31T20:00:00.000Z');
{
  db.reset(world());
  const d = await all();
  ok('1: on their last day the project is still under way, with its day', named(d, RUN).status === 'active' && named(d, RUN).target_date === '2027-01-29' && d.one.project.status === 'active' && d.report.project.target_date === '2027-01-29', JSON.stringify(d.projects));
  ok('1: …and what was asked of them is still asked', d.one.tasks.length === 3 && d.one.approvals.length === 2 && d.one.surveys.length === 1, JSON.stringify([d.one.tasks.length, d.one.approvals.length, d.one.surveys.length]));
  ok('1: …the website is still on its way, Google still asked for, and so is their domain’s record', d.site.published === false && !d.site.no_website && d.connect.providers.length === 1 && d.domain.domain !== null, JSON.stringify([d.site, d.connect, d.domain]));
}
restore();

// ═══ 2 and 3. after it ═══
restore = pinClock('2027-01-10T20:00:00.000Z');
{
  db.reset(world());
  const d = await all();
  ok('2: after it the project is said to have ended, and no day lies ahead of it', named(d, RUN).status === 'ended' && named(d, RUN).target_date === null && d.one.project.status === 'ended' && d.one.project.target_date === null && d.report.project.status === 'ended', JSON.stringify([d.projects, d.one.project]));
  ok('2: …one that was finished stays finished, with its day', named(d, OLD).status === 'complete' && named(d, OLD).target_date === '2026-10-01', JSON.stringify(d.projects));
  ok('2: nothing waits on them: not the to-do, not the OK, not the questions', !d.one.tasks.some((t) => t.client_action_required && t.status !== 'done') && !d.one.approvals.some((a) => a.status === 'pending') && d.one.surveys.length === 0, JSON.stringify(d.one));
  ok('2: no website is on its way', d.site.published === false && d.site.no_website === true, JSON.stringify(d.site));
  ok('3: what is theirs stays: the to-do they did, the OK they gave, the file, the step', d.one.tasks.some((t) => t.title === 'Send your logo') && d.one.approvals.length === 1 && d.one.approvals[0].title === 'Colors' && d.one.deliverables.length === 1 && d.one.milestones.length === 1, JSON.stringify(d.one));
  const msgs = await read(() => CD.handleClientMessages(get('/client/projects/x/messages'), siteRow(), me, RUN, {}));
  ok('3: …and what was written', msgs.length === 1);
  const live = await (async () => { db.tables.presence_sites[1].last_published_at = T1; db.tables.presence_sites[1].status = 'live'; const s = await read(() => CD.handleClientWebsiteStats(get('/client/website-stats'), siteRow(), me, {})); db.tables.presence_sites[1].last_published_at = null; db.tables.presence_sites[1].status = 'draft'; return s; })();
  ok('3: a website that is up is still called up', live.published === true && !live.no_website, JSON.stringify(live));
  ok('5: no OK waits in Needs you', (d.feed.pending_approvals || []).length === 0, JSON.stringify(d.feed.pending_approvals));
  ok('6: nobody asks them to connect Google', d.connect.providers.length === 0, JSON.stringify(d.connect));
  ok('6: …nor to add a record for their domain', d.domain.domain === null, JSON.stringify(d.domain));
}

// ═══ 4. the portal's settings ═══
{
  db.reset(world());
  const portal = async (fn) => (await read(fn)).portal;
  const c = await read(() => W.handlePortalContext('jwt-cust', siteRow(), me, {}));
  ok('4: no booking, no services and no news, and no welcome or promise to reply', c.portal_phase?.state === 'read_only' && ['book', 'services'].every((k) => c.portal.off.includes(k)) && c.portal.home_off.includes('updates') && c.portal.welcome === '' && !c.portal.reply?.on && !c.portal.reply?.text, JSON.stringify([c.portal_phase, c.portal]));
  const pv = await portal(() => W.handlePortalPreviewContext(siteRow(), { site_id: SITE, name: 'Harbor Bakery' }, studioInside, {}));
  ok('4: …and the studio’s preview of it shows the same', ['book', 'services'].every((k) => pv.off.includes(k)) && pv.home_off.includes('updates') && pv.welcome === '', JSON.stringify(pv));
  ok('4: what the studio had turned off itself stays off, and is named once', (() => { const e = P.endedPortal({ off: ['invoices', 'book'], home_off: ['updates'], welcome: 'Hello', reply: { on: true } }); return e.off.join() === 'invoices,book,services' && e.home_off.join() === 'updates' && e.welcome === ''; })());
}

// ═══ 5. the studio working inside their site ═══
{
  db.reset(world({ presence_media: [{ id: rid('9', 1), site_id: SITE, storage_path: 'x/menu.jpg', alt_text: 'Menu', metadata: { pending_replace: true }, asset_status: 'pending', deleted_at: null, created_at: T1 }] }));
  const count = async (who, preview) => (await read(() => W.handlePortalFeed('jwt-cust', siteRow(), who, {}, preview))).pending_approvals.length;
  ok('5: a file that waits is out of their Needs you, and in the studio’s own when it works inside their site', await count(me, false) === 0 && await count(studioInside, false) === 1, JSON.stringify([await count(me, false), await count(studioInside, false)]));
  ok('5: …while the studio’s preview of their portal shows what they see', await count(studioInside, true) === 0);
}

// ═══ 6. Ask ═══
{
  const answers = async () => read(() => ASK.handleClientAsk(get('/client/ask'), siteRow(), me, {}));
  db.reset(world());
  const RS = await mod('lib/reserved_store.ts');
  await quiet(() => RS.writeReservedJson(STUDIO, RS.RESERVED_NAMES.portalAsk, { all: true, clients: {}, on_by: 'owner@pine.example', on_at: T1 }, 'owner@pine.example'));
  Deno.env.set('ANTHROPIC_API_KEY', 'test-key');
  db.tables.presence_customer_endings[0].last_day = '2027-02-28';
  const before = await answers();
  db.tables.presence_customer_endings[0].last_day = '2026-12-31';
  const after = await answers();
  ok('6: Ask is offered while they are a client, and not after: a question could only be refused', before.on === true && after.on === false, JSON.stringify([before, after]));
}

// ═══ 7. what may still be written ═══
{
  db.reset(world());
  const says = async (route) => { P.forgetPortalPhases(); return (await P.portalClosingRefusal(siteRow(), 'POST', route))?.error || 'taken'; };
  ok('7: they can still stop a retainer and give it a new card', await says(`/client/retainers/${rid('b', 1)}/cancel`) === 'taken' && await says(`/client/retainers/${rid('b', 1)}/card`) === 'taken');
  ok('7: …and look at their bell, which marks it read', await says('/client/notifications/read') === 'taken');
  for (const r of [`/client/projects/${RUN}/messages`, '/client/support', '/client/upload', `/client/approvals/${rid('f', 1)}/decide`, `/client/tasks/${rid('7', 1)}/done`, '/client/phone', `/client/retainers/${rid('b', 1)}`, '/client/retainers/x/cancel/more']) ok(`7: refused, as before: ${r.replace(/[0-9a-f-]{36}/g, '…')}`, await says(r) === 'portal_read_only', await says(r));
}

// ═══ 8. reminders ═══
{
  db.reset(world());
  P.forgetPortalPhases();
  ok('8: after the last day no reminder goes to them', !!await quiet(() => CR.remindersOff(STUDIO, RUN)));
  emails = [];
  const sent = await quiet(() => CR.emailClientAsk ? CR.emailClientAsk(STUDIO, RUN, 'approval', 'Home page words') : null);
  ok('8: …so nothing is written to them about it', !sent && emails.length === 0, JSON.stringify(emails));
  restore(); restore = pinClock('2027-03-05T20:00:00.000Z');
  P.forgetPortalPhases();
  ok('8: nor do they start again once the portal has closed for good', !!await quiet(() => CR.remindersOff(STUDIO, RUN)));
  restore(); restore = pinClock('2026-12-20T20:00:00.000Z');
  P.forgetPortalPhases();
  ok('8: while they are still a client reminders go as the studio set them', await quiet(() => CR.remindersOff(STUDIO, RUN)) === false);
  P.forgetPortalPhases(); db.fail.add('presence_customer_endings');
  ok('8: a read that fails is never taken for “they have left”, nor for “they are still here”: it is asked again', await quiet(() => CR.remindersOff(STUDIO, RUN)) === null);
  db.fail.delete('presence_customer_endings');
}
restore();

const passed = results.filter(Boolean).length;
console.log(`\n════ WHAT A PAST CLIENT IS TOLD (builder 1084): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
