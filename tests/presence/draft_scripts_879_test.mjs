// ── Menu, the gallery and the slideshow work in every look at a draft (builder item 879) ──
//   deno run --allow-read --allow-write --allow-env --allow-net tests/presence/draft_scripts_879_test.mjs [--update-fixtures]
// A published page links two files of its own: its stylesheet and the site's script (the phone menu, the
// gallery's zoom view, the slideshow's arrows, the footer's year). A look at a draft hands over one page
// and nothing beside it, so both have to be written into it. The styles were, in five places; the script
// never was. The page asked the app's address for /assets/site-….js, got a 404, and Menu did nothing in
// the app's Preview, on a shared link or on a phone, which is where a first client opens their site.
// Here a draft is opened through every door there is, on the in-memory database, by the real routes.
// The presses themselves are tests/e2e/draft-looks-879.spec.ts, on the draft this test keeps for it (G, --update-fixtures).
Deno.env.set('APP_URL', 'https://app.example.test');
Deno.env.set('PREVIEW_LINK_SECRET', 'secret-879');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-13T12:00:00Z');   // the fixtures hold calendar dates
const db = installFakePostgrest();
const lib = '../../supabase/functions/presence/lib/', routes = '../../supabase/functions/presence/routes/';
const V = await import(routes + 'preview.ts');
const PE = await import(routes + 'preview_env.ts');
const CD = await import(routes + 'client_drafts.ts');
const DELIVERY = await import(routes + 'client_delivery.ts');
const P = await import(routes + 'publish.ts');
const C = await import(routes + 'commercial.ts');
const L = await import(routes + 'launches.ts').catch(() => null);
const SITES = await import('../../supabase/functions/presence/agency/sites.ts');
const { samplePage } = await import(lib + 'kind_samples.ts');
const { framePage } = await import(lib + 'draft_preview.ts');
const { SITE_JS, SITE_JS_PATH } = await import(lib + 'template_kit.ts');
const { waitForDomain } = await import(lib + 'built_in_address.ts');
const { signPreviewToken } = await import(lib + 'preview_link.ts');
const ONE = await import(lib + 'page_in_one.ts').catch(() => ({}));

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, String(note).slice(0, 400)); } };

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), AGENCY = uuid('b'), CUSTOMER = uuid('c'), PROJECT = uuid('d'), APPROVAL = uuid('e'), U = uuid('3');
const TOKEN = 'f0e1d2c3b4a5968778695a4b3c2d1e0f';
const cors = {};
const site = { id: SITE, client_id: CUSTOMER, status: 'live', last_published_at: null, template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const get = (path) => new Request(`https://fn.test/functions/v1/presence${path}`);
const post = (path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'Content-Type': 'application/json' } });
const T = () => db.tables;
db.reset({
  presence_sites: [{ ...site }],
  presence_identity: [{ site_id: SITE, business_name: 'Greenway Lawn Co', tagline: 'Lawns cut weekly', description: 'Mowing and edging.', phone: '', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
  presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_dev_customizations: [], presence_media: [],
  presence_settings: [{ site_id: SITE, blocks: [{ type: 'richtext', title: 'Welcome', body: 'We cut lawns.' }], pages: [{ slug: 'our-work', title: 'Our work', blocks: [{ type: 'richtext', title: 'Our work', body: 'Lawns we cut.' }] }], nav: [] }],
  presence_snapshots: [], presence_launches: [], presence_publishes: [], presence_change_events: [], presence_deleted_pages: [], presence_scheduled_publishes: [], presence_sales_templates: [],
  presence_section_comments: [], presence_site_preview: [],
  presence_service_links: [{ id: uuid('1'), agency_site_id: AGENCY, project_id: PROJECT, customer_client_id: CUSTOMER, customer_site_id: SITE, status: 'active' }],
});

// one version kept (an earlier publish, live since), one publish waiting, one redesign put by, all of today's draft
await P.handleCheckpointSave(post('/publishes/checkpoints', { name: 'Spring look' }), site, owner, cors);
const SNAP = T().presence_snapshots.at(-1).id, LAUNCH = T().presence_launches.at(-1).id;
T().presence_publishes.push({ id: uuid('9'), site_id: SITE, kind: 'publish', status: 'live', change_summary: 'Published', version_label: '', created_at: '2026-12-08T12:00:00Z', completed_at: '2026-12-08T12:00:00Z', snapshot_id: SNAP, actor_kind: 'client' });
const set = await (await C.handleScheduleCreate(post('/schedule', { scheduled_for: '2026-12-16T12:00:00Z', kind: 'publish', note: '' }), site, owner, cors)).json();
const WAITING = T().presence_scheduled_publishes.find((x) => x.id === set?.data?.id); if (WAITING) WAITING.status ??= 'pending';
T().presence_site_preview = [{ site_id: SITE, token: TOKEN, snapshot_id: SNAP, password_hash: null }];
T().presence_projects = [{ id: PROJECT, site_id: AGENCY, client_visible: true, deleted_at: null }];   // shown to the client, as a draft asks since builder 954
T().presence_approvals = [{ id: APPROVAL, site_id: AGENCY, project_id: PROJECT, subject_type: 'website', subject_id: SNAP, title: 'Your website draft', status: 'pending', content_hash: 'h', client_visible: true, deleted_at: null, created_at: '2026-12-12T12:00:00Z' }];

// ── what a drawn page holds ──
const scripts = (html) => [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].map((m) => ({ attrs: m[1], code: m[2] }));
const runs = (html) => scripts(html).filter((s) => !/\bsrc=/.test(s.attrs) && !/\btype="application\//.test(s.attrs)).map((s) => s.code);
const missing = (html) => [...html.matchAll(/\b(?:src|href)="(\/assets\/[^"]*)"/g)].map((m) => m[1]);
/** The page a person is looking at can run the site's own script: it is in the page, once, after everything it reads. */
function carriesTheScript(name, html) {
  const own = runs(html).filter((c) => c === SITE_JS);
  ok(`${name}: the site’s own script is in the page, once`, own.length === 1, `${own.length} of ${runs(html).length} scripts`);
  ok(`${name}: it asks the app for no file of the site’s`, missing(html).length === 0, JSON.stringify(missing(html)));
  const at = html.indexOf(SITE_JS);
  ok(`${name}: it comes after everything it reads (as a deferred file runs)`, at > 0 && at > html.lastIndexOf('</main>') && at > html.lastIndexOf('</footer>') && at > html.lastIndexOf('class="credit-year"'), String(at));
  ok(`${name}: the styles are still in it`, /<style>[^<]*\.menu-btn/.test(html) || html.includes('.site-menu'), '');
}
const isAPicture = (name, html) => {
  ok(`${name}: a picture carries no site script, and asks for none`, !html.includes(SITE_JS.slice(0, 80)) && !scripts(html).some((s) => /\/assets\//.test(s.attrs)) && missing(html).length === 0, JSON.stringify(missing(html)));
  ok(`${name}: …and keeps its styles`, html.includes('.site-menu'));
};

// ═══ A. the app's Preview, and Look on each kind of version ═══
const preview = async (q) => { const r = await V.handlePreview(get('/preview?' + q), site, cors); return { status: r.status, html: await r.text() }; };
for (const [name, q] of [
  ['Preview, the draft', 'version=draft&page=/'],
  ['Preview, a page of the owner’s own', 'version=draft&page=/our-work/'],
  ['Preview, the live site', 'version=live&page=/'],
  ['Look, an earlier version', `publish_id=${uuid('9')}&page=/`],
  ['Look, a publish that waits', `scheduled_id=${WAITING?.id}&page=/`],
  ['Look, a redesign put by', `launch_id=${LAUNCH}&page=/`],
  ['Preview, another look tried on', 'version=draft&page=/&template=aurora'],
]) {
  const r = await preview(q);
  ok(`${name}: it draws`, r.status === 200 && r.html.includes('</html>'), r.html.slice(0, 200));
  carriesTheScript(name, r.html);
}

// ═══ B. the private links: the lasting one, and the timed one behind Share and On my phone ═══
{
  const r = await PE.handlePublicPreviewOpen(new Request(`http://x/p/${TOKEN}`, { method: 'POST', body: JSON.stringify({ page: '/' }) }), TOKEN, {});
  carriesTheScript('The lasting link', String((await r.json())?.data?.html || ''));
  const tok = await signPreviewToken({ site_id: SITE, exp: Math.floor(Date.now() / 1000) + 600, scope: 'preview' }, 'secret-879');
  for (const [name, page] of [['On my phone, the timed link', '/'], ['The timed link, an inner page', '/our-work/']]) {
    const t = await PE.handleSignedPreview(new Request(`http://x/p/s/${tok}?embed=1&page=${encodeURIComponent(page)}`), tok, {});
    const html = await t.text();
    carriesTheScript(name, html);
    ok(`${name}: the panel for notes is still there`, html.includes('id="presence-feedback-panel"'));
  }
}

// ═══ C. the client portal: the draft they approve, and Home's small picture of it ═══
const fingerprint = async (text) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))));
{
  const r = await CD.handleClientDraft(get(`/client/approvals/${APPROVAL}/draft`), site, owner, APPROVAL, cors);
  const html = String((await r.json())?.data?.html || '');
  ok('The portal’s draft: it draws', r.status === 200 && html.includes('</html>'));
  carriesTheScript('The portal’s draft', html);
  // the rule: the first thing in the head, naming the scripts that may run, each by its fingerprint
  const first = /<head>(<meta http-equiv="Content-Security-Policy" content="([^"]*)">)/.exec(html), rule = first?.[2] || '';
  const named = [...rule.matchAll(/'sha256-([^']+)'/g)].map((m) => m[1]);
  const allowed = [];
  for (const code of runs(html)) if (named.includes(await fingerprint(code))) allowed.push(code);
  ok('The portal’s draft: a rule at the very top says which scripts may run', !!first, html.slice(0, 200));
  ok('…by fingerprint: never every script, a place on the web, or a line written into the page', named.length === 2 && !/unsafe|https?:|\*|'self'|data:/.test(rule), rule);
  ok('…the site’s own script is one of the two', allowed.includes(SITE_JS));
  ok('…the other is the few lines that follow its links, and nothing else on the page is named', allowed.length === 2 && allowed.some((c) => c !== SITE_JS && c.includes('ddsDraftPage')), String(allowed.length));
  ok('…its links still name the draft’s own pages', html.includes('href="#dds-draft-page=%2F'));
  const t = await DELIVERY.handleClientWebsiteThumb(get('/client/website-thumb'), site, owner, cors);
  const small = String((await t.json())?.data?.html || '');
  ok('The portal’s small picture: it draws', t.status === 200 && small.includes('</html>'), String(t.status));
  isAPicture('The portal’s small picture', small);
}

