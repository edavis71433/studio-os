// ── Builder item 534: a client who is leaving, said goodbye to in order ────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/client_leaving_534_test.mjs
//
// Whole-product check of Nov 29 2026, gap 7: Move to trash took a leaving client's website
// offline at once; four clean-ups could delete the hosting under a domain that still pointed at
// it (a stranger could then take the domain); and the hand-over pack was drawn from the draft.
//   1  the rules, pure: where a name points, the last day, the watch's steps, the card's words
//   2  the guard: hosting is held while either name points here, or a lookup fails
//   3  the clean-ups: the Trash and an account deletion keep the hosting and try again; the
//      lapsed wind-down and the operator's delete ask the guard first
//   4  Client is leaving: the day, the client's email with their pack, staying after all
//   5  the daily watch: the domain moved, the day came, the domain still points here, each once
//   6  the hand-over pack is the live website, and says so
// The database is fake_pgrst; DNS, the host and email are answered here; the clock is pinned.
// Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-11-30T12:00:00.000Z';
let restoreClock = pinClock(NOW);
const moveClock = (iso) => { restoreClock(); restoreClock = pinClock(iso); };
Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('DEPLOY_POLL_MS', '-1');
Deno.env.delete('OPS_ALERT_EMAIL');
Deno.env.set('STRIPE_SECRET', 'sk_test_example');   // 7: a plan's Stripe collection paused and resumed (answered below)
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const db = installFakePostgrest({ strict: { presence_entitlements: { uuid: ['actor'] } } });   // actor is a uuid on production
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const eq = (n, got, want) => { const g = JSON.stringify(got), x = JSON.stringify(want); ok(n, g === x, `got ${g}, want ${x}`); };
const plain = (s) => !/[—–]/.test(s);
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

// ── the outside world: DNS answers, the host, email ──
let dns = {};                 // name → { A: [...], CNAME: [...] } or 'fail'
const LB = '75.2.60.5', ELSEWHERE = '203.0.113.9';
const deleted = [], sent = [], stripeCalls = [];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'dns.google') {
    const name = u.searchParams.get('name'), type = u.searchParams.get('type');
    if (name === 'apex-loadbalancer.netlify.com') return json({ Status: 0, Answer: [{ data: LB }] });
    const rec = dns[name];
    if (rec === 'fail') return new Response('', { status: 502 });
    return json({ Status: rec ? 0 : 3, Answer: ((rec && rec[type]) || []).map((d) => ({ data: d + (type === 'CNAME' ? '.' : '') })) });
  }
  if (u.hostname === 'api.netlify.com') {
    const m = /^\/api\/v1\/sites\/([^/]+)$/.exec(u.pathname);
    if (m && (init.method || 'GET').toUpperCase() === 'DELETE') { deleted.push(m[1]); return new Response(null, { status: 204 }); }
    if (m) return json({ id: m[1], name: `presence-${m[1]}`, default_domain: `presence-${m[1]}.netlify.app` });
    return json({}, 404);
  }
  // the business's files in storage: an empty folder, so the erase step has nothing to remove
  if (u.pathname.includes('/storage/v1/object/list/')) return json([]);
  if (u.pathname.includes('/storage/v1/object/')) return json([]);
  if (u.hostname === 'api.stripe.com') { stripeCalls.push({ path: u.pathname, body: String(init.body || '') }); return json({ id: 'sub_x', object: 'subscription' }); }
  if (u.hostname === 'api.resend.com') { let b = null; try { b = JSON.parse(String(init.body || '')); } catch { /* */ } sent.push({ to: Array.isArray(b?.to) ? b.to[0] : b?.to, subject: String(b?.subject || ''), html: String(b?.html || '') }); return json({ id: 're_' + sent.length }); }
  return pg(url, init);
};

const P = '../../supabase/functions/presence';
const G = await import(`${P}/lib/hosting_guard.ts`);
const L = await import(`${P}/lib/client_leaving.ts`);
const { websiteFrom } = await import(`${P}/lib/handover_pack.ts`);
const { runSiteTrashPurge } = await import(`${P}/ops/site_trash.ts`);
const { runDeletionSweep } = await import(`${P}/commerce/deletion.ts`);
const { runLeavingWatch } = await import(`${P}/ops/client_leaving.ts`);
const { leavingRoute } = await import(`${P}/agency/client_leaving.ts`);
const { windDownHosting, lifecycleEventsFor } = await import(`${P}/commerce/lifecycle.ts`);
const { trashClientSite, restoreClientSite } = await import(`${P}/agency/sites.ts`);
const { applyEntitlementPatch } = await import(`${P}/commerce/entitlement_sync.ts`);
const { summarizeHealthCenter } = await import(`${P}/lib/health_center.ts`);
const { handleAdmin } = await import(`${P}/routes/admin.ts`);

