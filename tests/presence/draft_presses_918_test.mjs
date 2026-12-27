// ── What a client presses in a draft stays in the draft, or says why it can't work yet (builder item 918) ──
//   deno run --allow-read --allow-write --allow-env --allow-net tests/presence/draft_presses_918_test.mjs
// On the private link a menu item that goes to a part of a page ("/our-work/#prices") left the draft for the app's
// own address, and a file to download was taken for a page. In the client portal, links to the pages every site has
// (Services, About, FAQ, Updates, Contact) did nothing: the portal's list of the draft's pages held Home and the
// owner's own pages, and dropped the rest. Send, Sign up and the search box lost the draft, and nothing said why.
// Here a real site is opened through every door there is, on the in-memory database, by the real routes. The presses
// themselves are tests/e2e/draft-presses-918.spec.ts, on the draft draft_scripts_879_test.mjs keeps for it (its part G).
Deno.env.set('APP_URL', 'https://app.example.test');
Deno.env.set('PREVIEW_LINK_SECRET', 'secret-918');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-22T12:00:00Z');
const db = installFakePostgrest();
// the photo store hands out an address that opens for ten minutes
const rest = globalThis.fetch;
globalThis.fetch = Object.assign(async (url, init) => (String(url).includes('/storage/v1/object/sign/')
  ? new Response(JSON.stringify({ signedURL: `/object/sign/${String(url).split('/object/sign/')[1]}?token=ten-minutes` }), { headers: { 'Content-Type': 'application/json' } }) : rest(url, init)), { strict: true });
const lib = '../../supabase/functions/presence/lib/', routes = '../../supabase/functions/presence/routes/';
const V = await import(routes + 'preview.ts');
const PE = await import(routes + 'preview_env.ts');
const CD = await import(routes + 'client_drafts.ts');
const COMMENTS = await import(routes + 'comments.ts');
const P = await import(routes + 'publish.ts');
const ONE = await import(lib + 'page_in_one.ts');
const { previewCache } = await import(lib + 'preview_cache.ts');
const { signPreviewToken } = await import(lib + 'preview_link.ts');
const { loadStagedSnapshot } = await import(lib + 'staging.ts');
const { renderSnapshot } = await import(lib + 'render.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, String(note).slice(0, 500)); } };

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), AGENCY = uuid('b'), CUSTOMER = uuid('c'), PROJECT = uuid('d'), APPROVAL = uuid('e'), U = uuid('3');
const TOKEN = 'f0e1d2c3b4a5968778695a4b3c2d1e0f';
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const siteRow = { id: SITE, client_id: CUSTOMER, status: 'draft', last_published_at: null, template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const get = (path) => new Request(`https://fn.test/functions/v1/presence${path}`);
const post = (path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'Content-Type': 'application/json' } });

