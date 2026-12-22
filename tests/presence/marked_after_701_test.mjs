// ── Builder item 701: a blog post changes once the site has ───────────────────────────────
//   deno run --allow-read --allow-env tests/presence/marked_after_701_test.mjs
//
// Dec 13 review, report 22 #5 and L11 #4 (00-all-findings.md F179, F337, root cause R8: marked done before it happens).
// The 15-minute job marked a scheduled blog post published, then put it live. When the host couldn't be reached, or took
// the publish and failed it minutes later, the post read as published, was on no page, and nothing tried again. Taking a
// post off the site made it a draft first: when that publish failed the post stayed on the site, the button was gone and
// the server answered "That post isn’t published." Now the site changes first and the post follows it: at once, or when
// the host finishes (lib/deploy_reconcile.ts). After a failure the post is as it was, the next run or press tries again,
// the owner is told once, and nothing goes out twice.
//   Part A: the job with a stand-in for the publish. Part B: the job through the real publish and a pretend host.
//   Part C: taking a post off, the same way. Part D: Publish now, and a change of plan while a post is on its way or waits
//   to be tried again. The monthly AI check's and report's claims are elsewhere (ops/ai_checks.ts, ops/monthly_report.ts).
//   Part E: what Home, Sites, the bell, the coach and the next version's name say is waiting afterwards. A post's line in
//   the history was written after its publish, and each of them takes a line newer than the last publish for a change that
//   waits: Home said "changes are sitting unpublished" and Review "There's nothing waiting", with nothing left to press.
//   Part F: the two looks that finish a late publish, with a stand-in that hands back only the columns they ask for.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.set('DEPLOY_POLL_MS', '5');   // the pretend host answers at once
for (const k of ['RESEND_API_KEY', 'RESEND_KEY', 'OPS_ALERT_EMAIL', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']) Deno.env.delete(k);

const START = Date.parse('2026-12-13T17:00:00.000Z');
let unpin = pinClock(START, { ticking: true });
const clockAt = (minutes) => { unpin(); unpin = pinClock(START + minutes * 60_000, { ticking: true }); };
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

const inFlight = (r) => ['queued', 'deploying'].includes(r.status);
const db = installFakePostgrest({ siteChanges: true, unique: {
  presence_publishes: [{ cols: ['site_id'], where: inFlight }, { cols: ['site_id', 'idempotency_key'], where: (r) => !!r.idempotency_key }],   // 0015, 0073
  presence_plan_notices: [['client_id', 'kind', 'period']],
} });
const pg = globalThis.fetch;

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const P = '../../supabase/functions/presence';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), POST = uuid('b'), SNAP = uuid('c'), OWNER = uuid('d'), OTHER = uuid('9');
const res = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const live200 = async () => res({ data: { status: 'live' } });

// ── the pretend host, and what the database fills in by itself (created_at, a publish's first status) ──
let host, dbHook = null;
const resetHost = () => { host = { deploys: [], shows: 'dep-first', down: false, refuses: false, state: 'ready' }; };
resetHost();
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.netlify.com') {
    if (host.down) throw new TypeError('error sending request: connection refused');
    const p = u.pathname.replace('/api/v1', '');
    if (method === 'GET' && /^\/sites\/[^/]+$/.test(p)) return res({ id: 'nf1', name: 'pine', default_domain: 'pine.netlify.app', custom_domain: null, state: 'current', published_deploy: { id: host.shows } });
    if (method === 'POST') {
      if (host.refuses) return res({ message: 'no' }, 500);
      const id = `dep${host.deploys.length + 1}`;
      host.deploys.push({ id, files: JSON.parse(init.body).files });
      return res({ id, required: [] });
    }
    const id = p.split('/').pop(), state = host.state;
    if (state === 'ready') host.shows = id;
    return res({ id, state });
  }
  if (dbHook) { const out = await dbHook(u, method, init); if (out) return out; }
  // a request takes a moment, so a line written after its publish is later than it, as on the live app
  if (method === 'POST' && u.pathname.endsWith('/presence_change_events')) await new Promise((r) => setTimeout(r, 2));
  if (method === 'POST' && /\/(presence_publishes|presence_snapshots|presence_scheduled_runs|presence_plan_notices)$/.test(u.pathname)) {
    const row = JSON.parse(init.body);
    return pg(url, { ...init, body: JSON.stringify({ created_at: new Date().toISOString(), ...(u.pathname.endsWith('presence_publishes') ? { status: 'queued' } : {}), ...row }) });
  }
  return pg(url, init);
};

const { runDuePosts } = await import(`${P}/ops/scheduled_posts.ts`);
const { runReconcileStuckPublishes } = await import(`${P}/ops/scheduler.ts`);
const { handlePostPublish, handlePostUnpublish } = await import(`${P}/routes/blog.ts`);
const { handleCollection } = await import(`${P}/routes/content.ts`);
const { svc } = await import(`${P}/lib/db.ts`);