// ═══ D. the pictures and samples, which run nothing ═══
{
  const thumb = await SITES.renderThumb({ ...site, last_published_at: null });
  isAPicture('Sites’ small picture', String(thumb?.html || ''));
  isAPicture('A sample, full size', String(await samplePage('beauty', 'business-classic')));
  const { renderSnapshot } = await import(lib + 'render.ts');
  const kept = T().presence_snapshots.at(-1);
  const files = await renderSnapshot({ content: kept.content, content_contract_version: 1, template_slug: 'business-classic', template_version: '1.0.0', created_at: '2026-12-13T12:00:00Z' }, { baseUrl: 'https://example.com' });
  isAPicture('+ New site’s draft', String(framePage(files, 'index.html')));

  // ═══ E. the one helper ═══
  const one = ONE.pageInOne || (() => '');
  // the script a site with no domain carries (lib/built_in_address.ts) is about a published site's address: never a draft's
  const waiting = waitForDomain(files, 'https://presence-aaaaaaaaaaaa.netlify.app');
  const extra = Object.keys(waiting).filter((k) => /^assets\/no-domain-/.test(k));
  const drawn = one(String(waiting['index.html']), waiting, 'page');
  ok('E: a published site with no domain has its waiting script beside it (the check below means something)', extra.length === 1);
  ok('E: …which is never written into a page', !drawn.includes(String(waiting[extra[0]])) && runs(drawn).filter((c) => c === SITE_JS).length === 1);
  // a script goes in as written, whatever it says
  const said = 'var a="</script><b>$& $1 $` $$</b>",b=/<\\/script>/.test("</SCRIPT>".toLowerCase()),c="<!-- <script>";';
  const page = `<!DOCTYPE html><html><head><link rel="stylesheet" href="/assets/site-0a.css"></head><body><main></main><script src="/assets/site-0b.js" defer></script>\n</body></html>`;
  const put = one(page, { 'assets/site-0a.css': 'a::after{content:"$&"}', 'assets/site-0b.js': said }, 'page');
  const code = runs(put);
  // builder item 918: the lines that answer a press come after it (tests/presence/draft_presses_918_test.mjs)
  ok('E: a script that says "</script>" stays one script', code.length === 2 && scripts(put).length === 2 && code[1].includes('This works once') && put.trimEnd().endsWith('</script></body></html>'), put.slice(-200));
  const value = (js) => { try { return new Function(`${js};return JSON.stringify([a,b,c])`)(); } catch (e) { return String(e); } };
  ok('E: …and means what it was written to mean, "$&" and all', value(code[0] || '') === value(said), `${value(code[0] || '')} ${value(said)}`);
  ok('E: the styles go in as written too', put.includes('<style>a::after{content:"$&"}</style>'));
  const bare = '<html><head></head><body></body></html>', has = { 'assets/site-0b.js': said };
  ok('E: a page with no script of its own isn’t given the site’s, and a picture of it is left as it is', runs(one(bare, has, 'page')).length === 1 && !one(bare, has, 'page').includes('var a=') && one(bare, has, 'picture') === bare);
  // every design, not the one above: each draws a page the helper knows both files of
  const { listTemplates, latestTemplateVersion } = await import(lib + 'render.ts'), without = [];
  const slugs = listTemplates().map((t) => t.slug || t);
  for (const slug of slugs) {
    const f = await renderSnapshot({ content: kept.content, content_contract_version: 1, template_slug: slug, template_version: latestTemplateVersion(slug), created_at: '2026-12-13T12:00:00Z' }, { baseUrl: 'https://example.com' });
    const h = one(String(f['index.html']), f, 'page');
    if (missing(h).length || runs(h).filter((c) => c === SITE_JS).length !== 1 || !/<style>[^<]*\.menu-btn/.test(h)) without.push(slug);
  }
  ok(`E: each of the ${slugs.length} designs draws a page that holds its own styles and script`, slugs.length > 5 && !without.length, without.join(', '));
}