const FORM = { type: 'form', id: 'ask', title: 'Ask us', kind: 'contact', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true }, { key: 'details', label: 'Message', type: 'textarea' }] };
const text = (title, body, more = {}) => ({ type: 'richtext', title, body, ...more });
const PAGES = [
  { slug: 'our-work', title: 'Our work', blocks: [text('Our work', 'Lawns we cut.'), text('Prices', 'From $40 a visit.', { anchor: 'prices' })] },
  { slug: 'about-more', title: 'About, more', serves: 'about', hideNav: true, blocks: [text('Our crew', 'Two of us.'), { type: 'stats', title: 'In numbers', items: [{ value: '12', label: 'years' }] }] },   // drawn on About, at no address of its own
];
const FAQS = [{ id: uuid('4'), site_id: SITE, question: 'Do you haul clippings?', answer: 'Yes.', is_visible: true, sort_order: 0, deleted_at: null }];
const POSTS = [{ id: uuid('5'), site_id: SITE, title: 'Before the frost', slug: 'before-the-frost', body_md: 'One last cut.', excerpt: '', hero_media_id: null, status: 'published', published_at: '2026-12-01T18:00:00Z', noindex: false, tags: [], deleted_at: null }];
/** A made-up site with these settings, its draft kept and put to its client, and its two private links. */
async function draftOf(over = {}) {
  const site = { ...siteRow, ...(over.site || {}) };
  db.reset({
    presence_sites: [{ ...site }],
    presence_identity: [{ site_id: SITE, business_name: 'Greenway Lawn Co', tagline: 'Lawns cut weekly', description: 'Mowing and edging.', phone: '(818) 555-0143', email: 'hello@greenway.example', story: 'We started with one mower.', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: over.faqs ?? FAQS, presence_posts: over.posts ?? POSTS, presence_redirects: [], presence_reviews: [], presence_dev_customizations: [], presence_media: over.media ?? [],
    presence_settings: [{ site_id: SITE, blocks: over.blocks ?? [
      { type: 'buttons', title: 'Start here', buttons: [{ label: 'Our prices', url: '/our-work/#prices' }, { label: 'Ask', url: '/#ask-us' }, { label: 'Read on', url: '#ask-us' }, { label: 'About us', url: '/about/' }] }, FORM,
    ], pages: over.pages ?? PAGES, nav: over.nav ?? [{ label: 'Home', href: '/' }, { label: 'Prices', href: '/our-work/#prices' }, { label: 'Ask', href: '/#ask-us' }, { label: 'Say hello', href: '/contact/' }], ...(over.settings || {}) }],
    presence_snapshots: [], presence_launches: [], presence_publishes: [], presence_change_events: [], presence_deleted_pages: [], presence_scheduled_publishes: [], presence_sales_templates: [],
    presence_section_comments: [], presence_site_preview: [],
    presence_service_links: [{ id: uuid('1'), agency_site_id: AGENCY, project_id: PROJECT, customer_client_id: CUSTOMER, customer_site_id: SITE, status: 'active' }],
  });
  previewCache.clear?.();
  await P.handleCheckpointSave(post('/publishes/checkpoints', { name: 'For the client' }), site, owner, {});
  const snapshot = db.tables.presence_snapshots.at(-1).id;
  db.tables.presence_site_preview = [{ site_id: SITE, token: TOKEN, snapshot_id: snapshot, password_hash: null }];
  db.tables.presence_projects = [{ id: PROJECT, site_id: AGENCY, client_visible: true, deleted_at: null }];   // shown to the client, as a draft asks since builder 954
  db.tables.presence_approvals = [{ id: APPROVAL, site_id: AGENCY, project_id: PROJECT, subject_type: 'website', subject_id: snapshot, title: 'Your website draft', status: 'pending', content_hash: 'h', client_visible: true, deleted_at: null, created_at: '2026-12-21T12:00:00Z' }];
  const signed = await signPreviewToken({ site_id: SITE, exp: Math.floor(Date.now() / 1000) + 600, scope: 'preview' }, 'secret-918');
  const portal = async (page = '') => { const r = await CD.handleClientDraft(get(`/client/approvals/${APPROVAL}/draft?page=${encodeURIComponent(page)}`), site, owner, APPROVAL, {}); return { status: r.status, body: await r.json() }; };
  return {
    site, signed, portal,
    files: async () => renderSnapshot((await loadStagedSnapshot(snapshot)).snapshot, { baseUrl: 'https://preview.invalid' }),
    lasting: async (page) => String((await (await PE.handlePublicPreviewOpen(post(`/p/${TOKEN}`, { page }), TOKEN, {})).json())?.data?.html || ''),
    timed: async (page) => (await PE.handleSignedPreview(get(`/p/s/${signed}?embed=1&page=${encodeURIComponent(page)}`), signed, {})).text(),
    inPortal: async (page) => String((await portal(page)).body?.data?.html || ''),
    preview: async (q) => (await V.handlePreview(get('/preview?' + q), site, {})).text(),
  };
}
/** Where a page's links go: the words pressed, and the address as the page holds it. */
const links = (html) => [...html.matchAll(/<a\b[^>]*?\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ to: m[1].replaceAll('&amp;', '&'), words: m[2].replace(/<[^>]*>/g, '').trim() }));
const goes = (html, words) => links(html).filter((l) => l.words === words).map((l) => l.to);
const all = (list, want) => list.length > 0 && list.every((x) => x === want);

// ═══ A. links to a page, and to a part of one ═══
{
  const d = await draftOf();
  const doors = [
    ['The lasting link', d.lasting, (path, part) => `https://app.example.test/draft.html?t=${TOKEN}&page=${encodeURIComponent(path)}${part}`],
    ['The timed link', d.timed, (path, part) => `https://app.example.test/draft.html?s=${encodeURIComponent(d.signed)}&page=${encodeURIComponent(path)}${part}`],
    ['The portal', (page) => d.inPortal(page.replace(/^\/|\/$/g, '')), (path, part) => `#dds-draft-page=${encodeURIComponent(path + part)}`],
  ];
  for (const [door, open, link] of doors) {
    const home = await open('/'), work = await open('/our-work/');
    ok(`${door}: it draws`, home.includes('</html>') && work.includes('Lawns we cut.'), home.slice(0, 200));
    ok(`${door}: the menu’s “Say hello” opens the draft’s Contact page`, all(goes(home, 'Say hello'), link('/contact/', '')), JSON.stringify(goes(home, 'Say hello')));
    ok(`${door}: “Prices” in the menu opens the page it is on, at that part`, all(goes(home, 'Prices'), link('/our-work/', '#prices')), JSON.stringify(goes(home, 'Prices')));
    ok(`${door}: …and so does a button`, all(goes(home, 'Our prices'), link('/our-work/', '#prices')), JSON.stringify(goes(home, 'Our prices')));
    ok(`${door}: on that page itself, “Prices” is a jump down it`, all(goes(work, 'Prices'), '#prices'), JSON.stringify(goes(work, 'Prices')));
    ok(`${door}: a part of Home, pressed on Home, is a jump down it too`, all(goes(home, 'Ask'), '#ask-us') && all(goes(home, 'Read on'), '#ask-us'), JSON.stringify([goes(home, 'Ask'), goes(home, 'Read on')]));
    ok(`${door}: …and pressed on another page, opens Home at it`, all(goes(work, 'Ask'), link('/', '#ask-us')), JSON.stringify(goes(work, 'Ask')));
    const out = [...links(home), ...links(work)].filter((l) => l.to.startsWith('/'));
    ok(`${door}: no link is left that goes to the app`, out.length === 0, JSON.stringify(out));
  }
}

// ═══ B. a file isn't a page, and an address with a question in it keeps to its page ═══
{
  const inside = ONE.linksInside || ((h) => h), nav = 'https://app.example.test/draft.html?t=x&page=';
  const go = (href, page = '/', n = nav) => /href="([^"]*)"/.exec(inside(`<a href="${href}">x</a>`, n, page))[1];
  ok('B: a file to download keeps its own address, so it is never saved as a page of the app', ['/files/0a1b2c3d.pdf', '/feed.xml', '/old-menu.html#wine'].every((h) => go(h) === h), go('/files/0a1b2c3d.pdf'));
  ok('B: a question on the end is dropped, not followed out of the draft', go('/contact/?about=hedges') === `${nav}%2Fcontact%2F` && go('/contact/?about=hedges#map') === `${nav}%2Fcontact%2F#map`, `${go('/contact/?about=hedges')} ${go('/contact/?about=hedges#map')}`);
  ok('B: “/” and “/#part” with the page named either way', go('/', '/our-work/') === `${nav}%2F` && go('/our-work/#prices', '/our-work') === '#prices' && go('/our-work#prices', '/our-work/') === '#prices');
  ok('B: the portal keeps the part with the page it is on', go('/our-work/#prices', '/', '#dds-draft-page=') === '#dds-draft-page=%2Four-work%2F%23prices');
  ok('B: an address elsewhere, an email, a phone and a jump are left alone', ['https://elsewhere.example/a#b', '//cdn.example/x', 'mailto:a@b.example', 'tel:8185550143', '#form-ask', '#prices'].every((h) => go(h) === h));
}

