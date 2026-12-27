// ── What the live site shows is what the app says it shows (builder item 964) ──
// Our team's Retry sends the copy a failed publish kept, whole. It does that only while nothing newer has gone live;
// after that it would take the site back, so it says so and sends nothing.
// A hosting plan puts an earlier deploy back at the host. That version is then in the publish list as the one that is
// live, by the rules every other return to an earlier version keeps.
// The real admin routes and the real publish; a stand-in database and a stand-in host. Made-up names.
//   deno run --allow-read --allow-env --allow-net tests/presence/live_truths_964_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.delete('RESEND_API_KEY'); Deno.env.delete('OPS_ALERT_EMAIL');
const inFlight = (r) => ['queued', 'deploying'].includes(r.status ?? 'queued');
const db = installFakePostgrest({ unique: { presence_publishes: [{ cols: ['site_id'], where: inFlight }] } });
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const keep = [console.error, console.warn, console.log]; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { [console.error, console.warn, console.log] = keep; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = hex('a', 1), PLAN = hex('b', 1);

const sha1 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const nf = { bytes: new Map(), deploys: [], live: null, refuse: '', down: false, silent: false, asked: [] };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.netlify.com') {
    const p = u.pathname.replace('/api/v1', '');
    if (method !== 'GET') nf.asked.push(`${method} ${p}`);
    if (nf.refuse && method === 'POST' && p.endsWith(nf.refuse)) return json({ message: 'no' }, 422);
    if (nf.down && /^\/deploys\//.test(p) && method === 'GET') return json({ message: 'busy' }, 503);
    if (method === 'GET' && /^\/sites\/[^/]+$/.test(p)) return json({ id: 'nf1', name: 'presence-a', default_domain: 'presence-a.netlify.app', custom_domain: null, state: 'current', published_deploy: nf.live ? { id: nf.live } : null });
    if (method === 'GET' && /^\/sites\/[^/]+\/deploys$/.test(p)) return json([...nf.deploys].reverse().map((d) => ({ id: d.id, state: 'ready', title: d.title || '', created_at: d.at })));
    if (method === 'POST' && /^\/sites\/[^/]+\/deploys$/.test(p)) { const b = JSON.parse(init.body), id = `5e0a${nf.deploys.length + 1}00000000000000000000`.slice(0, 24); nf.deploys.push({ id, files: b.files, title: b.title, at: new Date().toISOString() }); return json({ id, required: [...new Set(Object.values(b.files))].filter((d) => !nf.bytes.has(d)) }); }
    const back = /^\/sites\/[^/]+\/deploys\/([^/]+)\/restore$/.exec(p);
    if (method === 'POST' && back) { nf.live = back[1]; if (nf.silent) throw new TypeError('connection lost'); return json({ id: back[1], state: 'ready' }); }
    if (method === 'PUT' && /^\/deploys\/[^/]+\/files\//.test(p)) { const bytes = new Uint8Array(await new Response(init.body).arrayBuffer()); nf.bytes.set(await sha1(bytes), bytes); return json({}); }
    // a deploy that was just sent goes live once it is ready; asking for one that was live before changes nothing
    if (method === 'GET' && /^\/deploys\/[^/]+$/.test(p)) { const id = p.split('/').pop(), d = nf.deploys.find((x) => x.id === id); if (d && !d.done) { d.done = true; nf.live = id; } return json({ id, state: 'ready' }); }
    return json({}, 404);
  }
  if (u.pathname.startsWith('/storage/v1/')) return new Response(new TextEncoder().encode(`img:${u.pathname}`), { status: 200 });
  if (u.searchParams.get('select') === 'posts:content->posts') return json((await (await pg(url, init)).json()).map((r) => ({ posts: r.content?.posts ?? null })));
  // a publish and a kept version are made at the test's own time, as the real database makes them at the real one, and a publish starts out queued
  if (method === 'POST' && /\/presence_(publishes|snapshots)$/.test(u.pathname)) { const made = [JSON.parse(init.body)].flat().map((row) => ({ created_at: new Date().toISOString(), ...(u.pathname.endsWith('publishes') ? { status: 'queued' } : {}), ...row })); init = { ...init, body: JSON.stringify(made) }; }
  return pg(url, init);
};
const { handleAdmin } = await import('../../supabase/functions/presence/routes/admin.ts');
const { handlePublish } = await import('../../supabase/functions/presence/routes/publish.ts');
const { planHostingRestore } = await import('../../supabase/functions/presence/platform/plans.ts');
const { isReadFailed } = await import('../../supabase/functions/presence/lib/db.ts');
const { RESERVED_NAMES, writeReservedJson } = await import('../../supabase/functions/presence/lib/reserved_store.ts');

const HOUR = 3_600_000, START = Date.parse('2026-11-02T18:00:00Z');
let restoreClock = pinClock(START), hour = 0;
const later = () => { hour++; restoreClock(); restoreClock = pinClock(START + hour * HOUR); };
const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => ({ day: d, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const STAFF = { kind: 'staff', userId: hex('9', 1), email: 'team@example.com' }, OWNER = { kind: 'client', userId: hex('9', 2), email: 'owner@example.com' };
const start = () => {
  Object.assign(nf, { live: null, refuse: '', down: false, silent: false, asked: [] }); nf.deploys.length = 0;
  db.reset({
    presence_sites: [{ id: SITE, client_id: 'client-a', status: 'ready', last_published_at: null, template_slug: 'business-classic', template_version: '1.0.0', custom_domain: 'sample-studio.example', netlify_site_id: 'nf1', edition: 'presence', offline_at: null }],
    presence_identity: [{ site_id: SITE, business_name: 'Sample Studio', tagline: 'The first words', description: 'A neighborhood studio.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [{ id: hex('f', 1), site_id: SITE, address_line1: '1 Main St', city: 'Town', region: 'CA', postal_code: '90000', country: 'US', timezone: 'America/Los_Angeles', hours, holiday_exceptions: [], temporarily_closed: false, created_at: '2026-01-01T00:00:00Z' }],
    presence_offerings: [{ id: hex('c', 1), site_id: SITE, name: 'The usual', category: 'All', description: '', price_text: '$9', media_id: null, is_visible: true, sort_order: 0, deleted_at: null, created_at: '2026-01-01T00:00:00Z' }],
    presence_testimonials: [], presence_faqs: [], presence_dev_customizations: [], presence_reviews: [], presence_media: [], presence_redirects: [], presence_posts: [],
    presence_settings: [{ site_id: SITE, category_order: [], nav: null, blocks: [], pages: [], industry_key: 'generic', post_categories: [], post_authors: [], updated_at: '2026-10-01T00:00:00Z' }],
    presence_content_library: [], presence_publishes: [], presence_snapshots: [], presence_change_events: [], presence_page_locks: [], presence_plan_notices: [], presence_scheduled_publishes: [], presence_sales_templates: [], presence_infra_plans: [],
  });
};
const siteRow = () => ({ ...db.tables.presence_sites[0] });
const said = async (r) => ({ status: r.status, body: await r.json() });
const words = (t) => { db.tables.presence_identity[0].tagline = t; };
const publish = async (t) => { later(); if (t) words(t); return quiet(async () => said(await handlePublish(null, siteRow(), OWNER, {}))); };
const admin = (path, body = {}) => { later(); return quiet(async () => { try { return await said(await handleAdmin(new Request(`http://x${path}`, { method: 'POST', body: JSON.stringify(body) }), path, 'POST', STAFF, {})); } catch (e) { if (isReadFailed(e)) return { status: 502, body: { error: 'read_failed', message: e.say || '' } }; throw e; } }); };
const retry = (body) => admin(`/admin/sites/${SITE}/retry`, body);
const pubs = () => db.tables.presence_publishes;
const newestLive = () => [...pubs()].filter((p) => p.status === 'live').sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
const home = (id = nf.live) => { const d = nf.deploys.find((x) => x.id === id); return d ? new TextDecoder().decode(nf.bytes.get(d.files['/index.html']) || new Uint8Array()) : ''; };
const failNext = async (t) => { nf.refuse = '/deploys'; const r = await publish(t); nf.refuse = ''; return r; };

// ═══ Retry ═══
start();
await publish('The first words');
let r = await failNext('The second words');
ok('a publish the host refused is kept as failed, and the live site is as it was', r.status === 502 && pubs().at(-1).status === 'failed' && home().includes('The first words'), JSON.stringify(r).slice(0, 200));
r = await retry();
ok('Retry sends what that publish kept, while nothing newer is live', r.status === 200 && home().includes('The second words') && newestLive()?.change_summary?.startsWith('Retry: '), `${JSON.stringify(r).slice(0, 200)} ; ${newestLive()?.change_summary}`);

start();
await publish('The first words');
await failNext('The second words');
const failed = pubs().at(-1).id;
await publish('The third words');
let sent = nf.asked.length;
r = await retry();
ok('something newer went live since: Retry sends nothing, and says why', r.status === 409 && r.body.error === 'newer_live' && nf.asked.length === sent && home().includes('The third words'), `${JSON.stringify(r)} ; ${nf.asked.length - sent} asked`);
r = await retry({ publish_id: failed });
ok('…the same when the failed publish is named', r.status === 409 && r.body.error === 'newer_live' && nf.asked.length === sent && home().includes('The third words'), JSON.stringify(r));
ok('…in words a person can use', /newer/.test(r.body.message || '') && /Publish/.test(r.body.message || '') && !/—|snapshot|uuid/.test(r.body.message || ''), r.body.message);
await failNext('The fourth words');
r = await retry();
ok('a publish that failed after that goes out again', r.status === 200 && home().includes('The fourth words'), JSON.stringify(r).slice(0, 200));

start();
await publish('The first words');
await failNext('The second words');
const reads = globalThis.fetch;
const breakRead = (test) => { globalThis.fetch = async (url, init = {}) => ((init.method || 'GET') === 'GET' && test(decodeURIComponent(String(url))) ? json({ message: 'boom' }, 500) : reads(url, init)); };
for (const [what, test] of [
  ['the failed publish', (u) => u.includes('presence_publishes') && u.includes('status=eq.failed')],
  ['whether anything newer is live', (u) => u.includes('presence_publishes') && u.includes('status=eq.live') && u.includes('created_at=gt.')],
  ['the version it kept', (u) => u.includes('presence_snapshots') && u.includes('media_manifest')],
]) {
  sent = nf.asked.length; breakRead(test); r = await retry(); globalThis.fetch = reads;
  ok(`${what} can't be read: nothing is sent, and it isn't called missing`, r.status === 502 && nf.asked.length === sent && home().includes('The first words'), JSON.stringify(r).slice(0, 200));
}
r = await retry();
ok('and once it can be read, Retry sends it', r.status === 200 && home().includes('The second words'), JSON.stringify(r).slice(0, 200));

// ═══ an earlier deploy put back by a hosting plan ═══
const plan = (deploy) => { const p = planHostingRestore(deploy, 'the first version'); db.tables.presence_infra_plans = [{ id: PLAN, site_id: SITE, kind: p.kind, title: p.title, summary: p.summary, steps: p.steps, status: 'approved', applied_at: null, created_at: new Date().toISOString() }]; };
const apply = () => admin(`/admin/sites/${SITE}/plans/${PLAN}/apply`);
const planNow = () => db.tables.presence_infra_plans[0];
const twoVersions = async () => { start(); await publish('The first words'); const one = { deploy: nf.live, snap: newestLive().snapshot_id }; await publish('The second words'); return { one, two: { deploy: nf.live, snap: newestLive().snapshot_id } }; };

let v = await twoVersions();
plan(v.one.deploy);
db.tables.presence_sites[0].offline_at = '2026-11-02T18:30:00Z';
r = await apply();
ok('the plan puts the first version back at the host, and is applied', r.status === 200 && r.body.data?.status === 'applied' && planNow().status === 'applied' && nf.live === v.one.deploy && home().includes('The first words'), JSON.stringify(r).slice(0, 240));
ok('the app says that version is the one live', newestLive().snapshot_id === v.one.snap && newestLive().netlify_deploy_id === v.one.deploy, JSON.stringify([newestLive()?.change_summary, newestLive()?.netlify_deploy_id]));
ok('…written down as a return to an earlier version, by our team, with the files it went up with', newestLive().kind === 'restore' && newestLive().actor_kind === 'staff' && !!newestLive().completed_at && JSON.stringify(newestLive().deploy_files) === JSON.stringify(pubs()[0].deploy_files) && !!pubs()[0].deploy_files, JSON.stringify([newestLive().kind, newestLive().actor_kind, newestLive().completed_at]));
ok('…and the site reads as online, live since now', siteRow().offline_at === null && siteRow().status === 'live' && siteRow().last_published_at === new Date().toISOString(), JSON.stringify(siteRow()));
sent = nf.deploys.length;
r = await publish();
ok('Publish then sends the draft, which the live site no longer shows', r.status === 200 && nf.deploys.length === sent + 1 && home().includes('The second words'), JSON.stringify(r).slice(0, 200));

const stays = (why, status, error) => ok(`${why}: nothing is asked of the host, the plan stays approved and free to try again, and the app says what is live`, r.status === status && r.body.error === error && !nf.asked.some((a) => a.endsWith('/restore')) && nf.live === v.two.deploy && newestLive().netlify_deploy_id === v.two.deploy && planNow().status === 'approved' && !planNow().applied_at && !pubs().some(inFlight), `${JSON.stringify(r).slice(0, 260)} ; ${JSON.stringify([planNow().status, planNow().applied_at, nf.live])}`);
v = await twoVersions(); plan('ffffffffffffffffffffffff');
r = await apply();
stays('a deploy that is no version of this site', 409, 'apply_failed');
ok('…and it says where the versions are', /Versions/.test(r.body.message || '') && !/—/.test(r.body.message || ''), r.body.message);
v = await twoVersions(); plan(v.one.deploy); pubs()[0].snapshot_id = null;
r = await apply();
stays('a version no longer kept', 409, 'apply_failed');
v = await twoVersions(); plan(v.one.deploy);
breakRead((u) => u.includes('presence_publishes') && u.includes('netlify_deploy_id=like.')); r = await apply(); globalThis.fetch = reads;
stays('the versions can\'t be read', 502, 'read_failed');
v = await twoVersions(); plan(v.one.deploy); db.tables.presence_sites[0].status = 'archived';
r = await apply();
stays('an archived site', 409, 'lifecycle_blocked');
v = await twoVersions(); plan(v.one.deploy);
await writeReservedJson(SITE, RESERVED_NAMES.publishLock, { on: true, by_kind: 'operator', at: new Date().toISOString(), words: '' }, OWNER.userId);
r = await apply();
stays('publishing is locked', 409, 'publish_locked');
v = await twoVersions(); plan(v.one.deploy);
pubs().push({ id: hex('7', 1), site_id: SITE, snapshot_id: v.two.snap, kind: 'publish', status: 'queued', actor_kind: 'client', change_summary: '', created_at: new Date().toISOString() });
r = await apply(); pubs().pop();
stays('a publish is on its way', 409, 'publish_in_progress');

v = await twoVersions(); plan(v.one.deploy); nf.refuse = '/restore';
r = await apply(); nf.refuse = '';
ok('the host refuses: it says so, the plan stays approved, and the app says what is live', r.status === 502 && r.body.error === 'apply_failed' && nf.live === v.two.deploy && newestLive().netlify_deploy_id === v.two.deploy && pubs().at(-1).status === 'failed' && planNow().status === 'approved' && !planNow().applied_at && !/—/.test(r.body.message || ''), `${JSON.stringify(r).slice(0, 240)} ; ${JSON.stringify([pubs().at(-1).status, planNow().status, planNow().applied_at])}`);
r = await apply();
ok('…and the next try puts it back', r.status === 200 && nf.live === v.one.deploy && newestLive().snapshot_id === v.one.snap, JSON.stringify(r).slice(0, 200));

v = await twoVersions(); plan(v.one.deploy); nf.down = true;
r = await apply(); nf.down = false;
ok('the host puts it back and then can\'t be asked: it is on its way, not live and not failed', r.status === 200 && nf.live === v.one.deploy && pubs().at(-1).status === 'deploying' && pubs().at(-1).netlify_deploy_id === v.one.deploy, `${JSON.stringify(r).slice(0, 200)} ; ${pubs().at(-1).status}`);
{ const { reconcileSitePublishes } = await import('../../supabase/functions/presence/lib/deploy_reconcile.ts'); later(); await quiet(() => reconcileSitePublishes(SITE)); }
ok('…and the next check finds it live', newestLive().snapshot_id === v.one.snap && pubs().at(-1).status === 'live', pubs().at(-1).status);

v = await twoVersions(); plan(v.one.deploy); nf.silent = true;
r = await apply(); nf.silent = false;
ok('the host puts it back and its answer never comes: the host is asked what is live, and the app says the same', r.status === 200 && planNow().status === 'applied' && nf.live === v.one.deploy && newestLive().netlify_deploy_id === v.one.deploy, `${JSON.stringify(r).slice(0, 200)} ; ${newestLive().netlify_deploy_id}`);

v = await twoVersions(); plan(v.one.deploy);
globalThis.fetch = async (url, init = {}) => (init.method === 'PATCH' && String(url).includes('presence_publishes') && String(init.body).includes('netlify_deploy_id') ? json({ message: 'boom' }, 500) : reads(url, init));
r = await apply(); globalThis.fetch = reads;
ok('put back at the host but not written down: it says exactly that, and the plan can be done again', r.status === 502 && r.body.error === 'write_failed' && /is back on the live site/.test(r.body.message || '') && planNow().status === 'approved' && !planNow().applied_at, JSON.stringify(r).slice(0, 260));
{ const { reconcileSitePublishes } = await import('../../supabase/functions/presence/lib/deploy_reconcile.ts'); later(); await quiet(() => reconcileSitePublishes(SITE)); }
r = await apply();
ok('…and done again later, the app says that version is the one live', r.status === 200 && newestLive().netlify_deploy_id === v.one.deploy && nf.live === v.one.deploy, JSON.stringify(r).slice(0, 200));
restoreClock();

const passed = results.filter(Boolean).length;
console.log(`\n════ WHAT IS LIVE, ITEM 964: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