const OLD_POST = { id: OTHER, title: 'Patio is open', slug: 'patio', body_md: 'Come by.', excerpt: '', hero: null, published_at: '2026-11-01T00:00:00Z', noindex: false, tags: [] };
const HOURS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const CONTENT = {
  identity: { business_name: 'Pine & Pour', tagline: 'Wine by the glass', description: 'A wine bar.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' },
  locations: [{ id: uuid('1'), address_line1: '1 Main St', city: 'Town', region: 'CA', postal_code: '90000', country: 'US', timezone: 'America/Los_Angeles', hours: HOURS, holiday_exceptions: [], temporarily_closed: false }],
  offerings: [], testimonials: [], faqs: [], redirects: [], settings: { blocks: [], pages: [] }, posts: [OLD_POST],
};
const site = () => ({ ...db.tables.presence_sites[0] });
/** One live site, the blog post "Patio is open" on it, and a post set for an hour ago that hasn't gone. */
function world({ publishes = [], post = {} } = {}) {
  resetHost(); dbHook = null;
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', netlify_site_id: 'nf1', offline_at: null, last_published_at: ago(60 * 24), custom_domain: null, edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0' }],
    presence_publishes: [{ id: uuid('e'), site_id: SITE, status: 'live', snapshot_id: SNAP, netlify_deploy_id: 'dep-first', created_at: ago(60 * 24) }, ...publishes],
    presence_snapshots: [{ id: SNAP, site_id: SITE, content: CONTENT, media_manifest: [], content_contract_version: 1, template_slug: 'business-classic', template_version: '1.0.0', dev_customization: null, draft_settings: null, created_at: ago(60 * 24) }],
    presence_posts: [
      { id: POST, site_id: SITE, title: 'Wine dinner', slug: 'wine-dinner', body_md: 'Five courses.', excerpt: '', hero_media_id: null, status: 'scheduled', published_at: ago(60), deleted_at: null, noindex: false, tags: [], category: '', author: '', ...post },
      { id: OTHER, site_id: SITE, title: 'Patio is open', slug: 'patio', body_md: 'Come by.', excerpt: '', hero_media_id: null, status: 'published', published_at: '2026-11-01T00:00:00Z', deleted_at: null, noindex: false, tags: [], category: '', author: '' },
    ],
    presence_settings: [{ site_id: SITE, post_categories: [], post_authors: [] }], presence_media: [], presence_change_events: [], presence_plan_notices: [], presence_scheduled_runs: [],
  });
}
const status = (id = POST) => db.tables.presence_posts.find((p) => p.id === id).status;
const said = (summary) => db.tables.presence_change_events.filter((e) => e.summary === summary);
const WENT = 'A scheduled blog post went out', TOOK = 'Took a blog post off the site';
const told = (all = false) => db.tables.presence_plan_notices.filter((n) => n.kind === 'publish_failed' && (all || n.status === 'active'));
const liveNow = () => { const p = db.tables.presence_publishes.filter((x) => x.status === 'live').sort((a, b) => b.created_at.localeCompare(a.created_at))[0]; return db.tables.presence_snapshots.find((s) => s.id === p.snapshot_id).content.posts.map((x) => x.id); };
const tick = (deps) => quiet(() => runDuePosts(25, deps));