// ═══ 1. the rules ═══
{
  const ips = new Set([LB]);
  eq('1: a name points here by a CNAME to our own host address, or an A record to the host', [
    G.namePointsHere(['presence-a.netlify.app'], [], 'presence-a.netlify.app', ips), G.namePointsHere([], [LB], 'presence-a.netlify.app', ips),
    G.namePointsHere(['newhost.example'], [], 'presence-a.netlify.app', ips), G.namePointsHere(['their-own.netlify.app'], [], 'presence-a.netlify.app', ips),
    G.namePointsHere(['their-own.netlify.app'], [], null, ips), G.namePointsHere([], [ELSEWHERE], 'presence-a.netlify.app', ips)],
    ['yes', 'yes', 'no', 'no', 'unknown', 'no']);
  const today = '2026-11-30';
  eq('1: the last day: a real day, from today, within a year', [L.leavingDateProblem('2026-12-30', today), L.leavingDateProblem('2026-11-29', today), L.leavingDateProblem('soon', today), L.leavingDateProblem('2028-01-01', today)],
    [null, 'Pick a day from today on.', 'Pick the last day their website stays up here.', 'Pick a day within a year.']);
  const step = (o) => L.leavingStep({ until: '2026-12-30', today, held: true, hasDomain: true, told: {}, ...o });
  eq('1: the watch says each thing once: moved, the day with nothing pointing, the day with the domain still here', [
    step({}), step({ held: false }), step({ held: false, told: { moved_at: 'x' } }), step({ today: '2026-12-30', held: false }), step({ today: '2026-12-31', held: false, told: { due_at: 'x' } }),
    step({ today: '2026-12-30' }), step({ today: '2027-01-02', told: { held_at: 'x' } }), step({ today: '2027-01-05', held: false, told: { held_at: 'x' } }), step({ hasDomain: false, held: false })],
    [null, 'moved', null, 'due', null, 'held', null, 'due', null]);
  const chip = (o) => L.leavingChip({ until: '2026-12-30', today, held: null, hasDomain: true, told: {}, ...o });
  eq('1: the card says where it stands', [chip({}).words, chip({ told: { moved_at: 'x' } }).words, chip({ today: '2026-12-30', told: { held_at: '2026-12-30T00:00:00Z' } }).words,
    chip({ today: '2027-01-05', told: { held_at: '2026-12-30T00:00:00Z', due_at: '2027-01-05T00:00:00Z' } }).words, chip({ today: '2026-12-31', hasDomain: false }).tone],
    ['Leaving: stays up until Dec 30', 'Leaving: their domain has moved, stays up until Dec 30', 'Leaving: Dec 30 has passed, their domain still points here', 'Leaving: Dec 30 has come and nothing points here. Move it to the Trash', 'due']);
  const mail = L.leavingEmail({ first: 'Sam', studio: 'Sample Studio', until: '2026-12-30', domain: 'oldbakery.example', portal: 'https://app.example/portal.html' });
  ok('1: the client’s email: the day, the pack drawn from the live site, and their domain', /stays up until Dec 30/.test(mail.subject) && /Wednesday, December 30/.test(mail.html) && /as it is live now/.test(mail.html) && /oldbakery\.example/.test(mail.html) && /never goes dark/.test(mail.html) && plain(mail.subject + mail.html));
  ok('1: the studio’s three emails, in plain words', ['moved', 'due', 'held'].every((s) => { const m = L.leavingStudioEmail(s, { client: 'Sample Bakery', until: '2026-12-30', domain: 'oldbakery.example' }); return m.subject.startsWith('Sample Bakery') && plain(m.subject + m.html); })
    && /taken over by a stranger/.test(L.leavingStudioEmail('held', { client: 'X', until: '2026-12-30', domain: 'x.example' }).html));
  eq('1: the pack says which website it holds', [websiteFrom({ from: 'live', live_at: '2026-11-20T10:00:00Z', unpublished: 0 }), websiteFrom({ from: 'live', live_at: '2026-11-20T10:00:00Z', unpublished: 2 }), websiteFrom({ from: 'draft' })],
    ['This is your website as it was live on 2026-11-20.', 'This is your website as it was live on 2026-11-20. 2 changes made after that weren’t published, so they aren’t in this pack.', 'It was never published, so this is the website as it was being written.']);
}

