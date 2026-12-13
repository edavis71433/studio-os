// ── Sales item 206: how long the Inbox's own reads take, before and after ──────
//   deno run --allow-read --allow-env --allow-net scripts/measure/inbox-reads.mjs [rtt_ms] [runs]
// Drives the real handlers behind the Inbox (GET /portal/feed, GET /forms/inbox and
// GET /agency/site-enquiries) on the in-memory PostgREST the tests use, with every
// database trip held for a fixed time (40 ms by default: a read from the function to the
// database took 15-85 ms at the database alone in production's logs on Dec 12, plus the
// trip there and back). So the time each read takes here is mostly how many trips it
// makes one after another, which is what the change shortens. It counts the trips too.
// Run it on main and on the branch, with the same arguments, and compare.
// It also times GET /portal/context, which every page asks for as it opens, in two states: a client
// wrote since anyone last looked at the Inbox's list, and the list has been looked at since (the bell's
// "seen" mark, presence_activity_reads, moved by the Inbox). Review of PR 690: its first version never
// moved that mark, so every page stayed in the first state.
import { installFakePostgrest } from '../../tests/presence/fake_pgrst.mjs';

const RTT = Number(Deno.args[0] || 40), RUNS = Number(Deno.args[1] || 7);
const ME = 'aaaaaaaa-0000-4000-8000-000000000001', MATE = 'aaaaaaaa-0000-4000-8000-000000000002';
const AGENCY = 'cccccccc-0000-4000-8000-000000000001';
const SITE = '11111111-1111-4111-8111-111111111111', OWNER_CLIENT = 'c0000000-0000-4000-8000-000000000000';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: ME, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': SITE } });

// ── a studio like production's: six client sites, a hundred enquiries, a dozen deals ──
const hex = (n, w = 12) => n.toString(16).padStart(w, '0');
const id = (p, n) => `${p}-0000-4000-8000-${hex(n)}`;
const iso = (minsAgo) => new Date(Date.parse('2026-12-12T22:00:00Z') - minsAgo * 60_000).toISOString();
const clients = [{ id: OWNER_CLIENT, name: 'Bright Studio', email: 'owner@studio.test', contact_email: null, contact_id: null }];
const sites = [{ id: SITE, client_id: OWNER_CLIENT, status: 'live', edition: 'presence', last_change_at: iso(30) }];
const links = [], serviceLinks = [], projects = [], events = [];
for (let i = 1; i <= 6; i++) {
  const cs = id('5ee00000', i), cc = id('c0000000', i), pj = id('b0000000', i);
  clients.push({ id: cc, name: `Client business ${i}`, email: `owner${i}@client.test`, contact_email: null, contact_id: null });
  sites.push({ id: cs, client_id: cc, status: 'live', edition: 'presence', last_change_at: iso(500 + i) });
  links.push({ site_id: cs, agency_id: AGENCY, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: iso(90000), portal_only: false });
  serviceLinks.push({ agency_site_id: SITE, customer_site_id: cs, customer_client_id: cc, project_id: pj, status: 'active', created_at: iso(90000) });
  projects.push({ id: pj, site_id: SITE, name: `Website for client ${i}`, client_id: cc, status: 'active', client_visible: true, deleted_at: null });
  for (let k = 0; k < 5; k++) events.push({ id: id('e0000000', i * 10 + k), site_id: SITE, project_id: pj, kind: 'message', detail: { from: k % 2 ? 'studio' : 'client' }, client_visible: true, created_at: iso(i * 60 + k * 7) });
}
const subs = [];
for (let n = 1; n <= 60; n++) subs.push({ id: id('f0000000', n), site_id: SITE, form_kind: n % 3 ? 'contact' : 'quote', name: `Person ${n}`, email: `p${n}@mail.test`, phone: '', message: 'Hello, I would like a quote for a new website. '.repeat(3), source_page: '/', status: n < 8 ? 'new' : n % 5 ? 'read' : 'converted', spam: false, created_at: iso(n * 90), fields: { __studio_replies: n % 4 ? [] : [{ body: 'Thanks!', at: iso(n * 80) }] } });
for (let n = 1; n <= 40; n++) subs.push({ id: id('f1000000', n), site_id: id('5ee00000', 1 + (n % 6)), form_kind: 'contact', name: `Visitor ${n}`, email: `v${n}@mail.test`, phone: '', message: 'Do you have time next week?', source_page: '/', status: n < 10 ? 'new' : 'read', spam: false, created_at: iso(n * 120), fields: {} });
const deals = [];
for (let n = 1; n <= 12; n++) deals.push({ id: id('d0000000', n), site_id: SITE, title: `Deal ${n}`, stage: 'proposal', contact_id: null, converted_client_id: null, source_submission_id: n <= 6 ? id('f0000000', n * 5) : null, assigned_to: n % 2 ? ME : MATE, deleted_at: null, updated_at: iso(n * 30), created_at: iso(n * 300) });
const support = [];
for (let n = 1; n <= 8; n++) support.push({ id: id('5a000000', n), site_id: SITE, subject: `Request ${n}`, status: n < 6 ? 'open' : 'in_progress', priority: 'normal', assigned_to: null, project_id: n % 2 ? id('b0000000', 1 + (n % 6)) : null, requester: `owner${1 + (n % 6)}@client.test`, client_id: id('c0000000', 1 + (n % 6)), deleted_at: null, created_at: iso(n * 200), updated_at: iso(n * 50) });
const supMsgs = support.flatMap((s, i) => [0, 1, 2].map((k) => ({ id: id('5b000000', i * 10 + k), site_id: SITE, request_id: s.id, author_kind: k % 2 ? 'studio' : 'client', body: 'Thanks', deleted_at: null, created_at: iso(i * 40 + k) })));
const notices = [];
for (let n = 1; n <= 20; n++) notices.push({ id: id('a0000000', n), site_id: SITE, client_id: OWNER_CLIENT, kind: ['invoice_paid', 'deal_followup', 'lead_followup', 'deal_signed'][n % 4], period: n % 4 === 0 ? `paid:${id('1a000000', n)}` : `p:${n}`, headline: `Notice ${n}`, body: '', status: 'active', created_at: iso(n * 70) });