// ═══ A. the job, with a stand-in for the publish ═══
{
  world();
  let runs = 0;
  const out = await tick({ run: async () => { runs++; return res({ error: 'publish_failed', message: 'The host refused it' }, 502); } });
  ok('A1: a scheduled post whose publish failed is still scheduled, not left "published"', runs === 1 && status() === 'scheduled' && out.failures === 1 && out.published === 0, JSON.stringify([out, status()]));
  // the failed publish the pipeline records: the next tick waits out the hour
  world({ publishes: [{ id: uuid('f'), site_id: SITE, status: 'failed', created_at: ago(10) }] });
  let again = 0;
  const wait = await tick({ run: async () => { again++; return live200(); } });
  ok('A2: a site whose publish failed in the last hour waits that hour out: no deploy every quarter hour', again === 0 && wait.waiting_sites === 1 && status() === 'scheduled', JSON.stringify(wait));
  world({ publishes: [{ id: uuid('f'), site_id: SITE, status: 'failed', created_at: ago(70) }] });
  const later = await tick({ run: async () => { again++; return live200(); } });
  ok('A3: an hour on it is tried again, goes live, and only then reads as published', again === 1 && later.live_sites === 1 && later.published === 1 && status() === 'published', JSON.stringify(later));
}
{
  // PR 702 review S6: a publish that fails before the pipeline (the live copy unreadable) leaves no publish
  // row; the chore notes its own try, so the next tick waits the hour instead of trying every quarter hour
  world();
  db.tables.presence_snapshots = [];   // the live version can't be read
  let runs = 0;
  const first = await tick({ run: async () => { runs++; return live200(); } });
  const next = await tick({ run: async () => { runs++; return live200(); } });
  ok('A4: a publish that fails before the pipeline leaves the post scheduled, notes the try, and the next tick waits the hour', runs === 0 && first.failures === 1 && status() === 'scheduled' && next.waiting_sites === 1 && next.failures === 0 && db.tables.presence_scheduled_runs.some((r) => r.run_type === 'scheduled_post' && r.status === 'failed'), JSON.stringify([first, next]));
}
{
  world();
  let during = '', linesDuring = -1;
  await tick({ run: async () => { during = status(); linesDuring = said(WENT).length; return live200(); } });
  ok('A5: while it is going out the post still reads as scheduled, with nothing in the history yet', during === 'scheduled' && linesDuring === 0, `${during}, ${linesDuring} lines`);
  ok('A6: once it is live it is published, with its one line in the history', status() === 'published' && said(WENT).length === 1 && said(WENT)[0].entity_id === POST, JSON.stringify([status(), said(WENT).length]));
}
{
  world();
  let runs = 0;
  const thrown = async () => { runs++; throw new TypeError('error sending request: connection refused'); };
  const first = await tick({ run: thrown });
  ok('A7: a publish that stops halfway (the call throws) leaves the post scheduled', runs === 1 && status() === 'scheduled' && first.failures === 1 && said(WENT).length === 0, JSON.stringify([first, status()]));
  const one = told();
  ok('A8: …and the owner is told, about that post, that it will be tried again', one.length === 1 && /Wine dinner/.test(one[0].headline) && /try again/.test(one[0].body), JSON.stringify(one.map((n) => [n.headline, n.body])));
  const soon = await tick({ run: thrown });
  ok('A9: …the next run waits out the hour', runs === 1 && soon.waiting_sites === 1, JSON.stringify(soon));
  clockAt(75);
  await tick({ run: thrown });
  clockAt(150);
  await tick({ run: thrown });
  ok('A10: three tries fail, and the owner has been told once', runs === 3 && told(true).length === 1, `${runs} tries, ${told(true).length} notices`);
  clockAt(225);
  const good = await tick({ run: async () => { runs++; return live200(); } });
  ok('A11: the next try goes live: published, one line in the history, and the notice is taken down', good.live_sites === 1 && status() === 'published' && said(WENT).length === 1 && told().length === 0, JSON.stringify([good, status(), told().map((n) => n.headline)]));
  clockAt(0);
}
{
  world();
  let runs = 0;
  const lock = async () => { runs++; return res({ error: 'publish_locked', message: 'Publishing is locked.' }, 409); };
  const out = await tick({ run: lock });
  ok('A12: a site whose publishing is locked keeps the post waiting: no failure, nobody told', status() === 'scheduled' && out.waiting_sites === 1 && out.failures === 0 && told(true).length === 0 && db.tables.presence_scheduled_runs.length === 0, JSON.stringify([out, status(), db.tables.presence_scheduled_runs.length]));
  await tick({ run: async () => { runs++; return live200(); } });
  ok('A13: …and it goes on the first run after', runs === 2 && status() === 'published');
}
{
  // a read that fails is never "not live yet": that marked the post published on a site it never reached
  world();
  dbHook = (u, method) => (method === 'GET' && u.pathname.endsWith('/presence_publishes') && u.searchParams.get('status') === 'eq.live' ? res({ message: 'timeout' }, 500) : null);
  let runs = 0;
  const out = await tick({ run: async () => { runs++; return live200(); } });
  ok('A14: what is live can’t be read: the post stays scheduled and nothing is sent', runs === 0 && status() === 'scheduled' && out.failures === 1, JSON.stringify([out, status()]));
  // the post itself can't be read as it goes out: the site was sent without it, and it read as live
  world();
  dbHook = (u, method) => (method === 'GET' && u.pathname.endsWith('/presence_posts') && u.searchParams.has('site_id') ? res({ message: 'timeout' }, 500) : null);
  const blind = await tick({ run: async () => { runs++; return live200(); } });
  ok('A15: the post can’t be read as it goes: nothing is sent, and it stays scheduled', runs === 0 && status() === 'scheduled' && blind.failures === 1 && blind.published === 0, JSON.stringify([runs, blind, status()]));
}
{
  // it went live, and saving that failed: the next run only marks it
  world();
  db.failMethod.set('presence_posts', 'PATCH');
  let runs = 0, sent = null;
  const run = async (_s, _p, _k, arg) => {
    runs++; sent = arg.snapshot.content.posts.map((p) => p.id);
    const id = uuid('7'); db.tables.presence_snapshots.push({ ...db.tables.presence_snapshots[0], id, content: arg.snapshot.content });
    db.tables.presence_publishes.push({ id: uuid('6'), site_id: SITE, status: 'live', snapshot_id: id, created_at: new Date().toISOString() });
    return live200();
  };
  const first = await tick({ run });
  ok('A16: it went live but that couldn’t be saved: the run says so', runs === 1 && sent.includes(POST) && first.failures === 1 && status() === 'scheduled', JSON.stringify([first, status()]));
  db.failMethod.clear();
  const next = await tick({ run });
  ok('A17: the next run marks it published and sends nothing: it doesn’t go out twice', runs === 1 && status() === 'published' && next.published === 1 && said(WENT).length === 1, JSON.stringify([runs, next, status()]));
}
{
  // canceled between the run's question and the send
  world();
  let runs = 0, asked = 0;
  dbHook = (u, method) => { if (method === 'GET' && u.pathname.endsWith('/presence_posts') && ++asked === 2) { const p = db.tables.presence_posts[0]; p.status = 'draft'; p.published_at = null; } return null; };
  const out = await tick({ run: async () => { runs++; return live200(); } });
  ok('A18: a post whose schedule is canceled as the run starts isn’t sent, and the site isn’t published for nothing', runs === 0 && status() === 'draft' && out.failures === 0, JSON.stringify([runs, out, status()]));
}