// ═══ C. the portal lists the draft's pages, and opens every one ═══
{
  const bare = { faqs: [], posts: [], pages: [], nav: [], blocks: [FORM] };
  const kinds = [
    ['a lawn service, with everything', {}, [['', 'Home'], ['services', 'Services'], ['about', 'About'], ['faq', 'FAQ'], ['updates', 'Updates'], ['contact', 'Contact'], ['our-work', 'Our work']]],
    ['a site with no questions and no posts', { faqs: [], posts: [] }, [['', 'Home'], ['services', 'Services'], ['about', 'About'], ['contact', 'Contact'], ['our-work', 'Our work']]],
    ['a yoga studio', { ...bare, settings: { industry_key: 'yoga' } }, [['', 'Home'], ['classes', 'Classes'], ['about', 'About'], ['contact', 'Contact']]],
    ['Restaurant Classic, which always draws a menu', { ...bare, site: { template_slug: 'restaurant-classic' } }, [['', 'Home'], ['menu', 'Menu'], ['about', 'About'], ['contact', 'Contact']]],
  ];
  for (const [name, over, want] of kinds) {
    const d = await draftOf(over), home = await d.portal('');
    const list = (home.body?.data?.pages || []).map((p) => [p.slug, p.title]);
    ok(`C: ${name}: its pages by name, in the menu’s order`, JSON.stringify(list) === JSON.stringify(want), JSON.stringify(list));
    const files = await d.files(), opened = [];
    for (const [slug] of list) { const r = await d.portal(slug); if (r.status !== 200 || r.body.data.page !== slug || typeof files[slug ? `${slug}/index.html` : 'index.html'] !== 'string') opened.push(`${slug} ${r.status}`); }
    ok(`C: ${name}: every page on the list opens`, list.length > 0 && !opened.length, opened.join(', '));
    // and nothing that a link on those pages goes to is refused
    const refused = new Set();
    for (const [slug] of list) for (const l of links(String((await d.portal(slug)).body?.data?.html || ''))) {
      if (!l.to.startsWith('#dds-draft-page=')) continue;
      const at = decodeURIComponent(l.to.slice(16)).split('#')[0].replace(/^\/|\/$/g, ''), r = await d.portal(at);
      if (r.status !== 200) refused.add(`${l.words} ${at} ${r.status}`);
    }
    ok(`C: ${name}: no link on them is refused`, refused.size === 0, [...refused].join(', '));
  }
  const d = await draftOf();
  const post1 = await d.portal('updates/before-the-frost'), small = await d.portal('privacy');
  ok('C: an update opens from the list of updates, though it has no button of its own', post1.status === 200 && post1.body.data.page === 'updates/before-the-frost' && post1.body.data.html.includes('One last cut.'), JSON.stringify(post1.body).slice(0, 200));
  ok('C: …and so do the small pages at the foot', small.status === 200 && small.body.data.page === 'privacy');
  const gone = await d.portal('shop'), odd = await d.portal('../etc'), more = await d.portal('about-more');
  ok('C: a page the draft doesn’t have says so', gone.status === 404 && gone.body.message === 'That page isn’t in this draft.', JSON.stringify(gone.body));
  ok('C: a page drawn on About, at no address of its own, isn’t offered as one', more.status === 404 && !(await d.portal('')).body.data.pages.some((p) => p.slug === 'about-more'));
  ok('C: an address that couldn’t be a page is refused', odd.status === 400);
}