// ═══ 2. the guard ═══
{
  const site = { custom_domain: 'oldbakery.example', netlify_site_id: 'nfA' };
  dns = { 'oldbakery.example': { A: [LB] }, 'www.oldbakery.example': { CNAME: ['presence-nfA.netlify.app'] } };
  let h = await G.domainStillPointsHere(site);
  ok('2: both names point here: held', h.held && h.why === 'points' && h.names.length === 2, JSON.stringify(h));
  dns = { 'oldbakery.example': { A: [ELSEWHERE] }, 'www.oldbakery.example': { CNAME: ['newhost.example'] } };
  h = await G.domainStillPointsHere(site);
  ok('2: both names point to the new host: the hosting may go', !h.held && h.why === null, JSON.stringify(h));
  dns = { 'oldbakery.example': { A: [ELSEWHERE] }, 'www.oldbakery.example': 'fail' };
  h = await G.domainStillPointsHere(site);
  ok('2: a lookup that fails holds: never deleted on a guess', h.held && h.why === 'unknown' && /never removed on a guess/.test(G.heldWords(h)));
  ok('2: no domain of its own: nothing points at it but its built-in address', !(await G.domainStillPointsHere({ custom_domain: null, netlify_site_id: 'nfA' })).held);
  dns = {};
  ok('2: the daily check saw our page there (a domain behind a proxy): held', (await G.domainStillPointsHere({ ...site, domain_serving: 'latest' })).held);
}