// ═══ B. the job through the real publish, with a pretend host ═══
{
  world();
  const out = await tick();
  ok('B1: a due post goes live by itself: one deploy, the post on the site beside the one before it', out.live_sites === 1 && host.deploys.length === 1 && status() === 'published' && liveNow().join() === [POST, OTHER].join(), JSON.stringify([out, host.deploys.length, status(), liveNow()]));
  const next = await tick();
  ok('B2: …and the next run has nothing to do', next.due === 0 && host.deploys.length === 1);
}
{
  world();
  host.down = true;
  const out = await tick();
  const pub = db.tables.presence_publishes.at(-1);
  ok('B3: the host can’t be reached: the post is still scheduled and the owner is told once, about the post', status() === 'scheduled' && out.failures === 1 && told(true).length === 1 && /Wine dinner/.test(told()[0]?.headline || ''), JSON.stringify([out, status(), told(true).map((n) => n.headline)]));
  ok('B4: …and that publish is closed as failed, so it doesn’t hold the site’s one publish at a time', pub.status === 'failed', pub.status);
  host.down = false;
  clockAt(75);
  await tick();
  ok('B5: …an hour on it goes live, and the notice is taken down', status() === 'published' && host.deploys.length === 1 && told().length === 0 && said(WENT).length === 1, JSON.stringify([status(), host.deploys.length, told().length, said(WENT).length]));
  clockAt(0);
}
{
  // the host takes it, and hasn't finished when the request stops waiting
  world();
  host.state = 'uploading';
  const out = await tick();
  ok('B6: the host is still working on it: not a failure, and the post still reads as scheduled', out.failures === 0 && status() === 'scheduled' && said(WENT).length === 0 && db.tables.presence_publishes.at(-1).status === 'deploying', JSON.stringify([out, status(), db.tables.presence_publishes.at(-1).status]));
  clockAt(15);
  const mid = await tick();
  ok('B7: …the next run leaves it to finish', mid.waiting_sites === 1 && host.deploys.length === 1, JSON.stringify(mid));
  host.state = 'error';
  await quiet(() => runReconcileStuckPublishes(50));
  ok('B8: the host fails it later: the post is still scheduled and the owner is told once, about the post', db.tables.presence_publishes.at(-1).status === 'failed' && status() === 'scheduled' && told(true).length === 1 && /Wine dinner/.test(told()[0]?.headline || ''), JSON.stringify([db.tables.presence_publishes.at(-1).status, status(), told(true).map((n) => n.headline)]));
  host.state = 'ready';
  clockAt(75);
  await tick();
  ok('B9: …and it is tried again within the hour, and goes live', status() === 'published' && host.deploys.length === 2 && told(true).length === 1 && told().length === 0 && said(WENT).length === 1, JSON.stringify([status(), host.deploys.length, told(true).length, told().length, said(WENT).length]));
  clockAt(0);
}
{
  world();
  host.state = 'uploading';
  await tick();
  host.state = 'ready';
  clockAt(15);
  await quiet(() => runReconcileStuckPublishes(50));
  ok('B10: the host finishes it later: published then, with its one line in the history', status() === 'published' && said(WENT).length === 1 && db.tables.presence_publishes.at(-1).status === 'live' && told(true).length === 0, JSON.stringify([status(), said(WENT).length, db.tables.presence_publishes.at(-1).status]));
  const next = await tick();
  ok('B11: …and it isn’t sent again', next.due === 0 && host.deploys.length === 1);
  clockAt(0);
}
{
  // live, but the post can't be saved just then: the publish waits for the next look, so nothing can publish over it
  world();
  host.state = 'uploading';
  await tick();
  host.state = 'ready';
  clockAt(15);
  db.failMethod.set('presence_posts', 'PATCH');
  await quiet(() => runReconcileStuckPublishes(50));
  const held = db.tables.presence_publishes.at(-1).status;
  db.failMethod.clear();
  await quiet(() => runReconcileStuckPublishes(50));
  ok('B12: finished, but the post couldn’t be saved: the next look finishes both', held === 'deploying' && db.tables.presence_publishes.at(-1).status === 'live' && status() === 'published' && said(WENT).length === 1, JSON.stringify([held, db.tables.presence_publishes.at(-1).status, status()]));
  clockAt(0);
}
{
  world();
  const both = await Promise.all([tick(), tick()]);
  ok('B13: two runs at once send it once', host.deploys.length === 1 && status() === 'published' && said(WENT).length === 1 && both.every((o) => o.failures === 0), JSON.stringify([host.deploys.length, status(), said(WENT).length, both]));
}
{
  // the first publish of a site that isn't live yet, and a paused one: as before, they go out with the next publish
  world();
  db.tables.presence_sites[0].status = 'paused';
  const out = await tick();
  ok('B14: a paused site’s post waits in its draft, as before, and nothing is deployed', status() === 'published' && out.published === 1 && host.deploys.length === 0, JSON.stringify(out));
}