// ═══ D. a note on one of those pages reaches the studio ═══
{
  const d = await draftOf();
  const about = await d.portal('about');
  ok('D: About’s parts are the sections drawn on it', JSON.stringify((about.body?.data?.sections || []).map((s) => s.name)) === JSON.stringify(['Text', 'Numbers']) || (about.body?.data?.sections || []).length === 2, JSON.stringify(about.body?.data?.sections));
  const part = about.body?.data?.sections?.[1]?.id || '';
  const r = await CD.handleClientDraftNote(post('/', { page: 'about', block_id: part, body: 'We are three now.' }), d.site, owner, APPROVAL, {});
  const kept = db.tables.presence_section_comments.at(-1);
  ok('D: the client leaves a note on it', r.status === 201 && kept?.page_slug === 'about' && kept?.block_id === part && part !== '', `${r.status} ${JSON.stringify(kept)}`);
  const mine = (await d.portal('')).body?.data?.notes?.[0];
  ok('D: …and reads it back under the page’s name', mine?.page_title === 'About' && mine?.part !== 'The whole page', JSON.stringify(mine));
  const timed = await (await COMMENTS.handleTokenSections(get(`/p/s/${d.signed}/sections?page=${encodeURIComponent('/about/')}`), d.signed, {})).json();
  ok('D: the timed link’s Leave feedback offers the same parts', JSON.stringify(timed?.data?.sections) === JSON.stringify(about.body?.data?.sections), JSON.stringify(timed));
  const no = await CD.handleClientDraftNote(post('/', { page: 'updates/before-the-frost', body: 'x' }), d.site, owner, APPROVAL, {});
  ok('D: a page with no button of its own takes no note of its own', no.status === 422);
}

// ═══ E. the lines that answer a press: in every look at a draft, never in a picture, never on the live site ═══
const answers = (html) => [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter((m) => m[2].includes('This works once'));
{
  const at = async (d) => [['The lasting link', await d.lasting('/')], ['The timed link', await d.timed('/')], ['The portal', await d.inPortal('')], ['Preview', await d.preview('version=draft&page=/')]];
  for (const [name, html] of await at(await draftOf())) {
    const a = answers(html);
    ok(`E: ${name}: it says why a press can’t work yet, once`, a.length === 1, String(a.length));
    ok(`E: ${name}: …in the words of a site that isn’t live`, a.length === 1 && !/data-live/.test(a[0][1]));
    let reads = ''; try { new Function(a[0]?.[2] ?? '}'); } catch (e) { reads = String(e); }
    ok(`E: ${name}: …and the lines are whole`, !reads, reads);
  }
  for (const [name, html] of await at(await draftOf({ site: { status: 'live', last_published_at: '2026-11-01T00:00:00Z' } }))) {
    const a = answers(html);
    ok(`E: ${name}, of a site that is live: in the words of one that is`, a.length === 1 && /\sdata-live\b/.test(a[0][1]), a[0]?.[1]);
  }
  // Book: only a published page has the real one (routes/publish.ts). In a draft the part is a line that says when it
  // comes, with nothing to press and no script to fetch
  for (const [name, html] of await at(await draftOf({ blocks: [{ type: 'booking', title: 'Choose a time', intro: 'Pick a service, then a time.' }, FORM] }))) {
    ok(`E: ${name}: the booking part says when it comes, and there is nothing in it to press`, html.includes('Your booking widget will appear here once your site is published.') && !/data-book=|\/assets\/book-|class="bk-stage/.test(html), html.match(/<section class="block wrap block-booking[\s\S]{0,300}/)?.[0]);
  }
  const d = await draftOf(), files = await d.files();
  ok('E: a picture runs nothing, so it carries none of it', answers(ONE.pageInOne(String(files['index.html']), files, 'picture')).length === 0);
  ok('E: the published pages carry none of it', Object.entries(files).filter(([k, v]) => k.endsWith('.html') && answers(String(v)).length).length === 0);
}

