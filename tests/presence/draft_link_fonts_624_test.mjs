// ── The draft link's fonts arrive with the page (builder item 624) ───────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/draft_link_fonts_624_test.mjs
// Seen on the main-site draft, Dec 6 2026: a page drawn for a shared draft link asked for its
// fonts at once (item 308's preloads), but each preload pointed at the draft viewer itself,
// draft.html?…&page=/fonts/library/…, because the draft's link rewrite takes every address that
// starts with "/". The browser fetched the viewer page instead of the font, and the words
// waited until the font rules asked again. Published pages were right: their fonts are their
// own. Here the draft is drawn through each door a person can open it by, on the in-memory
// database, and every font the page asks for must come from the app, which serves the files.
Deno.env.set('APP_URL', 'https://app.example.test');
Deno.env.set('PREVIEW_LINK_SECRET', 'secret-624');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-06T12:00:00Z');   // the snapshot's day; the timed link's expiry reads this clock
const db = installFakePostgrest({});
const PE = await import('../../supabase/functions/presence/routes/preview_env.ts');
const { absoluteLibraryFonts } = await import('../../supabase/functions/presence/lib/preview_env.ts');
const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { signPreviewToken } = await import('../../supabase/functions/presence/lib/preview_link.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };

const APP = 'https://app.example.test';
const SITE = '62462462-4624-4624-8624-624624624624', SNAP = '62462462-4624-4624-8624-000000000624';
const TOKEN = 'f0e1d2c3b4a5968778695a4b3c2d1e0f';
const fixture = JSON.parse(Deno.readTextFileSync(new URL('../../supabase/functions/presence/templates/business-classic/1.0.0/fixture.json', import.meta.url)));
const content = structuredClone(fixture.content);
content.settings = { ...content.settings, pages: [{ slug: 'our-work', title: 'Our work', blocks: [{ type: 'richtext', title: 'Our work', body: 'Gardens we planted.' }] }],
  nav: [{ label: 'Home', href: '/' }, { label: 'Our work', href: '/our-work/' }] };
// the style names two fonts from the library, as the main-site draft does
const dev = { theme_tokens: { font_display: "'Playfair Display', Georgia, serif", font_body: 'Inter, system-ui, sans-serif' }, custom_css: '', custom_html: '' };
const site = { id: SITE, status: 'draft', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', netlify_site_id: null, custom_domain: null, last_published_at: null };
db.reset({
  presence_sites: [site],
  presence_snapshots: [{ id: SNAP, site_id: SITE, content, media_manifest: [], content_contract_version: fixture.content_contract_version, template_slug: 'business-classic', template_version: '1.0.0', created_at: '2026-12-06T12:00:00Z', dev_customization: dev }],
  presence_site_preview: [{ site_id: SITE, token: TOKEN, snapshot_id: SNAP, password_hash: null }],
});

const FILES = ['playfair-display-400', 'playfair-display-700', 'inter-400', 'inter-700'];
// builder item 602: a page asks at once only for its first screen's files: the heading face, the body regular and bold
const FIRST = ['playfair-display-700', 'inter-400', 'inter-700'];
const preloads = (html) => [...html.matchAll(/<link rel="preload" as="font"[^>]*href="([^"]*)"[^>]*>/g)].map((m) => m[1]);
const faces = (html) => [...html.matchAll(/src:url\(([^)]*)\) format\('woff2'\)/g)].map((m) => m[1]);
function fontsFromTheApp(name, html) {
  const pre = preloads(html), urls = faces(html);
  ok(`${name}: the page asks for its first screen's three font files at once`, pre.length === 3, JSON.stringify(pre));
  ok(`${name}: …each from the app, which serves the files`, FIRST.every((f) => pre.includes(`${APP}/fonts/library/${f}.woff2`)), JSON.stringify(pre));
  ok(`${name}: …and none from the draft viewer`, !pre.some((u) => u.includes('draft.html') || u.includes('page=')), JSON.stringify(pre));
  ok(`${name}: the font rules name the same files, so the preloads are used`, urls.length === 4 && pre.every((u) => urls.includes(u)), JSON.stringify(urls));
  ok(`${name}: a link to another page still stays inside the draft`, html.includes(`draft.html?`) && html.includes(encodeURIComponent('/our-work/')));
}

// ═══ A. the rule ═══
ok('A1: a preload is pointed at the app like the font rules are',
  absoluteLibraryFonts(`<link rel="preload" as="font" type="font/woff2" href="/fonts/library/inter-400.woff2" crossorigin><style>@font-face{src:url(/fonts/library/inter-400.woff2) format('woff2')}</style>`, `${APP}/`)
  === `<link rel="preload" as="font" type="font/woff2" href="${APP}/fonts/library/inter-400.woff2" crossorigin><style>@font-face{src:url(${APP}/fonts/library/inter-400.woff2) format('woff2')}</style>`);
ok('A2: every other address is left as it was', absoluteLibraryFonts('<a href="/about/">About</a><link rel="icon" href="/favicon.png"><link rel="preload" href="https://cdn.example/fonts/library/a.woff2">', APP)
  === '<a href="/about/">About</a><link rel="icon" href="/favicon.png"><link rel="preload" href="https://cdn.example/fonts/library/a.woff2">');

// ═══ B. each door the draft opens by ═══
{
  const r = await PE.handlePublicPreviewOpen(new Request(`http://x/p/${TOKEN}`, { method: 'POST', body: JSON.stringify({ page: '/' }) }), TOKEN, {});
  const html = String((await r.json())?.data?.html || '');
  ok('B0: the lasting draft link draws Home', r.status === 200 && html.includes('</html>'));
  fontsFromTheApp('B lasting link', html);
}
{
  const tok = await signPreviewToken({ site_id: SITE, exp: Math.floor(Date.now() / 1000) + 600, scope: 'preview' }, 'secret-624');
  const r = await PE.handleSignedPreview(new Request(`http://x/p/s/${tok}?embed=1&page=%2Four-work%2F`), tok, {});
  const html = await r.text();
  ok('C0: the timed draft link draws an inner page', r.status === 200 && html.includes('Gardens we planted.'));
  fontsFromTheApp('C timed link', html);
}
{
  const out = await PE.renderSnapshotPage(SITE, SNAP, '/', `${APP}/client-portal.html?draft=${SNAP}&page=`);
  ok('D0: the client portal\'s look at the draft draws Home', out.status === 200);
  const pre = preloads(out.html);
  ok('D: the portal\'s draft view asks for the fonts from the app too', pre.length === 3 && pre.every((u) => u.startsWith(`${APP}/fonts/library/`)), JSON.stringify(pre));
}

// ═══ E. the published site is as it was ═══
{
  const files = await renderSnapshot({ content, content_contract_version: fixture.content_contract_version, template_slug: 'business-classic', template_version: '1.0.0', created_at: '2026-12-06T12:00:00Z', dev_customization: dev }, { baseUrl: 'https://garden.example' });
  const pre = preloads(String(files['index.html'] || ''));
  ok('E: a published page still asks for its own copy of each first-screen font', pre.length === 3 && FIRST.every((f) => pre.includes(`/fonts/library/${f}.woff2`)), JSON.stringify(pre));
}

restoreClock();
console.log(`\n════ THE DRAFT LINK'S FONTS (item 624): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