// ═══ C. taking a post off the site ═══
const me = { kind: 'client', userId: OWNER, email: 'owner@example.com' };
// a call that throws is answered as index.ts answers it
const answer = async (call) => { const r = await quiet(() => call().catch((e) => res({ error: e.name === 'ReadFailed' ? 'read_failed' : 'server_error', message: String(e.message) }, e.name === 'ReadFailed' ? 502 : 500))); return { status: r.status, body: await r.json() }; };
const press = (id = OTHER) => answer(() => handlePostUnpublish(site(), me, id, {}));
{
  world();
  const r = await press();
  ok('C1: Take it off your site takes it off, and it is a draft again', r.status === 200 && r.body.data.status === 'draft' && status(OTHER) === 'draft' && !liveNow().includes(OTHER) && host.deploys.length === 1 && said(TOOK).length === 1, JSON.stringify([r, status(OTHER), liveNow()]));
}
for (const [what, spoil, heal] of [
  ['the host refuses it', () => { host.refuses = true; }, () => { host.refuses = false; }],
  ['the host can’t be reached', () => { host.down = true; }, () => { host.down = false; }],
]) {
  world();
  spoil();
  const first = await press();
  ok(`C2: ${what}: it says so, and the post is as it was: published, on the site`, first.status === 502 && status(OTHER) === 'published' && liveNow().includes(OTHER) && said(TOOK).length === 0, JSON.stringify([first, status(OTHER)]));
  await press();
  ok('C3: …pressed twice, the owner is told once, about that post', told(true).length === 1 && /Patio is open/.test(told()[0]?.headline || '') && /still on your site/.test(told()[0]?.headline || ''), JSON.stringify(told(true).map((n) => n.headline)));
  heal();
  const again = await press();
  ok('C4: …the same button works on the next press, and the notice is taken down', again.status === 200 && status(OTHER) === 'draft' && !liveNow().includes(OTHER) && said(TOOK).length === 1 && told().length === 0, JSON.stringify([again, status(OTHER), told().length]));
}
{
  world();
  db.tables.presence_snapshots = [];
  const r = await press();
  ok('C5: the live version can’t be found: it says so, and the post is as it was', r.status === 502 && status(OTHER) === 'published' && host.deploys.length === 0 && said(TOOK).length === 0, JSON.stringify([r, status(OTHER)]));
  world();
  dbHook = (u, method) => (method === 'GET' && u.pathname.endsWith('/presence_publishes') && u.searchParams.get('status') === 'eq.live' ? res({ message: 'timeout' }, 500) : null);
  const blind = await press();
  ok('C6: what is live can’t be read: it stops, and the post is as it was', blind.status === 502 && blind.body.error === 'read_failed' && status(OTHER) === 'published', JSON.stringify([blind, status(OTHER)]));
}
{
  world();
  host.state = 'uploading';
  const r = await press();
  ok('C7: the host is still working: it is coming off, and it is not a draft yet', r.status === 200 && r.body.data.status === 'publishing' && r.body.data.live === true && status(OTHER) === 'published' && said(TOOK).length === 0, JSON.stringify([r, status(OTHER)]));
  const early = await press();
  ok('C8: …pressed again meanwhile, it asks for a minute', early.status === 409 && early.body.error === 'publish_in_progress' && host.deploys.length === 1, JSON.stringify(early));
  host.state = 'ready';
  const late = await press();
  ok('C9: …and once the host has finished, the next press says it is off', late.status === 200 && late.body.data.status === 'draft' && status(OTHER) === 'draft' && host.deploys.length === 1 && said(TOOK).length === 1 && !liveNow().includes(OTHER), JSON.stringify([late, status(OTHER), host.deploys.length]));
}
{
  world();
  host.state = 'uploading';
  await press();
  host.state = 'ready';
  clockAt(15);
  await quiet(() => runReconcileStuckPublishes(50));
  ok('C10: nobody presses again: the next run finishes it, a draft with its one line, by the person who asked', status(OTHER) === 'draft' && said(TOOK).length === 1 && said(TOOK)[0].actor_user_id === OWNER && !liveNow().includes(OTHER), JSON.stringify([status(OTHER), said(TOOK)]));
  clockAt(0);
  world();
  host.state = 'uploading';
  await press();
  host.state = 'error';
  clockAt(15);
  await quiet(() => runReconcileStuckPublishes(50));
  ok('C11: the host fails it later: still published, still on the site, and the owner is told once', status(OTHER) === 'published' && liveNow().includes(OTHER) && told(true).length === 1 && /still on your site/.test(told()[0]?.headline || ''), JSON.stringify([status(OTHER), told(true).map((n) => n.headline)]));
  host.state = 'ready';
  const again = await press();
  ok('C12: …and the next press takes it off', again.status === 200 && status(OTHER) === 'draft' && !liveNow().includes(OTHER), JSON.stringify([again, status(OTHER)]));
  clockAt(0);
}
{
  world();
  db.failMethod.set('presence_posts', 'PATCH');
  const r = await press();
  ok('C13: it is off, but the post couldn’t be saved: it says both', r.status === 502 && /off your site/.test(r.body.message) && !liveNow().includes(OTHER) && status(OTHER) === 'published', JSON.stringify(r));
  db.failMethod.clear();
  clockAt(2);
  const again = await press();
  ok('C14: …one more press puts it in the drafts, and nothing is deployed for it', again.status === 200 && status(OTHER) === 'draft' && host.deploys.length === 1 && said(TOOK).length === 1, JSON.stringify([again, host.deploys.length]));
  clockAt(0);
}
{
  world({ publishes: [{ id: uuid('f'), site_id: SITE, status: 'deploying', netlify_deploy_id: 'dep-else', created_at: ago(1) }] });
  host.state = 'uploading';
  const r = await press();
  ok('C15: another publish is on its way: it asks for a minute, and nothing changes', r.status === 409 && status(OTHER) === 'published' && host.deploys.length === 0, JSON.stringify(r));
  world();
  const sched = await press(POST);
  ok('C16: a post set for later isn’t on the site to take off', sched.status === 409 && sched.body.error === 'not_live' && status() === 'scheduled', JSON.stringify(sched));
  world();
  db.tables.presence_sites[0].status = 'ready';
  const early = await press();
  ok('C17: on a site that isn’t live yet it is a draft again at once', early.status === 200 && early.body.data.status === 'saved' && status(OTHER) === 'draft' && host.deploys.length === 0, JSON.stringify(early));
}