const world = {
  presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} }],
  presence_agency_members: [
    { id: 'm1', agency_id: AGENCY, email: 'owner@studio.test', user_id: ME, role: 'owner', status: 'active', created_at: iso(99999) },
    { id: 'm2', agency_id: AGENCY, email: 'alex@studio.test', user_id: MATE, role: 'account_manager', status: 'active', created_at: iso(99998) },
  ],
  presence_agency_clients: links, presence_sites: sites, clients, contacts: [], presence_contacts: [],
  presence_service_links: serviceLinks, presence_projects: projects, presence_project_events: events,
  presence_form_submissions: subs, presence_deals: deals, presence_support_requests: support, presence_support_messages: supMsgs,
  presence_plan_notices: notices, presence_site_members: [], presence_thread_reads: [], presence_activity_reads: [],
  presence_moments: [], presence_publishes: [], presence_infra_plans: [], presence_connection_writes: [], presence_media: [],
  presence_section_comments: [], presence_item_shares: [], presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }],
  presence_settings: [{ site_id: SITE }], presence_invoices: [], presence_entitlements: [],
};

// every database trip waits RTT ms; the trips that overlap are counted once on the clock
const inner = globalThis.fetch;
let trips = 0;
globalThis.fetch = async (u, init) => { trips++; await new Promise((r) => setTimeout(r, RTT)); return inner(u, init); };

const W = await import('../../supabase/functions/presence/routes/workspace.ts');
const C = await import('../../supabase/functions/presence/routes/commercial.ts');
const A = await import('../../supabase/functions/presence/agency/routes.ts');
const principal = { kind: 'client', userId: ME, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 'measure' };
const site = sites[0];
const member = { agency_id: AGENCY, member_id: 'm1', email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const req = (path) => new Request(`https://fn.test/functions/v1/presence${path}`, { headers: { 'x-dds-user-jwt': 'jwt-owner' } });
const READS = {
  '/portal/feed': () => W.handlePortalFeed('jwt-owner', site, principal, {}),
  '/forms/inbox': () => C.handleFormInbox(site, {}, req('/forms/inbox')),
  '/agency/site-enquiries': () => A.handleAgency(req('/agency/site-enquiries'), '/agency/site-enquiries', 'GET', member, principal, {}),
};

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
console.log(`Each database trip held ${RTT} ms; ${RUNS} runs each after one warm-up (the first run also loads the code).`);
const out = {};
for (const [path, call] of Object.entries(READS)) {
  db.reset(world);
  const times = [];
  let first = 0, tripsEach = 0;
  for (let i = 0; i <= RUNS; i++) {
    db.reset(world); A.forgetKeptNeeds?.();
    trips = 0;
    const t0 = performance.now();
    const res = await call();
    const ms = performance.now() - t0;
    if (res.status !== 200) { console.log(`${path} answered ${res.status}: ${(await res.text()).slice(0, 200)}`); Deno.exit(1); }
    await res.arrayBuffer();
    if (i === 0) first = ms; else times.push(ms);
    tripsEach = trips;
  }
  out[path] = { median_ms: Math.round(median(times)), first_ms: Math.round(first), trips: tripsEach, waits: +(median(times) / RTT).toFixed(1) };
  console.log(`${path.padEnd(24)} ${String(out[path].median_ms).padStart(5)} ms (first ${out[path].first_ms} ms) · ${String(tripsEach).padStart(3)} database trips · about ${out[path].waits} trips' time`);
}
// every page's GET /portal/context, before and after a look at the Inbox (the clients' messages above are 1 to 7 hours old)
const ctxWorld = (seenAt) => ({ ...world, presence_activity_reads: [{ site_id: SITE, reader: ME, last_seen_at: seenAt }] });
for (const [label, seenAt] of [['/portal/context, not looked since', iso(600)], ['/portal/context, looked since', iso(1)]]) {
  const times = [];
  let first = 0, tripsEach = 0;
  for (let i = 0; i <= RUNS; i++) {
    db.reset(ctxWorld(seenAt));
    trips = 0;
    const t0 = performance.now();
    const res = await W.handlePortalContext('jwt-owner', site, principal, {});
    const ms = performance.now() - t0;
    if (res.status !== 200) { console.log(`${label} answered ${res.status}`); Deno.exit(1); }
    await res.arrayBuffer();
    if (i === 0) first = ms; else times.push(ms);
    tripsEach = trips;
  }
  out[label] = { median_ms: Math.round(median(times)), first_ms: Math.round(first), trips: tripsEach, waits: +(median(times) / RTT).toFixed(1) };
  console.log(`${label.padEnd(34)} ${String(out[label].median_ms).padStart(5)} ms (first ${out[label].first_ms} ms) · ${String(tripsEach).padStart(3)} database trips · about ${out[label].waits} trips' time`);
}
console.log(JSON.stringify(out));
