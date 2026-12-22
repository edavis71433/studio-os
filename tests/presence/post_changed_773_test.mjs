// ── The date a blog post was changed, for Google (builder item 773) ──
// A post's page tells Google when it was published. When its words or its picture differ from the ones that
// are live, it also says when it was changed (dateModified): the moment that change went live. Publishing the
// site again for any other reason leaves the date where it was, and an undo brings back the page as it was.
// Real publish, undo and one-post publish; a stand-in database and a stand-in host. Made-up names.
//   deno run --allow-read --allow-env --allow-net tests/presence/post_changed_773_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.delete('RESEND_API_KEY'); Deno.env.delete('OPS_ALERT_EMAIL');
const db = installFakePostgrest();
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const keep = [console.error, console.warn, console.log]; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { [console.error, console.warn, console.log] = keep; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = hex('a', 1), NEWS = hex('d', 1), HELLO = hex('d', 2), PLATE = hex('b', 1), CUP = hex('b', 2);

// the host: what each deploy put up, the pages as they were sent
const sha1 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const nf = { bytes: new Map(), deploys: [], live: null };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let failPosts = false;   // the read of the posts that are live
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.netlify.com') {
    const p = u.pathname.replace('/api/v1', '');
    if (method === 'GET' && /^\/sites\/[^/]+$/.test(p)) return json({ id: 'nf1', name: 'presence-a', default_domain: 'presence-a.netlify.app', custom_domain: null, state: 'current', published_deploy: nf.live ? { id: nf.live } : null });
    if (method === 'POST' && /^\/sites\/[^/]+\/deploys$/.test(p)) { const b = JSON.parse(init.body), id = `dep${nf.deploys.length + 1}`; nf.deploys.push({ id, files: b.files }); return json({ id, required: [...new Set(Object.values(b.files))].filter((d) => !nf.bytes.has(d)) }); }
    if (method === 'PUT' && /^\/deploys\/[^/]+\/files\//.test(p)) { const bytes = new Uint8Array(await new Response(init.body).arrayBuffer()); nf.bytes.set(await sha1(bytes), bytes); return json({}); }
    if (method === 'GET' && /^\/deploys\/[^/]+$/.test(p)) { nf.live = p.split('/').pop(); return json({ id: nf.live, state: 'ready' }); }
    return json({}, 404);
  }
  if (u.pathname.startsWith('/storage/v1/')) return new Response(new TextEncoder().encode(`img:${u.pathname}:${u.search}`), { status: 200 });
  // the stand-in database answers whole rows; the real one answers the part of the column that was asked for
  if (u.searchParams.get('select') === 'posts:content->posts') return failPosts ? json({ message: 'boom' }, 500) : json((await (await pg(url, init)).json()).map((r) => ({ posts: r.content?.posts ?? null })));
  return pg(url, init);
};
const { handlePublish, handleRestore, runPipeline } = await import('../../supabase/functions/presence/routes/publish.ts');
const { publishPostsOnly } = await import('../../supabase/functions/presence/lib/post_publish.ts');