// ═══ D. Publish now, and a change of plan ═══
const publishNow = (id = POST) => answer(() => handlePostPublish(site(), me, id, {}));
const save = (body, id = POST) => answer(() => handleCollection(new Request(`https://x.example/posts/${id}`, { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }), svc, site(), me, 'posts', id, {}));
const row = (id = POST) => db.tables.presence_posts.find((p) => p.id === id);
const PRESSED = 'Published a blog post';
for (const [what, post] of [['a draft', { status: 'draft', published_at: null }], ['a post set for next week', { published_at: new Date(START + 7 * 86400_000).toISOString() }]]) {
  world({ post });
  const was = JSON.stringify([row().status, row().published_at]);
  host.refuses = true;
  const first = await publishNow();
  ok(`D1: Publish now on ${what}, and the host refuses: it says so, and the post is as it was`, first.status === 502 && JSON.stringify([row().status, row().published_at]) === was && said(PRESSED).length === 0 && told().length === 1, JSON.stringify([first, row().status, row().published_at, said(PRESSED).length]));
  host.refuses = false; host.down = true;
  await publishNow();
  ok('D2: …the same when the host can’t be reached', JSON.stringify([row().status, row().published_at]) === was && said(PRESSED).length === 0, JSON.stringify([row().status, row().published_at]));
  host.down = false;
  const again = await publishNow();
  ok('D3: …and the next press puts it live, with its one line in the history', again.status === 200 && again.body.data.live === true && status() === 'published' && liveNow().includes(POST) && said(PRESSED).length === 1 && told().length === 0, JSON.stringify([again, status(), said(PRESSED).length, told().length]));
}
{
  world({ post: { status: 'draft', published_at: null } });
  host.state = 'uploading';
  const r = await publishNow();
  host.state = 'error';
  clockAt(15);
  await quiet(() => runReconcileStuckPublishes(50));
  ok('D4: Publish now, and the host fails it later: the post doesn’t read as published, and the owner is told once', r.status === 200 && status() === 'scheduled' && !liveNow().includes(POST) && told(true).length === 1 && /isn’t on your site yet/.test(told()[0]?.headline || ''), JSON.stringify([r, status(), told(true).map((n) => n.headline)]));
  host.state = 'ready';
  clockAt(80);
  await tick();
  ok('D5: …and it goes again by itself', status() === 'published' && liveNow().includes(POST) && told().length === 0, JSON.stringify([status(), liveNow()]));
  clockAt(0);
  world({ post: { status: 'draft', published_at: null } });
  host.state = 'uploading';
  await publishNow();
  host.state = 'ready';
  clockAt(15);
  await quiet(() => runReconcileStuckPublishes(50));
  ok('D6: …when the host only took its time, it is published, once', status() === 'published' && liveNow().includes(POST) && host.deploys.length === 1 && said(PRESSED).length === 1 && said(WENT).length === 0, JSON.stringify([status(), liveNow(), said(PRESSED).length]));
  clockAt(0);
}
{
  world();
  host.state = 'uploading';
  await tick();
  const early = await save({ status: 'draft' });
  ok('D7: Cancel while the post is on its way: it asks for a minute, and the post is as it was', early.status === 409 && early.body.error === 'publish_in_progress' && status() === 'scheduled', JSON.stringify([early, status()]));
  host.state = 'ready';
  clockAt(15);
  await quiet(() => runReconcileStuckPublishes(50));
  ok('D8: …so what goes live reads as published', status() === 'published' && liveNow().includes(POST), JSON.stringify([status(), liveNow()]));
  clockAt(0);
  world();
  host.refuses = true;
  await tick();
  const before = told().length, canceled = await save({ status: 'draft' });
  ok('D9: canceled after a try that failed: a draft again, and “we try again” is taken down', before === 1 && canceled.status === 200 && status() === 'draft' && told().length === 0, JSON.stringify([before, canceled, status(), told().length]));
  host.refuses = false;
  clockAt(75);
  await tick();
  ok('D10: …and it isn’t sent', host.deploys.length === 0 && !liveNow().includes(POST));
  clockAt(0);
  world();
  host.refuses = true;
  await tick();
  const removed = await answer(() => handleCollection(new Request(`https://x.example/posts/${POST}`, { method: 'DELETE' }), svc, site(), me, 'posts', POST, {}));
  ok('D11: …the same for one that is removed', removed.status === 200 && told(true).length === 1 && told().length === 0, JSON.stringify([removed, told(true).length, told().length]));
}

