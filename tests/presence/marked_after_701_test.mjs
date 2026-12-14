// ── Builder item 701: a scheduled post is published only once it went live ─────────────────
//   deno run --allow-read --allow-env tests/presence/marked_after_701_test.mjs
//
// Dec 13 review, report 22 #5 (00-all-findings.md F179, root cause R8): the 15-minute job marked a
// scheduled blog post published (its claim) before putting it live, and when that publish failed the post
// stayed "published" though it never went out, and nothing tried again. Now a failed publish puts it back
// to scheduled, and the site waits out an hour after a failed publish before the next try, so a broken
// site never deploys every quarter hour. Not here (other sessions' files, named in the hand-over note):
// taking a post off the site (routes/blog.ts), and the monthly AI check's and monthly report's claims
// (ops/ai_checks.ts, ops/monthly_report.ts).
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-13T17:00:00.000Z';
pinClock(NOW, { ticking: true });
const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const P = '../../supabase/functions/presence';
const { runDuePosts } = await import(`${P}/ops/scheduled_posts.ts`);
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), POST = uuid('b'), SNAP = uuid('c');
const res = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const world = (extraPublishes = []) => db.reset({
  presence_sites: [{ id: SITE, client_id: uuid('d'), status: 'live', netlify_site_id: 'n1', offline_at: null, template_slug: 'business-classic', template_version: '1.0.0' }],
  presence_publishes: [{ id: uuid('e'), site_id: SITE, status: 'live', snapshot_id: SNAP, created_at: '2026-12-01T00:00:00Z' }, ...extraPublishes],
  presence_snapshots: [{ id: SNAP, site_id: SITE, content: { identity: { business_name: 'Pine & Pour' }, settings: {}, posts: [] }, media_manifest: [], content_contract_version: 1, template_slug: 'business-classic', template_version: '1.0.0', dev_customization: null, draft_settings: null }],
  presence_posts: [{ id: POST, site_id: SITE, title: 'Wine dinner', slug: 'wine-dinner', body_md: 'Five courses.', excerpt: '', status: 'scheduled', published_at: '2026-12-13T16:00:00Z', deleted_at: null, tags: [] }],
  presence_settings: [{ site_id: SITE }], presence_media: [], presence_change_events: [],
});

{
  world();
  let runs = 0;
  const out = await quiet(() => runDuePosts(25, { run: async () => { runs++; return res({ error: 'publish_failed', message: 'The host refused it' }, 502); } }));
  const post = db.tables.presence_posts[0];
  ok('a scheduled post whose publish failed is put back to scheduled, not left "published"', runs === 1 && post.status === 'scheduled' && out.failures === 1 && out.published === 0, JSON.stringify([out, post.status]));
  // the failed publish the pipeline records: the next tick waits out the hour
  world([{ id: uuid('f'), site_id: SITE, status: 'failed', created_at: new Date(Date.parse(NOW) - 10 * 60_000).toISOString() }]);
  let again = 0;
  const wait = await quiet(() => runDuePosts(25, { run: async () => { again++; return res({ data: { status: 'live' } }); } }));
  ok('…and a site whose publish failed in the last hour waits that hour out: no deploy every quarter hour', again === 0 && wait.waiting_sites === 1 && db.tables.presence_posts[0].status === 'scheduled', JSON.stringify(wait));
  world([{ id: uuid('f'), site_id: SITE, status: 'failed', created_at: new Date(Date.parse(NOW) - 70 * 60_000).toISOString() }]);
  const later = await quiet(() => runDuePosts(25, { run: async () => { again++; return res({ data: { status: 'live' } }); } }));
  ok('…an hour on it is tried again, goes live, and only then reads as published', again === 1 && later.live_sites === 1 && db.tables.presence_posts[0].status === 'published', JSON.stringify(later));
}

{
  // PR 702 review S6: a publish that fails before the pipeline (the live copy unreadable) leaves no publish
  // row; the chore notes its own try, so the next tick waits the hour instead of trying every quarter hour
  world();
  db.tables.presence_snapshots = [];   // the live version can't be read
  let runs = 0;
  const first = await quiet(() => runDuePosts(25, { run: async () => { runs++; return res({ data: { status: 'live' } }); } }));
  const next = await quiet(() => runDuePosts(25, { run: async () => { runs++; return res({ data: { status: 'live' } }); } }));
  ok('a publish that fails before the pipeline puts the post back, notes the try, and the next tick waits the hour', runs === 0 && first.failures === 1 && db.tables.presence_posts[0].status === 'scheduled' && next.waiting_sites === 1 && next.failures === 0 && (db.tables.presence_scheduled_runs || []).some((r) => r.run_type === 'scheduled_post' && r.status === 'failed'), JSON.stringify([first, next]));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ MARKED AFTER IT HAPPENS (builder item 701): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