// ═══ 3. the clean-ups ═══
const AG = uuid('a'), STUDIO = uuid('1'), SITE = uuid('2'), CLIENT = uuid('3'), STUDIO_CLIENT = uuid('4');
{
  // the Trash, 90 days on: a site nobody owns, whose domain still points here
  const world = () => ({
    presence_agency_clients: [{ site_id: SITE, agency_id: AG, status: 'trashed', trashed_at: '2026-08-01T00:00:00Z', trashed_was_live: true }],
    presence_sites: [{ id: SITE, client_id: CLIENT, netlify_site_id: 'nfA', status: 'live', custom_domain: 'oldbakery.example', domain_serving: null }],
    clients: [{ id: CLIENT, name: 'Sample Bakery', email: '', contact_email: '', contact_id: null }],
  });
  db.reset(world()); deleted.length = 0;
  dns = { 'oldbakery.example': { A: [LB] } };
  let r = await quiet(() => runSiteTrashPurge(10));
  ok('3: the Trash keeps hosting under a domain that still points at it, and tries again tomorrow', r.held === 1 && r.deleted === 0 && r.failed === 0 && !deleted.length && db.tables.presence_agency_clients[0].status === 'trashed', JSON.stringify(r));
  dns = { 'oldbakery.example': { A: [ELSEWHERE] }, 'www.oldbakery.example': { A: [ELSEWHERE] } };
  r = await quiet(() => runSiteTrashPurge(10));
  ok('3: …once the domain has moved, the hosting goes', r.deleted === 1 && deleted.includes('nfA') && db.tables.presence_sites[0].netlify_site_id === null, JSON.stringify(r));

  // an account deletion: everything else goes, the hosting waits, and it isn't a failure
  db.reset({
    presence_account_deletions: [{ id: uuid('5'), client_id: CLIENT, site_id: SITE, status: 'pending', scheduled_for: '2026-11-01T00:00:00Z', attempts: 0 }],
    presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', stripe_subscription_id: null }],
    clients: [{ id: CLIENT, name: 'Sample Bakery', email: 'owner@bakery.test', contact_email: null }],
    presence_sites: [{ id: SITE, client_id: CLIENT, netlify_site_id: 'nfA', status: 'live', custom_domain: 'oldbakery.example', domain_serving: null }],
  });
  deleted.length = 0; dns = { 'oldbakery.example': { A: [LB] } };
  const d = await quiet(() => runDeletionSweep(5));
  const req0 = db.tables.presence_account_deletions[0], s0 = db.tables.presence_sites[0];
  ok('3: an account deletion keeps the hosting while the domain points here: held, not failed', d.held === 1 && d.failed === 0 && d.completed === 0 && !deleted.length, JSON.stringify(d));
  ok('3: …the site waits with its hosting and domain, marked deleting', s0.status === 'deleting' && s0.netlify_site_id === 'nfA' && s0.custom_domain === 'oldbakery.example');
  ok('3: …the rest is done (the account is anonymised) and the request is looked at again tomorrow', db.tables.clients[0].status === 'deleted' && req0.status === 'pending' && req0.scheduled_for > NOW && /hosting kept/.test(req0.error), JSON.stringify(req0));

  // the lapsed wind-down's hosting step keeps the hosting while the domain points here, and lets it go once it moved
  const lapsedSite = { id: SITE, netlify_site_id: 'nfA', custom_domain: 'oldbakery.example', domain_serving: null };
  deleted.length = 0; dns = { 'oldbakery.example': { A: [LB] } };
  const w1 = await quiet(() => windDownHosting(lapsedSite));
  dns = { 'oldbakery.example': { A: [ELSEWHERE] }, 'www.oldbakery.example': { A: [ELSEWHERE] } };
  const w2 = await quiet(() => windDownHosting(lapsedSite));
  ok('3: a lapsed account’s wind-down keeps the hosting while the domain points here, and lets it go once it moved', w1 === 'held' && w2 === 'gone' && deleted.length === 1 && deleted[0] === 'nfA', JSON.stringify([w1, w2, deleted]));
  ok('3: …a site with no domain of its own just comes down', (await quiet(() => windDownHosting({ id: SITE, netlify_site_id: 'nfB', custom_domain: null }))) === 'gone' && deleted.includes('nfB'));

  // the operator's "deleting" is refused while the domain points here, with the reason
  db.reset({ presence_sites: [{ id: SITE, client_id: CLIENT, netlify_site_id: 'nfA', status: 'archived', custom_domain: 'oldbakery.example', domain_serving: null }] });
  deleted.length = 0; dns = { 'oldbakery.example': { A: [LB] } };
  const opReq = new Request(`https://fn.test/admin/sites/${SITE}/lifecycle`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: 'deleting' }) });
  const op = await quiet(() => handleAdmin(opReq, `/admin/sites/${SITE}/lifecycle`, 'POST', { kind: 'system', userId: null, tenantId: null, role: 'operator', email: 'ops', jwt: null, requestId: 't' }, {}));
  const ob = await op.json();
  ok('3: the operator’s "deleting" is refused while the domain points here, and says why', op.status === 409 && ob.error === 'domain_points_here' && /still points here/.test(ob.message) && !deleted.length && db.tables.presence_sites[0].status === 'archived', JSON.stringify(ob));
}