{
  // a post still waits for its place on the site when something else goes live: the line stays until the post itself is on.
  // Any publish that worked took it down, and since it is said once a post, nobody heard of the tries that failed after
  const waits = () => told().filter((n) => /Wine dinner.*isn’t on your site yet/.test(n.headline)).length;
  world();
  host.refuses = true;
  await tick();
  const first = [told().length, waits()];
  host.refuses = false;
  row(OTHER).body_md = 'Come by, all day.';
  const other = await publishNow(OTHER);
  clockAt(20);   // a publish waits a moment after the last one
  const same = await publishNow(OTHER);
  ok('D12: a post whose time came fails, then another post goes live, and then the same again with nothing new: “isn’t on your site yet” stays up', first[1] === 1 && other.body.data?.status === 'live' && same.body.data?.unchanged === true && !liveNow().includes(POST) && told().length === 1 && waits() === 1, JSON.stringify([first, other, same, told().map((n) => n.headline)]));
  host.refuses = true;
  clockAt(75);
  await tick();
  const third = [told(true).filter((n) => /isn’t on your site yet/.test(n.headline)).length, waits()];
  host.refuses = false;
  clockAt(150);
  await tick();
  ok('D13: …it is still there, and still one, when the next try fails, and it comes down when the post is on', third.join() === '1,1' && status() === 'published' && liveNow().includes(POST) && told().length === 0, JSON.stringify([third, status(), told().map((n) => n.headline)]));
  clockAt(0);
  for (const [how, offline] of [['on a live site', null], ['on a site that is offline', ago(5)]]) {
    world();
    host.refuses = true;
    await tick();
    host.refuses = false;
    db.tables.presence_sites[0].offline_at = offline;
    const before = waits(), pressed = await publishNow();
    ok(`D14: Publish now on the post itself takes the line down (${how})`, before === 1 && pressed.status === 200 && status() === 'published' && waits() === 0, JSON.stringify([before, pressed, status(), told().map((n) => n.headline)]));
  }
}