// ═══ F. a file to download opens in a tab of its own, and the draft stays (builder item 1118) ═══
// The server puts an address that opens for ten minutes in the place of each photo and document of the draft. The rule
// that keeps a file from leaving looked for an address of the site's own ("/files/0a1b.pdf"), so on a private link the
// press went to the bare photo, in the draft's place.
{
  /** Press a link of the page with nothing but the lines that answer a press: what they opened, and what they said. */
  const press = (code, link) => {
    const on = [], did = { opened: [], said: 0, stopped: false };
    const el = () => ({ style: {}, setAttribute() {}, remove() {}, getBoundingClientRect: () => ({ left: 0, top: 0, bottom: 20, width: 90, height: 20 }) });
    const D = { currentScript: { hasAttribute: () => false }, documentElement: { clientWidth: 800 }, body: { appendChild() { did.said++; } }, getElementById: () => null, querySelectorAll: () => [], createElement: el,
      addEventListener: (kind, fn, first) => kind === 'click' && on[first ? 'unshift' : 'push'](fn) };
    const t = { ...el(), form: null, tagName: 'A', parentElement: null, getAttribute: (n) => link[n] ?? null, hasAttribute: (n) => n in link };
    t.closest = (s) => (s.startsWith('dialog') ? null : t);
    const w = { open: (...a) => did.opened.push(a) };
    new Function('document', 'window', 'location', 'innerHeight', 'getComputedStyle', 'setTimeout', 'clearTimeout', 'parent', code)(D, w, { href: 'about:srcdoc', replace() {} }, 800, () => ({ position: 'static' }), () => 0, () => {}, { postMessage() {} });
    for (const fn of on) fn({ target: t, defaultPrevented: false, preventDefault() { did.stopped = true; this.defaultPrevented = true; } });
    return did;
  };
  const file = (id, mime, name) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${name}`, alt_text: name, mime, width: 4000, height: 3000, focal_x: null, focal_y: null, deleted_at: null });
  for (const [what, m] of [['a photo', file(uuid('6'), 'image/jpeg', 'wall.jpg')], ['a document', file(uuid('7'), 'application/pdf', 'prices.pdf')]]) {
    const d = await draftOf({ media: [m], blocks: [{ type: 'download', title: 'Take it with you', file_id: m.id, label: 'Our wall' }] });
    for (const [door, html, tab] of [['The lasting link', await d.lasting('/'), true], ['The timed link', await d.timed('/'), true], ['The portal', await d.inPortal(''), false]]) {
      const a = /<a class="dl"([^>]*)>/.exec(html)?.[1] || '', link = Object.fromEntries([...a.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)].map((x) => [x[1], (x[2] ?? '').replaceAll('&amp;', '&')]));
      ok(`F: ${door}, ${what}: its address opens for a few minutes`, /^https?:.*\/object\/sign\/.*token=ten-minutes$/.test(link.href || ''), a);
      const did = press(answers(html)[0]?.[2] || '', link);
      if (tab) ok(`F: ${door}, ${what}: the press opens it in a tab of its own, and the draft stays`, did.stopped && JSON.stringify(did.opened) === JSON.stringify([[link.href, '_blank', 'noopener']]) && did.said === 0, JSON.stringify(did));
      else ok(`F: ${door}, ${what}: the press says why it can’t work yet, and the draft stays`, did.stopped && did.said === 1 && !did.opened.length, JSON.stringify(did));
    }
  }
}

restoreClock();
console.log(`\n════ WHAT A PRESS DOES IN A DRAFT (item 918): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