// ═══ 4. Client is leaving ═══
const member = { agency_id: AG, member_id: uuid('6'), email: 'studio@studio.test', role: 'owner', agency_name: 'Sample Studio' };
const principal = { kind: 'staff', userId: uuid('7'), email: 'studio@studio.test', jwt: 'x', requestId: 't' };
const req = (method, body) => new Request('https://fn.test/x', { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const leavingWorld = () => ({
  presence_agency_clients: [{ site_id: SITE, agency_id: AG, status: 'active' }],
  presence_sites: [{ id: SITE, client_id: CLIENT, netlify_site_id: 'nfA', status: 'live', custom_domain: 'oldbakery.example', domain_serving: null }, { id: STUDIO, client_id: STUDIO_CLIENT }],
  clients: [{ id: CLIENT, name: 'Sam Rivera', email: 'sam@bakery.test', contact_email: null }],
  presence_agencies: [{ id: AG, name: 'Sample Studio' }],
  presence_identity: [{ site_id: STUDIO, business_name: 'Sample Studio', email: 'studio@studio.test' }, { site_id: SITE, business_name: 'Sample Bakery' }],   // item 972: with the business known, "Sam Rivera" is the person to greet
  presence_service_links: [{ customer_site_id: SITE, agency_site_id: STUDIO, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
});
{
  db.reset(leavingWorld()); sent.length = 0;
  let r = await quiet(() => leavingRoute(req('POST', { until: '2026-11-29' }), 'POST', SITE, member, principal, { id: STUDIO }, {}, NOW));
  let b = await r.json();
  ok('4: a day in the past is refused with a sentence', r.status === 422 && b.message === 'Pick a day from today on.');
  r = await quiet(() => leavingRoute(req('POST', { until: '2026-12-30' }), 'POST', SITE, member, principal, { id: STUDIO }, {}, NOW));
  b = await r.json();
  const row = db.tables.presence_agency_clients[0];
  ok('4: the day is kept, with who and since when', r.status === 200 && row.leaving_until === '2026-12-30' && row.leaving_since === NOW && row.leaving_by === 'studio@studio.test', JSON.stringify(b));
  const m = sent.find((x) => x.to === 'sam@bakery.test');
  ok('4: the client is emailed: their website stays up until the day, and their pack is ready', b.data.pack_sent === true && !!m && /stays up until Dec 30/.test(m.subject) && /Download your hand-over pack/.test(m.html) && /Hi Sam,/.test(m.html), JSON.stringify(sent.map((x) => [x.to, x.subject])));
  ok('4: …and nothing goes offline or into the Trash', db.tables.presence_agency_clients[0].status === 'active' && !(db.tables.presence_sites[0].offline_at));
  r = await quiet(() => leavingRoute(req('DELETE'), 'DELETE', SITE, member, principal, { id: STUDIO }, {}, NOW));
  ok('4: they’re staying after all: the day is cleared', r.status === 200 && db.tables.presence_agency_clients[0].leaving_until === null);
  // before migration 0336: the columns aren't there
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (/leaving_/.test(decodeURIComponent(String(url))) ? json({ code: '42703', message: 'column does not exist' }, 400) : real(url, init));
  r = await quiet(() => leavingRoute(req('POST', { until: '2026-12-30' }), 'POST', SITE, member, principal, { id: STUDIO }, {}, NOW));
  globalThis.fetch = real;
  ok('4: before migration 0336 it says it needs a database step', r.status === 503);
}

// ═══ 5. the daily watch ═══
{
  db.reset(leavingWorld()); sent.length = 0;
  db.tables.presence_agency_clients[0] = { ...db.tables.presence_agency_clients[0], leaving_until: '2026-12-30', leaving_since: NOW, leaving_told: {} };
  const studioMails = () => sent.filter((x) => x.to === 'studio@studio.test');
  dns = { 'oldbakery.example': { A: [LB] } };
  let r = await quiet(() => runLeavingWatch(NOW));
  ok('5: the domain still points here before the day: nothing to say', r.looked === 1 && studioMails().length === 0, JSON.stringify(r));
  dns = { 'oldbakery.example': { A: [ELSEWHERE] }, 'www.oldbakery.example': { A: [ELSEWHERE] } };
  r = await quiet(() => runLeavingWatch(NOW));
  ok('5: within a day it doesn’t look again', r.looked === 0);
  moveClock('2026-12-02T12:00:00.000Z');
  r = await quiet(() => runLeavingWatch(new Date().toISOString()));
  ok('5: the domain has moved: the studio hears once', studioMails().length === 1 && /has moved to its new host/.test(studioMails()[0].subject), JSON.stringify(sent.map((x) => x.subject)));
  moveClock('2026-12-03T12:00:00.000Z');
  await quiet(() => runLeavingWatch(new Date().toISOString()));
  ok('5: …and not again the next day', studioMails().length === 1);
  moveClock('2026-12-30T13:00:00.000Z');
  await quiet(() => runLeavingWatch(new Date().toISOString()));
  ok('5: the day comes and nothing points here: move it to the Trash, said once', studioMails().length === 2 && /last day is here, and nothing points/.test(studioMails()[1].subject) && !!db.tables.presence_agency_clients[0].leaving_told.due_at);
  // another client whose domain still points here on the day
  db.reset(leavingWorld()); sent.length = 0;
  db.tables.presence_agency_clients[0] = { ...db.tables.presence_agency_clients[0], leaving_until: '2026-12-30', leaving_told: {} };
  dns = { 'oldbakery.example': { A: [LB] } };
  await quiet(() => runLeavingWatch(new Date().toISOString()));
  ok('5: the day has passed but the domain still points here: it stays up, said once', studioMails().length === 1 && /still points here/.test(studioMails()[0].subject) && /taken over by a stranger/.test(studioMails()[0].html));
  moveClock(NOW);
  // before migration 0336
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (/leaving_/.test(decodeURIComponent(String(url))) ? json({ code: '42703' }, 400) : real(url, init));
  r = await quiet(() => runLeavingWatch(NOW));
  globalThis.fetch = real;
  ok('5: before migration 0336 the watch does nothing', r.skipped_unmigrated === true);
}

// ═══ 6. the hand-over pack is the live website ═══
{
  const { buildSnapshot } = await import(`${P}/lib/serializer.ts`);
  const { getTemplate } = await import(`${P}/lib/render.ts`);
  const t = getTemplate('business-classic', '1.0.0');
  const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => ({ day: d, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
  const rowsFor = (story) => ({
    presence_identity: [{ business_name: 'Sample Bakery', description: story, phone: '555-0100', email: 'owner@bakery.test' }],
    presence_locations: [{ address_line1: '1 Main St', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', timezone: 'America/Los_Angeles', hours }],
    presence_offerings: [{ id: 'o1', name: 'Sourdough', category: 'Bread', sort_order: 1 }], presence_testimonials: [], presence_faqs: [], presence_posts: [],
    presence_media: [], presence_redirects: [], presence_settings: [{}], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [],
  });
  const live = buildSnapshot(rowsFor('LIVE WORDS: baked every morning since 1998.'), t.manifest, { templateSlug: 'business-classic', templateVersion: '1.0.0', now: '2026-11-20T10:00:00Z' }).snapshot;
  const site = { id: SITE, client_id: CLIENT, template_slug: 'business-classic', template_version: '1.0.0', status: 'live', netlify_site_id: 'nfA', custom_domain: null, last_published_at: '2026-11-20T10:00:00Z' };
  const world = { ...rowsFor('DRAFT WORDS: half-finished new story.'), presence_identity: [{ site_id: SITE, business_name: 'Sample Bakery', description: 'DRAFT WORDS: half-finished new story.', phone: '555-0100', email: 'owner@bakery.test' }],
    presence_publishes: [{ id: uuid('8'), site_id: SITE, status: 'live', snapshot_id: uuid('9'), created_at: '2026-11-20T10:00:00Z', completed_at: '2026-11-20T10:01:00Z' }],
    presence_snapshots: [{ id: uuid('9'), site_id: SITE, ...live, media_manifest: [] }],
    presence_change_events: [{ id: uuid('c'), site_id: SITE, entity_type: 'identity', action: 'update', created_at: '2026-11-25T10:00:00Z' }, { id: uuid('d'), site_id: SITE, entity_type: 'offering', action: 'create', created_at: '2026-11-26T10:00:00Z' }],
    clients: [{ id: CLIENT, name: 'Sam Rivera', email: 'sam@bakery.test' }], presence_sites: [site] };
  for (const k of Object.keys(world)) if (Array.isArray(world[k]) && k.startsWith('presence_') && !['presence_publishes', 'presence_snapshots', 'presence_change_events', 'presence_sites', 'presence_identity'].includes(k)) world[k] = world[k].map((r) => ({ site_id: SITE, ...r }));
  db.reset(world);
  const { handleHandoverPack } = await import(`${P}/routes/handover_pack.ts`);
  const res = await quiet(() => handleHandoverPack(new Request('https://fn.test/handover/pack'), site, { kind: 'staff', userId: uuid('7'), email: 'studio@studio.test', jwt: 'x', requestId: 't', scope: { site_id: SITE, name: 'Sample Bakery' } }, {}));
  const zip = new TextDecoder('utf-8').decode(new Uint8Array(await res.arrayBuffer()));
  ok('6: the pack’s website is the live one, not the draft', res.status === 200 && zip.includes('LIVE WORDS: baked every morning since 1998.') && !zip.includes('DRAFT WORDS: half-finished new story.'), String(res.status));
  ok('6: its start page says the live day, and that 2 later changes weren’t published', zip.includes('This is your website as it was live on 2026-11-20. 2 changes made after that weren&#39;t published') || zip.includes('This is your website as it was live on 2026-11-20. 2 changes made after that weren’t published'));
  // one lost read put the draft in the pack in the live website's place, and said it was never published
  for (const table of ['presence_publishes', 'presence_snapshots', 'presence_change_events']) {
    db.failMethod.set(table, 'GET');
    const lost = await quiet(() => handleHandoverPack(new Request('https://fn.test/handover/pack'), site, { kind: 'staff', userId: uuid('7'), email: 'studio@studio.test', jwt: 'x', requestId: 't', scope: { site_id: SITE, name: 'Sample Bakery' } }, {}));
    db.failMethod.delete(table);
    ok(`6: ${table} unreadable: nothing is built and it says so, never the draft in its place`, lost.status === 502 && /nothing was downloaded/.test((await lost.json()).message), String(lost.status));
  }
}

// ═══ 7. a site in the Trash pauses its plan; Restore brings it back (the parent's live check, Nov 30) ═══
{
  const OTHER = uuid('e');
  const planWorld = (more = {}) => ({
    presence_agency_clients: [{ site_id: SITE, agency_id: AG, status: 'active' }],
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'ready', edition: 'presence', last_published_at: null, netlify_site_id: null, custom_domain: null, template_slug: 'business-classic', template_version: '1.0.0' }],
    presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', note: '', actor: null, stripe_subscription_id: 'sub_123' }],
    clients: [{ id: CLIENT, name: 'Sample Bakery', email: '', contact_email: '', contact_id: null }],
    ...more,
  });
  const ent = () => db.tables.presence_entitlements[0];
  const m7 = { ...member, client_limit: 25 };
  db.reset(planWorld()); stripeCalls.length = 0;
  let r = await quiet(() => trashClientSite(SITE, m7, principal, { id: STUDIO }));
  ok('7: Move to trash pauses the client’s plan, marked as the Trash’s pause', r.ok && r.data.plan_paused === true && ent().status === 'paused' && ent().note === 'site-in-trash' && ent().actor === null, JSON.stringify([r, ent()]));
  ok('7: …and its Stripe collection, so no invoice is charged while it is there', r.data.billing === 'paused' && stripeCalls.length === 1 && stripeCalls[0].path === '/v1/subscriptions/sub_123' && decodeURIComponent(stripeCalls[0].body).includes('pause_collection[behavior]=void'), JSON.stringify(stripeCalls));
  r = await quiet(() => restoreClientSite(SITE, m7, principal, { id: STUDIO }));
  ok('7: Restore resumes the plan and its collection', r.ok && r.data.plan_resumed === true && ent().status === 'active' && ent().note === '' && stripeCalls.length === 2 && /pause_collection=(&|$)/.test(decodeURIComponent(stripeCalls[1].body)), JSON.stringify([r, ent(), stripeCalls]));

  db.reset(planWorld({ presence_sites: [...planWorld().presence_sites, { id: OTHER, client_id: CLIENT, status: 'live', edition: 'presence' }], presence_agency_clients: [{ site_id: SITE, agency_id: AG, status: 'active' }, { site_id: OTHER, agency_id: AG, status: 'active' }] }));
  r = await quiet(() => trashClientSite(SITE, m7, principal, { id: STUDIO }));
  ok('7: a client with another site still in the list keeps their plan', r.ok && r.data.plan_paused === false && ent().status === 'active');

  db.reset(planWorld({ presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'paused', note: '', actor: null, stripe_subscription_id: null }],
    presence_agency_clients: [{ site_id: SITE, agency_id: AG, status: 'trashed', trashed_at: NOW }] }));
  r = await quiet(() => restoreClientSite(SITE, m7, principal, { id: STUDIO }));
  ok('7: a plan paused for payment trouble is not woken by Restore', r.ok && r.data.plan_resumed === false && ent().status === 'paused');

  const kinds = (note) => lifecycleEventsFor({ status: 'paused', note, trial_ends_at: null, updated_at: NOW, grace_until: null }, NOW);
  ok('7: the client is never told of payment trouble for the Trash’s pause', !kinds('site-in-trash').includes('payment_trouble') && kinds('').includes('payment_trouble'));

  db.reset(planWorld({ presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'paused', note: 'site-in-trash', actor: null, stripe_subscription_id: 'sub_123' }] }));
  sent.length = 0;
  await quiet(() => applyEntitlementPatch(CLIENT, { status: 'active' }));
  ok('7: Stripe’s "active" (its collection is only paused) never wakes a plan the Trash paused, and no welcome-back goes', ent().status === 'paused' && ent().note === 'site-in-trash' && !sent.length);
  db.tables.presence_entitlements[0].note = '';
  await quiet(() => applyEntitlementPatch(CLIENT, { status: 'active' }));
  ok('7: …a plan paused for payment trouble still comes back when Stripe says active', ent().status === 'active');

  const hc = summarizeHealthCenter({ nowIso: NOW, cronLastRunAt: NOW, secretsMissingRequired: [], domainsWatched: 0, domainsExpiringSoon: 0, billing: { active: 9, paused: 0, lapsed: 0, trashPaused: 2 }, aiConfigured: true, aiOpsThisMonth: 0,
    emailConfigured: true, sitesLive: 3, failedPublishes: 0, failedRuns: 0, activeNotices: 0, backupsVerified: true });
  const bill = hc.areas.find((a) => a.key === 'billing');
  ok('7: Health counts them apart: 9 active, 2 paused while their sites are in the Trash, never payment trouble', bill.state === 'ok' && /^9 Studio OS plans active, all paid up\./.test(bill.detail) && /2 paused while their sites are in the Trash\.$/.test(bill.detail), bill.detail);
}

// ═══ 8. builder 668: the last day is the studio's own calendar day, not London's ═══
// 4:30 PM on Dec 12 in Burbank is 00:30 on Dec 13 in UTC. Before, the route refused "today" as a
// past day, the card said Dec 13 "has come", and the watch emailed "move it to the Trash" a day early.
{
  const EVENING = '2026-12-13T00:30:00.000Z';
  moveClock(EVENING);
  const world = () => ({ ...leavingWorld(), presence_locations: [{ site_id: STUDIO, timezone: 'America/Los_Angeles' }] });
  eq('8: the studio’s day at 4:30 PM in Burbank is still Dec 12', await quiet(() => (L.studioToday ? L.studioToday(EVENING, STUDIO) : 'missing')), '2026-12-12');
  db.reset({ presence_locations: [] });
  eq('8: …a studio with no address of its own reads Pacific, never London', await quiet(() => (L.studioToday ? L.studioToday(EVENING, STUDIO) : 'missing')), '2026-12-12');
  db.reset({ presence_locations: [{ site_id: STUDIO, timezone: 'America/New_York' }] });
  eq('8: …a studio in New York has its own day (7:30 PM there)', await quiet(() => (L.studioToday ? L.studioToday(EVENING, STUDIO) : 'missing')), '2026-12-12');
  db.reset({ presence_locations: [{ site_id: STUDIO, timezone: 'Europe/London' }] });
  eq('8: …and a studio in London its own (Dec 13 there)', await quiet(() => (L.studioToday ? L.studioToday(EVENING, STUDIO) : 'missing')), '2026-12-13');

  db.reset(world()); sent.length = 0;
  const r = await quiet(() => leavingRoute(req('POST', { until: '2026-12-12', pack: false }), 'POST', SITE, member, principal, { id: STUDIO }, {}, EVENING));
  ok('8: picking today at 4:30 PM in Burbank is kept, not "Pick a day from today on."', r.status === 200 && db.tables.presence_agency_clients[0].leaving_until === '2026-12-12', String(r.status));
  ok('8: …with the box unticked no email goes to the client', !sent.some((x) => x.to === 'sam@bakery.test'));

  db.reset(world()); sent.length = 0;
  db.tables.presence_sites[0].custom_domain = null;
  db.tables.presence_agency_clients[0] = { ...db.tables.presence_agency_clients[0], leaving_until: '2026-12-13', leaving_told: {} };
  const w = await quiet(() => runLeavingWatch(EVENING));
  ok('8: the watch at 4:30 PM in Burbank says nothing a day early', w.looked === 1 && !sent.some((x) => x.to === 'studio@studio.test') && !db.tables.presence_agency_clients[0].leaving_told?.due_at, JSON.stringify([w, sent.map((x) => x.subject)]));
  moveClock('2026-12-13T21:00:00.000Z');   // past the watch's 20-hour gap
  await quiet(() => runLeavingWatch(new Date().toISOString()));
  ok('8: …and at 1 PM on Dec 13 in Burbank the day has come', sent.some((x) => x.to === 'studio@studio.test' && /last day is here/.test(x.subject)), JSON.stringify(sent.map((x) => x.subject)));
  moveClock(NOW);
}

restoreClock();
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) { console.log('FAILED:', failed.map((f) => f.n).join(' | ')); Deno.exit(1); }