// ═══ E. what is said to wait once a post has gone on or come off ═══
const STUDIO = uuid('5'), BOSS = { agency_id: STUDIO, member_id: uuid('4'), email: 'boss@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: null };
const A = await import(`${P}/agency/routes.ts`);
const { handleCoachHealth } = await import(`${P}/routes/coach.ts`);
const { changeSummary } = await import(`${P}/routes/publish.ts`);
const { writeChangeEvent } = await import(`${P}/lib/provenance.ts`);
const reconcile = () => quiet(() => runReconcileStuckPublishes(50));
/** The same site, looked after by a studio. */
function looked(opts) {
  world(opts);
  Object.assign(db.tables, {
    presence_agencies: [{ id: STUDIO, name: 'Bright Studio', status: 'active' }],
    presence_agency_members: [{ id: BOSS.member_id, agency_id: STUDIO, email: BOSS.email, user_id: uuid('3'), role: 'owner', status: 'active' }],
    presence_agency_clients: [{ site_id: SITE, agency_id: STUDIO, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: ago(60 * 24 * 90), portal_only: false }],
    clients: [{ id: OWNER, name: 'Pine & Pour', email: me.email }],
  });
}
const asked = async (path) => (await (await A.handleAgency(new Request(`https://x.example${path}`), path.split('?')[0], 'GET', BOSS, { kind: 'client', userId: uuid('3'), email: BOSS.email }, {})).json()).data;
/** Every place that says a change waits, asked as the pages ask it. */
const waiting = () => quiet(async () => {
  A.forgetKeptNeeds();
  const finished = db.tables.presence_plan_notices.filter((n) => n.kind === 'site_published' && n.status === 'active').length;
  const list = await asked('/agency/needs-you?fresh=1'), sites = await asked('/agency/sites');
  const coach = (await (await handleCoachHealth(site(), {})).json()).data;
  return {
    home: [...list.rows, ...list.rest].filter((r) => r.kind === 'publish').map((r) => r.what).join(', '),
    sites: sites.filter((s) => s.unpublished_changes).length,
    coach: coach.suggestions.filter((s) => /published yet/.test(s.text)).length,
    next: await changeSummary(SITE),
    bell: finished - list.news.filter((n) => n.kind === 'site_published').length,   // "Published" left out as old news
  };
});
const NOTHING = JSON.stringify({ home: '', sites: 0, coach: 0, next: 'Publishing your site', bell: 0 });
const lineOf = (summary) => said(summary)[0], lastPublish = () => db.tables.presence_publishes.filter((p) => p.status === 'live').sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
{
  // the questions themselves: a person's own change is said by every one of them, and a publish of everything clears it
  looked();
  await quiet(() => writeChangeEvent({ siteId: SITE, entityType: 'location', action: 'update', summary: 'Updated the location', principal: me, fields: ['hours'] }));
  const w = await waiting();
  ok('E1: a change someone saved after the last publish is said to wait, by all of them', w.home === 'changes are sitting unpublished' && w.sites === 1 && w.coach === 1 && /hours/i.test(w.next), JSON.stringify(w));
}
for (const [what, line, go] of [
  ['a post set for later goes on', WENT, async () => { await tick(); }],
  ['a post set for later goes on, and the host finishes it after the run', WENT, async () => { host.state = 'uploading'; await tick(); host.state = 'ready'; clockAt(15); await reconcile(); }],
  ['a post set for later fails, and goes on an hour later', WENT, async () => { host.down = true; await tick(); host.down = false; clockAt(75); await tick(); }],
  ['a post on the site whose mark was missing is marked by the next run', WENT, async () => { db.failMethod.set('presence_posts', 'PATCH'); await tick(); db.failMethod.clear(); clockAt(15); await tick(); }],
  ['Take it off your site', TOOK, async () => { await press(); }],
  ['Take it off your site, and the host finishes it later', TOOK, async () => { host.state = 'uploading'; await press(); host.state = 'ready'; clockAt(15); await reconcile(); }],
  ['Take it off your site is refused, and works an hour later', TOOK, async () => { host.refuses = true; await press(); host.refuses = false; clockAt(65); await press(); }],
  ['a post that is off already goes back to the drafts on the next press', TOOK, async () => { db.failMethod.set('presence_posts', 'PATCH'); await press(); db.failMethod.clear(); clockAt(2); await press(); }],
  ['Publish now', PRESSED, async () => { await publishNow(); }],
  ['Publish now, and the host finishes it later', PRESSED, async () => { host.state = 'uploading'; await publishNow(); host.state = 'ready'; clockAt(15); await reconcile(); }],
  ['Publish now, the host fails it later, and it goes by itself an hour on', WENT, async () => { host.state = 'uploading'; await publishNow(); host.state = 'error'; clockAt(15); await reconcile(); host.state = 'ready'; clockAt(80); await tick(); }],
]) {
  looked(line === PRESSED || /^Publish now/.test(what) ? { post: { status: 'draft', published_at: null } } : {});
  await go();
  const w = await waiting(), l = lineOf(line), p = lastPublish();
  ok(`E2: ${what}: nothing is said to wait, and “Published” isn’t called old news`, JSON.stringify(w) === NOTHING, JSON.stringify(w));
  ok('…and its one line stands just before that publish in the history', said(line).length === 1 && l.created_at < p.created_at && l.created_at > ago(60 * 23), JSON.stringify([said(line).length, l?.created_at, p.created_at]));
  clockAt(0);
}
{
  // one post is on the site already and another's publish fails: marking the first says nothing about the second
  looked();
  db.failMethod.set('presence_posts', 'PATCH');
  await tick();
  db.failMethod.clear();
  db.tables.presence_posts.push({ ...row(), id: uuid('2'), title: 'New menu', slug: 'new-menu', status: 'scheduled', published_at: ago(1) });
  host.down = true;
  clockAt(15);
  await tick();
  const w = await waiting();
  ok('E3: one post is marked while another’s publish fails: nothing is said to wait for a person', status() === 'published' && status(uuid('2')) === 'scheduled' && JSON.stringify(w) === NOTHING, JSON.stringify([status(), status(uuid('2')), w]));
  clockAt(0);
}
for (const [what, line, go] of [['a scheduled post', WENT, () => tick()], ['Publish now', PRESSED, () => publishNow()], ['Take it off', TOOK, () => press()]]) {
  // which publish it was can't be read afterwards: the moment it was asked for stands in, never a later one
  looked(line === PRESSED ? { post: { status: 'draft', published_at: null } } : {});
  dbHook = (u, method) => (method === 'GET' && u.pathname.endsWith('/presence_publishes') && u.searchParams.has('idempotency_key') ? res({ message: 'timeout' }, 500) : null);
  await go();
  dbHook = null;
  const w = await waiting();
  ok(`E4: ${what}, and its publish can’t be read for the line’s date: still nothing is said to wait`, JSON.stringify(w) === NOTHING && said(line).length === 1, JSON.stringify([w, said(line).length]));
}
for (const [what, line, go] of [['a scheduled post', WENT, () => tick()], ['Publish now', PRESSED, () => publishNow()], ['Take it off', TOOK, () => press()]]) {
  // the other side: with the site behind its offline page the post only changes in the draft, and that does wait
  looked(line === PRESSED ? { post: { status: 'draft', published_at: null } } : {});
  db.tables.presence_sites[0].offline_at = ago(30);
  await go();
  const w = await waiting();
  ok(`E5: ${what} on a site that is offline goes out with the next publish, and is said to wait for it`, host.deploys.length === 0 && w.home === 'changes are sitting unpublished' && w.sites === 1 && w.coach === 1 && w.next === line, JSON.stringify([host.deploys.length, w]));
}

// ═══ F. the two looks that finish a publish late ask for every column the post needs ═══
// The stand-in hands back whole rows whatever a read names, so a list one column short showed nowhere here, and on the live
// app a post whose publish ended late would have stayed as it was, with nobody told. Here it hands back what was asked for.
{
  const { publishHistoryRows } = await import(`${P}/routes/publish.ts`);
  db.honourSelect = true;
  for (const [who, look] of [['the 15-minute job', reconcile], ['opening the site’s versions', () => quiet(() => publishHistoryRows(site()))]]) {
    const late = async (begin, ended, opts = {}) => { clockAt(0); world(opts); host.state = 'uploading'; await begin(); host.state = ended; clockAt(15); await look(); };
    await late(() => tick(), 'ready');
    ok(`F1: a post set for later, and the host finishes it late: ${who} marks it, its line just before that publish`, status() === 'published' && said(WENT).length === 1 && lineOf(WENT).created_at < lastPublish().created_at, JSON.stringify([status(), said(WENT).map((l) => l.created_at), lastPublish().created_at]));
    await late(() => press(), 'ready');
    ok(`F2: Take it off your site, and the host finishes it late: ${who} makes it a draft, in the name of whoever pressed`, status(OTHER) === 'draft' && said(TOOK).length === 1 && said(TOOK)[0].actor_user_id === OWNER, JSON.stringify([status(OTHER), said(TOOK).map((l) => l.actor_user_id)]));
    await late(() => publishNow(), 'error', { post: { status: 'draft', published_at: null } });
    ok(`F3: Publish now, and the host fails it late: ${who} sets it to go again, and the owner is told once`, status() === 'scheduled' && told(true).length === 1 && /isn’t on your site yet/.test(told()[0]?.headline || ''), JSON.stringify([status(), told(true).map((n) => n.headline)]));
  }
  db.honourSelect = false;
  clockAt(0);
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ A POST CHANGES ONCE THE SITE HAS (builder item 701): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
unpin();
if (passed !== results.length) Deno.exit(1);
