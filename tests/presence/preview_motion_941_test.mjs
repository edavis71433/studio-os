// ── Builder item 941 (the second grading of Dec 22 2026): the motion, seen before publishing ──
// Preview says "See this page the way a visitor will", but it drew the page with the motion left out,
// as the editor's canvas does on purpose: only the shared draft link and the live site moved. Now the
// server draws a page with its motion when Preview asks for it (&motion=1). Everything that doesn't ask
// (the canvas, the Overview, the pictures in Versions, a site's card) is still as before, and neither
// is ever handed the other's drawing. The real handlers against the shared in-memory PostgREST; the
// page's half is tests/e2e/preview-motion-941.spec.ts.
//   deno run --allow-read --allow-env --allow-net tests/presence/preview_motion_941_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-22T12:00:00Z');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), U = uuid('3');
const db = installFakePostgrest();
const P = '../../supabase/functions/presence';
const V = await import(`${P}/routes/preview.ts`);
const PUB = await import(`${P}/routes/publish.ts`);
const AG = await import(`${P}/agency/sites.ts`);
const PE = await import(`${P}/routes/preview_env.ts`);
const { previewCache } = await import(`${P}/lib/preview_cache.ts`);
const { MOTION_CSS, MOTION_JS } = await import(`${P}/lib/site_motion.ts`);

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const site = { id: SITE, client_id: 'client-a', status: 'live', last_published_at: null, template_slug: 'aurora', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const base = 'https://fn.test/functions/v1/presence';
const words = (i) => ({ type: 'richtext', title: `Part ${i}`, body: 'We mow, edge and tidy up.' });
const world = (tokens, extra = {}) => { previewCache.invalidateSite(SITE); db.reset({
  presence_sites: [{ ...site }],
  presence_identity: [{ site_id: SITE, business_name: 'Greenway Lawn Co', tagline: 'Lawns cut on Tuesday', description: 'Mowing and edging.', phone: '', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
  presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_media: [],
  presence_dev_customizations: tokens ? [{ site_id: SITE, theme_tokens: tokens, custom_css: '', custom_html: '' }] : [],
  presence_settings: [{ site_id: SITE, blocks: [words(1), words(2), words(3)], pages: [], nav: [] }],
  presence_snapshots: [], presence_launches: [], presence_publishes: [], presence_change_events: [], presence_deleted_pages: [], presence_scheduled_publishes: [], presence_sales_templates: [], ...extra,
}); };
const setTokens = (t) => { db.tables.presence_dev_customizations = t ? [{ site_id: SITE, theme_tokens: t, custom_css: '', custom_html: '' }] : []; };
const draw = async (q) => { const r = await V.handlePreview(new Request(`${base}/preview?${q}`), site, {}); return { status: r.status, hit: r.headers.get('X-Presence-Preview-Cache'), html: await r.text() }; };
const moves = (html, m) => html.includes(`<style id="dds-motion">${MOTION_CSS[m]}`) && html.includes(`<script id="dds-motion-js">${MOTION_JS}</script>`);
const still = (html) => !/dds-motion|dds-rise|dds-in|dds-zoom/.test(html);
const DRAFT = 'version=draft&page=/';

// ═══ A. Preview plays the motion the owner picked; whatever doesn't ask stays still ═══
for (const m of ['gentle', 'slide', 'scale', 'zoom']) {
  world({ motion: m });
  const visitor = await draw(DRAFT + '&motion=1'), canvas = await draw(DRAFT);
  ok(`A ${m}: Preview’s page has the motion, whole`, visitor.status === 200 && moves(visitor.html, m), visitor.html.slice(-300));
  ok(`A ${m}: the canvas’s page has none of it`, canvas.status === 200 && still(canvas.html));
}
{
  // asked for one after the other, either way round and again from the kept drawings
  world({ motion: 'slide' });
  const seen = []; for (const q of [DRAFT, DRAFT + '&motion=1', DRAFT, DRAFT + '&motion=1', DRAFT]) { const r = await draw(q); seen.push([q.endsWith('motion=1') ? moves(r.html, 'slide') : still(r.html), r.hit]); }
  ok('A5: each gets its own drawing, kept ones too: never the other’s', seen.every(([right]) => right) && seen.map(([, hit]) => hit).join() === 'miss,miss,hit,hit,hit', JSON.stringify(seen));
}

// ═══ B. a site with no motion: Preview and the canvas are the very same page, drawn once ═══
{
  world({ accent: '#335577' });
  const canvas = await draw(DRAFT), visitor = await draw(DRAFT + '&motion=1');
  ok('B1: with no motion picked, asking for it changes nothing, and the kept drawing serves both', still(visitor.html) && visitor.html === canvas.html && canvas.hit === 'miss' && visitor.hit === 'hit');
  setTokens(null);
  ok('B2: nor on a site with no style settings at all', still((await draw(DRAFT + '&motion=1')).html));
  setTokens({ motion: 'bounce' });
  ok('B3: a motion there isn’t is no motion', still((await draw(DRAFT + '&motion=1')).html));
}

// ═══ C. a kept version plays its own motion, not the draft's ═══
{
  world({ motion: 'scale' });
  await PUB.handleCheckpointSave(new Request(`${base}/publishes/checkpoints`, { method: 'POST', body: JSON.stringify({ name: 'Before spring' }), headers: { 'Content-Type': 'application/json' } }), site, owner, {});
  const launch = db.tables.presence_launches.at(-1);
  setTokens({ motion: 'zoom' });
  const kept = await draw(`launch_id=${launch?.id}&page=/&motion=1`), picture = await draw(`launch_id=${launch?.id}&page=/`);
  ok('C1: the version’s page has the motion it was saved with', kept.status === 200 && moves(kept.html, 'scale') && !kept.html.includes('dds-zoom'), `${kept.status} ${kept.html.slice(0, 120)}`);
  ok('C2: its picture in Versions stays still', picture.status === 200 && still(picture.html));
}

// ═══ D. the others: a site's card stays still, the shared draft link moves as it did ═══
{
  world({ motion: 'zoom' });
  await draw(DRAFT + '&motion=1');
  const card = await AG.renderThumb(site);
  ok('D1: a site’s card is a still picture, whatever was drawn before it', !!card && still(card.html));
  await PUB.handleCheckpointSave(new Request(`${base}/publishes/checkpoints`, { method: 'POST', body: JSON.stringify({ name: 'Shared' }), headers: { 'Content-Type': 'application/json' } }), site, owner, {});
  const shared = await PE.renderSnapshotPage(SITE, db.tables.presence_snapshots.at(-1).id, '/', 'https://app.example/draft.html?p=');
  ok('D2: the shared draft link moves, as it did', shared.status === 200 && moves(shared.html, 'zoom'), `${shared.status} ${shared.html.slice(0, 120)}`);
}

console.log(`\n════ BUILDER ITEM 941: PREVIEW PLAYS THE MOTION: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
