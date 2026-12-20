// ── Sales item 206: the Inbox's three slow reads, and a notice read only when it's seen ──
//   deno run --allow-read --allow-env --allow-net tests/presence/inbox_speed_206_test.mjs
// Production's logs on Dec 12: GET /agency/site-enquiries 0.7-0.9 s (it ran the whole portfolio gather
// first), GET /forms/inbox 0.55-0.73 s (four reads one after another), GET /portal/feed 0.25-0.9 s. Each
// database trip costs the same, so what makes a read slow is how many trips wait for each other. This
// suite counts those waits: every read the handler asks for is held until nothing else is asked for, then
// all of them answer together. That is one wave; a handler's time is about its waves times a trip.
// It also checks the notice marks: opening the Inbox no longer marks anything read; a notice is read when
// it is opened or scrolled past (presence_thread_reads, key notice:<id>, set many at once).
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-12T23:00:00Z', { ticking: true });   // the dated rows below are read against this day

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

const ME = 'aaaaaaaa-0000-4000-8000-000000000001', AGENCY = 'cccccccc-0000-4000-8000-000000000001';
const SITE = '11111111-1111-4111-8111-111111111111', OWNER_CLIENT = 'c0000000-0000-4000-8000-000000000000';
const db = installFakePostgrest({ notNull: true,   /* builder item 681: the database's NOT NULL rules */ users: { 'jwt-owner': { id: ME, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': SITE } });
const hex = (n) => n.toString(16).padStart(12, '0');
const id = (p, n) => `${p}-0000-4000-8000-${hex(n)}`;
const iso = (m) => new Date(Date.parse('2026-12-12T22:00:00Z') - m * 60_000).toISOString();

const clients = [{ id: OWNER_CLIENT, name: 'Bright Studio', email: 'owner@studio.test' }];
const sites = [{ id: SITE, client_id: OWNER_CLIENT, status: 'live', edition: 'presence' }];
const links = [], serviceLinks = [], projects = [], events = [], idents = [];
for (let i = 1; i <= 4; i++) {
  const cs = id('5ee00000', i), cc = id('c0000000', i), pj = id('b0000000', i);
  clients.push({ id: cc, name: `Client record ${i}`, email: `owner${i}@client.test` });
  sites.push({ id: cs, client_id: cc, status: 'live', edition: 'presence' });
  links.push({ site_id: cs, agency_id: AGENCY, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: iso(9000), portal_only: false });
  serviceLinks.push({ agency_site_id: SITE, customer_site_id: cs, customer_client_id: cc, project_id: pj, status: 'active', created_at: iso(9000) });
  projects.push({ id: pj, site_id: SITE, name: `Website ${i}`, client_id: cc, status: 'active', client_visible: true, deleted_at: null });
  events.push({ id: id('e0000000', i), site_id: SITE, project_id: pj, kind: 'message', detail: { from: 'client' }, client_visible: true, created_at: iso(i * 60) });
  if (i % 2) idents.push({ site_id: cs, business_name: `Shop ${i}` });   // two of them go by a business name
}
links.push({ site_id: id('5ee00000', 9), agency_id: AGENCY, status: 'archived', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: iso(9000), portal_only: false });
const subs = [];
for (let n = 1; n <= 12; n++) subs.push({ id: id('f0000000', n), site_id: SITE, form_kind: 'contact', name: `Person ${n}`, email: `p${n}@mail.test`, phone: '', message: 'Hello', source_page: '/', status: n < 4 ? 'new' : n % 3 ? 'read' : 'converted', spam: false, created_at: iso(n * 90), fields: {} });
for (let n = 1; n <= 8; n++) subs.push({ id: id('f1000000', n), site_id: id('5ee00000', 1 + (n % 4)), form_kind: 'contact', name: `Visitor ${n}`, email: `v${n}@mail.test`, phone: '', message: 'Hi', status: 'new', spam: false, created_at: iso(n * 100), fields: {} });
const NOTICE_A = id('a0000000', 1), NOTICE_B = id('a0000000', 2);
const world = () => ({
  presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: SITE }],
  presence_agency_members: [{ id: 'm1', agency_id: AGENCY, email: 'owner@studio.test', user_id: ME, role: 'owner', status: 'active', created_at: iso(99999) }],
  presence_agency_clients: links, presence_sites: sites, clients, contacts: [], presence_contacts: [], presence_identity: idents,
  presence_service_links: serviceLinks, presence_projects: projects, presence_project_events: events,
  presence_form_submissions: subs, presence_deals: [{ id: id('d0000000', 1), site_id: SITE, title: 'Deal', stage: 'lead', source_submission_id: id('f0000000', 3), deleted_at: null }],
  presence_support_requests: [{ id: id('5a000000', 1), site_id: SITE, subject: 'Help', status: 'open', priority: 'normal', assigned_to: null, project_id: id('b0000000', 1), requester: 'owner1@client.test', client_id: id('c0000000', 1), deleted_at: null, created_at: iso(300), updated_at: iso(200) }],
  presence_support_messages: [], presence_site_members: [], presence_thread_reads: [], presence_activity_reads: [],
  presence_plan_notices: [
    { id: NOTICE_A, site_id: SITE, client_id: OWNER_CLIENT, kind: 'deal_followup', period: 'p:1', headline: 'Follow up on Deal', body: '', status: 'active', created_at: iso(30) },
    { id: NOTICE_B, site_id: SITE, client_id: OWNER_CLIENT, kind: 'lead_followup', period: 'lead:x', headline: 'An enquiry waits', body: '', status: 'active', created_at: iso(40) },
  ],
  presence_moments: [], presence_publishes: [], presence_infra_plans: [], presence_connection_writes: [], presence_media: [], presence_section_comments: [], presence_item_shares: [],
  presence_settings: [{ site_id: SITE }], presence_invoices: [], presence_entitlements: [],
});

// ── the wave counter: every read waits until nothing else is asked for, then they all answer ──
const inner = globalThis.fetch;
let pending = [], waves = 0, timer = null;
const release = () => { timer = null; const batch = pending; pending = []; if (batch.length) waves++; for (const go of batch) go(); };
globalThis.fetch = (u, init) => new Promise((resolve, reject) => { pending.push(() => inner(u, init).then(resolve, reject)); if (!timer) timer = setTimeout(release, 4); });
let A = null;   // the agency routes, imported below
const wavesOf = async (call) => {
  db.reset(world()); await call();                  // once to load the code (a first call also loads modules)
  A?.forgetKeptNeeds?.();                           // and nothing kept from it: a portfolio gather is shared for 2 s
  db.reset(world()); waves = 0;
  const res = await call();
  const body = await res.json().catch(() => null);
  return { waves, status: res.status, body, reads: db.log.filter((c) => c.method === 'GET').length };
};

const W = await import('../../supabase/functions/presence/routes/workspace.ts');
const C = await import('../../supabase/functions/presence/routes/commercial.ts');
A = await import('../../supabase/functions/presence/agency/routes.ts');
const E = await import('../../supabase/functions/presence/agency/site_enquiries.ts');
const P = await import('../../supabase/functions/presence/routes/project_comms.ts');
const F = await import('../../supabase/functions/presence/lib/inbox_feed.ts');
const principal = { kind: 'client', userId: ME, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const site = sites[0];
const member = { agency_id: AGENCY, member_id: 'm1', email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: SITE };   // privacy-r10: the studio's home on record (APPLY-0610)
const req = (path, method = 'GET', body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'x-dds-user-jwt': 'jwt-owner', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

// ═══ 1. the three reads ═══
{
  const q = await wavesOf(() => C.handleFormInbox(site, {}, req('/forms/inbox')));
  ok('/forms/inbox answers', q.status === 200 && Array.isArray(q.body?.data?.submissions) && q.body.data.submissions.length === 12, JSON.stringify(q.body)?.slice(0, 200));
  ok(`/forms/inbox: two waves (the enquiries with the follow-up settings, then the deals with the customers); it was four (now ${q.waves})`, q.waves <= 2);
  const conv = q.body.data.submissions.find((s) => s.id === id('f0000000', 6));
  ok('/forms/inbox: a converted enquiry with no deal still reads as seen, not In pipeline (C5 kept)', conv && conv.deal_id === null && conv.converted !== true, JSON.stringify(conv));
  const inPipe = q.body.data.submissions.find((s) => s.id === id('f0000000', 3));
  ok('/forms/inbox: the one with a deal still links its deal', inPipe && inPipe.deal_id === id('d0000000', 1));
}
{
  const s = await wavesOf(() => A.handleAgency(req('/agency/site-enquiries'), '/agency/site-enquiries', 'GET', member, principal, {}));
  ok('/agency/site-enquiries answers every client site’s enquiry', s.status === 200 && s.body?.data?.enquiries?.length === 8, JSON.stringify(s.body)?.slice(0, 200));
  ok(`/agency/site-enquiries: four waves at most, not the whole portfolio gather first (it was seven; now ${s.waves})`, s.waves <= 4);
  ok(`/agency/site-enquiries: a dozen reads at most (it was over twenty; now ${s.reads})`, s.reads <= 12);
  ok('/agency/site-enquiries reads none of the gather’s other tables', !db.log.some((c) => /presence_(moments|growth_opportunities|ai_drafts|evidence_runs|monitor_connections|brand_reports)/.test(c.url)));
  // the names: exactly what the gather gives each site
  db.reset(world());
  const g = await A.gather(AGENCY, new Date().toISOString());
  const named = await E.siteNamesLikeGather(g.sites, serviceLinks, (p) => inner(`https://db.test/rest/v1/${p}`, { headers: { apikey: 'svc-key', Authorization: 'Bearer svc-key' } }).then((r) => r.json()));
  const want = Object.fromEntries(Object.entries(g.clientNames));
  ok('the names match the gather’s, site by site (a business name where there is one)', JSON.stringify(named) === JSON.stringify(want), `${JSON.stringify(named)} vs ${JSON.stringify(want)}`);
  const byName = Object.fromEntries(s.body.data.enquiries.map((e) => [e.site_id, e.customer_name]));
  ok('each enquiry names whose site it came in on, as before', byName[id('5ee00000', 1)] === 'Shop 1' && byName[id('5ee00000', 2)] === 'Client record 2', JSON.stringify(byName));
}
{
  // item 126 kept: a site the studio turned off sends none, even when its enquiries are the newest
  const quiet = id('5ee00000', 2);
  db.reset(world());
  const r = await E.readStudioSiteEnquiries(AGENCY, Promise.resolve(new Set([quiet])));
  ok('a site turned off sends none (item 126)', r && r.enquiries.length > 0 && r.enquiries.every((e) => e.site_id !== quiet), JSON.stringify(r)?.slice(0, 200));
}
{
  const f = await wavesOf(() => W.handlePortalFeed('jwt-owner', site, principal, {}));
  ok('/portal/feed answers with its conversations', f.status === 200 && Array.isArray(f.body?.data?.client_messages) && f.body.data.client_messages.length > 0, JSON.stringify(f.body)?.slice(0, 300));
  ok(`/portal/feed: the notices check and the conversations’ three reads run side by side, four waves at most (it was six; now ${f.waves})`, f.waves <= 4);
}

// ═══ 2. a notice is read when it's opened or scrolled past ═══
{
  db.reset(world());
  const d = (await (await W.handlePortalFeed('jwt-owner', site, principal, {})).json()).data;
  const a = (d.notices || []).find((n) => n.id === NOTICE_A);
  ok('a notice nobody has opened is unread', a && a.unread === true, JSON.stringify(d.notices));
  ok('a row the feed adds itself carries no read state', (d.notices || []).filter((n) => !/^[0-9a-f-]{36}$/.test(String(n.id))).every((n) => n.unread === undefined));
  // the Inbox marks the two it saw, in one call
  db.reset({ ...world() });
  const before = db.tables.presence_thread_reads.length;
  const r = await P.handleThreadRead(req('/threads/read', 'POST', { thread_keys: [`notice:${NOTICE_A}`, `notice:${NOTICE_B}`, `notice:${NOTICE_A}`] }), '', site, principal, {});
  const body = await r.json();
  ok('several notices are marked in one call, each once', r.status === 200 && body.data.marked === 2 && db.tables.presence_thread_reads.length === before + 2, JSON.stringify(body));
  ok('…as one write', db.writes('presence_thread_reads').length === 1);
  const d2 = (await (await W.handlePortalFeed('jwt-owner', site, principal, {})).json()).data;
  ok('…and the feed now says both are read', (d2.notices || []).filter((n) => n.id === NOTICE_A || n.id === NOTICE_B).every((n) => n.unread === false), JSON.stringify(d2.notices));
  const bad = await P.handleThreadRead(req('/threads/read', 'POST', { thread_keys: ['notice:a)b'] }), '', site, principal, {});
  ok('a key that isn’t one is refused, and nothing is written', bad.status === 422);
  const tooMany = await P.handleThreadRead(req('/threads/read', 'POST', { thread_keys: Array.from({ length: 51 }, (_, i) => `notice:${id('a0000000', 100 + i)}`) }), '', site, principal, {});
  ok('more than 50 at once is refused', tooMany.status === 422);
}
// the Inbox page itself (no mark on opening, no /notifications read, the marks it sends, the early draw):
// tests/e2e/inbox-speed-206.spec.ts drives it in a browser

// ═══ 3. the bell: a client event is seen once its conversation is opened ═══
{
  const ev = (at, pid) => ({ created_at: at, project_id: pid, detail: { from: 'client' } });
  const base = { notices: [], newEnquiries: 0, proposedPlans: 0, proposedWrites: 0, filesPending: 0, openFeedback: 0, openSupport: 0, clientEvents: [ev(iso(10), 'p1'), ev(iso(20), 'p2')], lastSeenAt: null };
  ok('with no marks, both client events ring the bell', F.studioBellCount(base) === 2);
  ok('an event whose conversation was opened since no longer counts', F.studioBellCount({ ...base, threadMarkAt: (e) => (e.project_id === 'p1' ? iso(5) : null) }) === 1);
  ok('one that came after the conversation was opened still counts', F.studioBellCount({ ...base, threadMarkAt: () => iso(15) }) === 1);
  // the context read (a studio inside a client counts its own bell this way): the conversation's mark is honoured,
  // and nothing more is read when nothing is unseen
  const ctx = async (w) => { db.reset(w); const r = await W.handlePortalContext('jwt-owner', site, principal, {}, 'A client'); return (await r.json()).data; };
  const one = { ...world(), presence_project_events: [events[0]] };
  const n0 = (await ctx(one)).attention_count;
  const opened = { ...one, presence_thread_reads: [{ site_id: SITE, reader: ME, thread_key: `client:${id('c0000000', 1)}`, last_seen_at: iso(1) }] };
  const n1 = (await ctx(opened)).attention_count;
  ok('inside a client, a client’s message rings the bell until its conversation is opened', typeof n0 === 'number' && n1 === n0 - 1, `${n0} then ${n1}`);
  await ctx({ ...world(), presence_project_events: [] });
  ok('the context read is unchanged when nothing is unseen (no thread marks read)', !db.log.some((x) => x.url.includes('presence_thread_reads')));
}

// ═══ 4. the bell's "seen" mark still moves once the Inbox's list has been on screen ═══
// (review of PR 690: with the Inbox's mark-all gone, the mark never moved, so a client's approval, upload or
// survey stayed on the bell, and every page boot read the conversation marks. The Inbox now moves the mark,
// to the moment its list was read, once the list is on screen: tests/e2e/inbox-speed-206.spec.ts.)
{
  db.reset(world());
  const f = await (await W.handlePortalFeed('jwt-owner', site, principal, {})).json();
  const through = f.data?.seen_through;
  ok('the feed says when its list was read', typeof through === 'string' && Date.parse(through) <= Date.now() && Date.parse(through) > Date.now() - 60_000, String(through));
  const seen = () => (db.tables.presence_activity_reads || []).find((x) => x.site_id === SITE && x.reader === ME)?.last_seen_at;
  const mark = async (body) => (await P.handleNotificationsRead(req('/notifications/read', 'POST', body), 'jwt-owner', site, principal, {})).status;
  ok('the Inbox’s mark moves it to that moment', (await mark({ through })) === 200 && seen() === through, String(seen()));
  ok('a list read earlier, in another tab, never takes it back', (await mark({ through: iso(500) })) === 200 && seen() === through, String(seen()));
  await mark({ through: '2099-01-01T00:00:00Z' });
  ok('…and a time ahead of now goes no further than now', Date.parse(seen()) <= Date.now(), String(seen()));
  // a page boot after that look: the client's message (an hour before) is off the bell, with no more reads
  const ctx = async (w) => { db.reset(w); const r = await W.handlePortalContext('jwt-owner', site, principal, {}, 'A client'); return { n: (await r.json()).data.attention_count, marks: db.log.some((x) => x.url.includes('presence_thread_reads')) }; };
  const one = { ...world(), presence_project_events: [events[0]] };
  const unseen = await ctx({ ...one, presence_activity_reads: [{ site_id: SITE, reader: ME, last_seen_at: iso(600) }] });
  const looked = await ctx({ ...one, presence_activity_reads: [{ site_id: SITE, reader: ME, last_seen_at: iso(1) }] });
  ok('a client’s message that came in after the last look rings the bell, and only then are conversation marks read', typeof unseen.n === 'number' && unseen.marks, JSON.stringify(unseen));
  ok('after a look at the Inbox it is off the bell, and a page boot reads nothing more', looked.n === unseen.n - 1 && !looked.marks, JSON.stringify({ unseen, looked }));
}

// ═══ 5. sales item 202 (review of PR 690): the "Didn't land" line counts senders not on file ═══
// one that failed the sender check is most often spam: GET /inbox/held still lists it (didnt_land_202_test)
{
  const held = (reason, n) => ({ id: id('ae000000', n), site_id: SITE, from_email: `x${n}@mail.test`, from_name: '', subject: 'Hello', body: '', reason, verdict: '', external_id: `m${n}`, refs: [], status: 'held', created_at: iso(60) });
  db.reset({ ...world(), presence_inbound_held: [held('unknown_sender', 1), held('unknown_sender', 2), held('sender_auth', 3)] });
  const f = await (await W.handlePortalFeed('jwt-owner', site, principal, {})).json();
  ok('the Inbox’s Didn’t land line counts the two from senders not on file, not the failed sender check', f.data?.held === 2, String(f.data?.held));
}

console.log(`\n════ SALES 206 (Inbox speed, notice marks): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