const DAY = 86_400_000, START = Date.parse('2026-11-02T18:00:00Z');
let restoreClock = pinClock(START);
const on = (day) => { restoreClock(); restoreClock = pinClock(START + day * DAY); return new Date(START + day * DAY).toISOString(); };
const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const post = (id, title, slug, more = {}) => ({ id, site_id: SITE, title, slug, body_md: `${title}, as first written.`, excerpt: '', hero_media_id: null, status: 'published', published_at: '2026-10-01T17:00:00+00:00', noindex: false, tags: [], category: '', author: '', deleted_at: null, ...more });
db.reset({
  presence_sites: [{ id: SITE, client_id: 'client-a', status: 'ready', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: 'sample-cafe.example', netlify_site_id: 'nf1', edition: 'presence' }],
  presence_identity: [{ site_id: SITE, business_name: 'Sample Cafe', tagline: 'Good food', description: 'A neighbourhood cafe.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
  presence_locations: [{ id: hex('f', 1), site_id: SITE, address_line1: '1 Main St', city: 'Town', region: 'CA', postal_code: '90000', country: 'US', timezone: 'America/Los_Angeles', hours, holiday_exceptions: [], temporarily_closed: false, created_at: '2026-01-01T00:00:00Z' }],
  presence_offerings: [{ id: hex('c', 1), site_id: SITE, name: 'Soup', category: 'Mains', description: '', price_text: '$9', media_id: null, is_visible: true, sort_order: 0, deleted_at: null, created_at: '2026-01-01T00:00:00Z' }],
  presence_testimonials: [], presence_faqs: [], presence_redirects: [], presence_dev_customizations: [], presence_reviews: [],
  presence_posts: [post(NEWS, 'News from the kitchen', 'news'), post(HELLO, 'Hello there', 'hello')],
  presence_media: [PLATE, CUP].map((id, i) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/photo-${i}.jpg`, alt_text: `Photo ${i}`, mime: 'image/jpeg', width: 1600, height: 1000, focal_x: null, focal_y: null, deleted_at: null })),
  presence_settings: [{ site_id: SITE, category_order: [], nav: null, blocks: [], pages: [], post_categories: [], post_authors: [] }],
  presence_content_library: [], presence_publishes: [], presence_snapshots: [], presence_change_events: [], presence_page_locks: [], presence_plan_notices: [], presence_scheduled_publishes: [],
});
const OWNER = { kind: 'client', userId: 'u1', email: 'owner@example.com' };
const siteRow = () => ({ ...db.tables.presence_sites[0] });
const said = async (r) => ({ status: r.status, body: await r.json() });
const publish = () => quiet(async () => said(await handlePublish(null, siteRow(), OWNER, {})));
const fileOf = (path, d = nf.deploys[nf.deploys.length - 1]) => new TextDecoder().decode(nf.bytes.get(d.files[path]) || new Uint8Array());
const pageOf = (slug, d) => fileOf(`/updates/${slug}/index.html`, d);
const ld = (slug, d) => { for (const m of pageOf(slug, d).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) for (const x of [JSON.parse(m[1])].flat()) if (x['@type'] === 'BlogPosting') return x; return null; };
const row = (id) => db.tables.presence_posts.find((p) => p.id === id);
const tagline = (t) => { db.tables.presence_identity[0].tagline = t; };
const lastPublish = () => db.tables.presence_publishes[db.tables.presence_publishes.length - 1];

const first = await publish();
ok('a first publish says when each post was published, and no date it was changed', first.status === 200 && ld('news')?.datePublished === '2026-10-01T17:00:00+00:00' && !('dateModified' in (ld('news') || {})) && !('dateModified' in (ld('hello') || {})), JSON.stringify([first, ld('news')]).slice(0, 300));

on(1); tagline('Good food, all day'); await publish();
ok('publishing the site for something else leaves both posts as they were', nf.deploys.length === 2 && !('dateModified' in ld('news')) && !('dateModified' in ld('hello')), JSON.stringify(ld('news')));
const before = { page: pageOf('news'), id: lastPublish().id };

const changed = on(2); row(NEWS).body_md = 'News from the kitchen, with a new recipe.'; await publish();
ok('a post whose words changed says when', ld('news')?.dateModified === changed, JSON.stringify(ld('news')));
ok('…keeps the date it was published', ld('news')?.datePublished === '2026-10-01T17:00:00+00:00');
ok('…and the other post, which didn\'t change, says nothing of it', !('dateModified' in ld('hello')), JSON.stringify(ld('hello')));
const edited = { page: pageOf('news'), id: lastPublish().id };

on(3); tagline('Good food, every day'); row(NEWS).updated_at = new Date().toISOString(); await publish();
ok('the next publish of the site doesn\'t move it, though the post was saved again with the same words', nf.deploys.length === 4 && ld('news')?.dateModified === changed, JSON.stringify(ld('news')));
ok('…and nothing is sent again when nothing changed', await (async () => { const n = nf.deploys.length; const r = await publish(); return r.status === 200 && nf.deploys.length === n; })(), String(nf.deploys.length));

const picture = on(4); row(HELLO).hero_media_id = PLATE; await publish();
ok('a new picture on a post is a change of the post', ld('hello')?.dateModified === picture && ld('news')?.dateModified === changed, JSON.stringify([ld('hello'), ld('news')]).slice(0, 400));
on(5); db.tables.presence_media[0].alt_text = 'Our best plate'; await publish();
ok('…its description isn\'t', ld('hello')?.dateModified === picture, JSON.stringify(ld('hello')));

// ═══ an undo brings back the pages as they were ═══
const undo = (id) => quiet(async () => said(await handleRestore(new Request('http://x/restore', { method: 'POST', body: JSON.stringify({ publish_id: id }) }), siteRow(), OWNER, {})));
on(6); await undo(before.id);
ok('undone to the version before the change: the post\'s page is the very same one', pageOf('news') === before.page && !('dateModified' in ld('news')));
on(7); await undo(edited.id);
ok('…and back to the version with it: the very same one, with the date it had', pageOf('news') === edited.page && ld('news')?.dateModified === changed);

// ═══ one post published on its own ═══
const alone = on(8); row(HELLO).title = 'Hello again'; row(HELLO).hero_media_id = null;
await quiet(() => publishPostsOnly(siteRow(), OWNER, { add: [HELLO] }, 'Updated the blog post', {}, runPipeline));
ok('one post published on its own says when it was changed, and the others keep theirs', ld('hello')?.dateModified === alone && ld('news')?.dateModified === changed, JSON.stringify([ld('hello'), ld('news')]).slice(0, 400));

// ═══ a publish set for later ═══
{
  const { handleScheduleCreate } = await import('../../supabase/functions/presence/routes/commercial.ts');
  const { runDuePublishes } = await import('../../supabase/functions/presence/ops/scheduler.ts');
  tagline('Good food, holiday hours');
  const set = await quiet(async () => said(await handleScheduleCreate(new Request('http://x/schedule', { method: 'POST', body: JSON.stringify({ kind: 'publish', scheduled_for: new Date(Date.now() + 3_600_000).toISOString() }) }), siteRow(), OWNER, {})));
  Object.assign(db.tables.presence_scheduled_publishes[0] || {}, { status: 'pending', fired_at: null, last_error: '' });   // the columns' own defaults
  const n = nf.deploys.length; on(8.5); await quiet(() => runDuePublishes());
  ok('a publish set for later goes out with the posts that are live, and the dates they have', set.status === 200 && nf.deploys.length === n + 1 && fileOf('/index.html').includes('holiday hours') && ld('hello')?.dateModified === alone && ld('news')?.dateModified === changed, JSON.stringify([set, db.tables.presence_scheduled_publishes, ld('hello')]).slice(0, 500));
}

// ═══ what is no change, and a date that would make no sense ═══
{
  row(NEWS).body_md = '  News from the kitchen,   with a new recipe.\n'; row(NEWS).tags = ['recipes']; on(8.7); await publish();
  ok('other spaces in its words, or a tag, aren\'t a change of the post', ld('news')?.dateModified === changed && pageOf('news').includes('recipes'), JSON.stringify(ld('news')));
  const { postLd } = await import('../../supabase/functions/presence/lib/post_render.ts');
  const of = (published_at, changed_at) => postLd({ baseUrl: 'https://sample-cafe.example' }, 'Sample Cafe', { id: NEWS, title: 'News', slug: 'news', body_md: 'Hi.', published_at, changed_at });
  ok('a post given a later date than its last change says only the day it was published', !('dateModified' in of('2026-12-24T17:00:00+00:00', changed)) && of('2026-10-01T17:00:00+00:00', changed).dateModified === changed);
}

// ═══ what is live can't be read ═══
on(9); tagline('Good food for all'); failPosts = true; const r = await publish(); failPosts = false;
ok('the posts that are live couldn\'t be read: the site still goes out, and no post claims a date', r.status === 200 && !('dateModified' in ld('news')) && !('dateModified' in ld('hello')) && ld('news')?.datePublished === '2026-10-01T17:00:00+00:00', JSON.stringify([r, ld('news')]).slice(0, 300));
restoreClock();

const passed = results.filter(Boolean).length;
console.log(`\n════ A POST'S CHANGED DATE, ITEM 773: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