// ═══ F. one place writes a page's files into it, so the next look at a draft can't miss one ═══
{
  const root = new URL('../../supabase/functions/presence/', import.meta.url), at = [];
  const walk = (dir) => { for (const e of Deno.readDirSync(dir)) { const u = new URL(e.name + (e.isDirectory ? '/' : ''), dir); if (e.isDirectory) walk(u); else if (e.name.endsWith('.ts') && /replace\(\s*\/<link rel="stylesheet"/.test(Deno.readTextFileSync(u))) at.push(u.pathname.split('/presence/').at(-1)); } };
  walk(root);
  ok('F: only lib/page_in_one.ts swaps a page’s stylesheet link for the styles', JSON.stringify(at) === JSON.stringify(['lib/page_in_one.ts']), JSON.stringify(at));
}

// ═══ G. the draft the browser tests open and press (tests/e2e/helpers/draft.ts) ═══
// A real site, drawn as a draft is: a menu with a list in it, a jump down the page, a gallery whose photos open, and a
// slideshow; and for builder item 918 what has nothing behind it in a draft (a form, a sign-up, a file, the search
// box), a form that opens in a box of its own, and links to a part of another page. It is kept in the browser tests'
// own folder, three pages and the two files they name, so those tests read a page and not the whole renderer.
// --update-fixtures writes it again after a change to what the renderer draws.
{
  const ROOT = new URL('../../', import.meta.url), TPL = new URL('supabase/functions/presence/templates/business-classic/1.0.0/', ROOT);
  const { validateBlocks, resolveBlockMedia } = await import(lib + 'site_blocks.ts');
  const { renderSnapshot } = await import(lib + 'render.ts');
  const read = (name) => JSON.parse(Deno.readTextFileSync(new URL(name, TPL)));
  const P = (n) => `1111111${n}-1111-4111-8111-111111111111`;
  const PIX = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#8c3b2e"/></svg>');
  const blocks = (list) => resolveBlockMedia(validateBlocks(list), (id) => (id === P(7) ? { alt: 'Price list', original: '/files/0a1b2c3d.pdf', variants: {} } : { alt: 'A photo', variants: { w800: PIX }, width: 800, height: 600 }));
  const fx = read('fixture.json');
  fx.content.settings = { ...(fx.content.settings || {}),
    blocks: blocks([
      { type: 'toc', title: 'On this page' },
      { type: 'gallery', title: 'Recent work', image_ids: [P(1), P(2), P(3)], zoom: true },
      { type: 'carousel', title: 'Slides', slides: [{ image_id: P(4), caption: 'One' }, { image_id: P(5) }, { image_id: P(6) }] },
      { type: 'buttons', title: 'Start here', buttons: [{ label: 'Our prices', url: '/our-work/#prices' }, { label: 'Write to us', url: '#form-ask' }, { label: 'See the photos', url: '/#recent-work' }] },
      { type: 'form', id: 'ask', title: 'Ask us', kind: 'contact', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true }, { key: 'details', label: 'Message', type: 'textarea' }] },
      { type: 'newsletter', title: 'Stay in the loop', collect: true, text: 'One email a month.', button: 'Sign up' },
      { type: 'download', title: 'Price list', file_id: P(7), label: 'Get the price list' },
    ]),
    pages: [{ slug: 'our-work', title: 'Our work', blocks: blocks([
      { type: 'richtext', title: 'Our work', body: 'Gardens we planted.' }, { type: 'gallery', title: 'More work', image_ids: [P(1), P(2), P(3), P(4), P(5), P(6)] },
      { type: 'richtext', title: 'Prices', body: 'From $40 a visit.', anchor: 'prices' }, { type: 'buttons', buttons: [{ label: 'Ask about a price', url: '#form-ask' }, { label: 'See the slides', url: '/#slides' }] },
      { type: 'gallery', title: 'Still more work', image_ids: [P(1), P(2), P(3), P(4), P(5), P(6)] },
    ]) }],
    nav: [{ label: 'Home', href: '/' }, { label: 'Services', href: '/services/', children: [{ label: 'Our work', href: '/our-work/' }] }, { label: 'Prices', href: '/our-work/#prices' }, { label: 'Contact', href: '/contact/' }],
  };
  const files = await renderSnapshot(fx, { baseUrl: 'https://preview.invalid' });
  const own = (kind) => Object.keys(files).find((k) => k.startsWith('assets/site-') && k.endsWith('.' + kind)) || '';
  // the two files keep one name each here, so a change to the styles changes the styles' file and nothing else
  const plain = (text) => String(text).replaceAll(own('css'), 'assets/site-879.css').replaceAll(own('js'), 'assets/site-879.js');
  const pages = ['index.html', 'our-work/index.html', 'contact/index.html'];
  const keep = { ...Object.fromEntries(pages.map((p) => [p, plain(files[p])])), 'assets/site-879.css': String(files[own('css')]), 'assets/site-879.js': String(files[own('js')]) };
  const lacks = Object.entries({
    'index.html': ['has-sub', 'ga-zoom', 'cr-slide', 'href="#slides"', 'class="card presence-form"', 'class="card nl-form"', 'class="sitesearch"', 'href="/files/0a1b2c3d.pdf"', 'href="/our-work/#prices"', 'href="#form-ask"'],
    'our-work/index.html': ['id="prices"', '<dialog id="form-ask"', 'href="/#slides"'],
  }).flatMap(([page, parts]) => parts.filter((x) => !keep[page].includes(x)));
  ok('G: the draft holds every part that is pressed', !lacks.length, lacks.join(' '));
  ok('G: …and its pages name the same two files', pages.every((p) => keep[p].includes('href="/assets/site-879.css"') && keep[p].includes('src="/assets/site-879.js"')), Object.keys(files).join(' '));
  for (const [name, now] of Object.entries(keep)) {
    const at = new URL(`tests/e2e/fixtures/draft-looks-879/${name}`, ROOT);
    if (Deno.args.includes('--update-fixtures')) { Deno.mkdirSync(new URL('.', at), { recursive: true }); Deno.writeTextFileSync(at, now); }
    let kept = null; try { kept = Deno.readTextFileSync(at); } catch { /* not written yet */ }
    ok(`G: the browser tests' ${name} is what the renderer draws today (regenerate: --update-fixtures)`, kept === now);
  }
}

restoreClock();
console.log(`\n════ LOOKS AT A DRAFT (item 879): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
