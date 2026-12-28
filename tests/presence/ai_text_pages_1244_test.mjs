// ── Builder item 1244: the text for AI tools names the pages anyone may open, and no others ──
//   deno run --allow-read --allow-env --allow-net tests/presence/ai_text_pages_1244_test.mjs
// "Start again from my details" read Home and the owner's own pages and never asked who may see one: it named a private
// page, a page with a password and /contact-sections/, left out Services, About, Q & A, Updates and Contact, and stopped
// at thirty without a word. Now one rule says which pages anyone may open; the text names those, says when a list was cut,
// and a saved text whose page isn't open any more is named on the publish list, never rewritten. The proof is the real
// publish of the same draft: every address in the text is a page that was drawn. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-27T18:00:00Z');
const db = installFakePostgrest(), P = '../../supabase/functions/presence';
const { handleLlmsDraft } = await import(`${P}/routes/search_tab.ts`);
const { serializeDraft } = await import(`${P}/lib/serializer.ts`);
const { getTemplate, renderSnapshot } = await import(`${P}/lib/render.ts`);
const { addPublishStops } = await import(`${P}/lib/publish_stops.ts`);
const { siteHosts } = await import(`${P}/lib/site.ts`);
const { openPage = () => false, openPages = () => [], liveContent } = await import(`${P}/lib/page_access.ts`);

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const SITE = 'a1a1a1a1-0000-4000-8000-000000000001', LOCK = 'c1c1c1c1-0000-4000-8000-000000000001';
const site = { id: SITE, client_id: 'client-a', status: 'live', last_published_at: '2026-12-20T18:00:00Z', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: 'lamps.example', netlify_site_id: 'n1', edition: 'presence' };
const page = (slug, title, more = {}) => ({ slug, title, blocks: [{ type: 'richtext', title: 'Words', body: 'A few words.' }], ...more });
const OWN = [
  page('our-lamps', 'Our lamps'), page('not-ready-yet', 'Not ready yet', { access: 'private' }), page('members-only', 'Members only', { access: 'password', lock: LOCK }),
  page('contact-sections', 'Contact', { hideNav: true, serves: 'contact' }), page('our-privacy', 'Our privacy', { hideNav: true, serves: 'privacy' }), page('lost', 'Lost?', { hideNav: true, notFound: true }),
  page('quiet', 'Quiet page'),
];
const NAV = [{ label: 'Home', href: '/' }, { label: 'What we do', href: '#f-abc123', folder: true, children: [{ label: 'Repairs', href: '/services/' }] }, { label: 'Q & A', href: '/faq/' }];
const world = (settings = {}, more = {}) => db.reset({
  presence_sites: [{ ...site }],
  presence_identity: [{ site_id: SITE, business_name: 'Example Lamps', tagline: '', description: 'We mend lamps.', story: '', service_area: 'Burbank, CA', phone: '(555) 010-0199', email: 'hello@lamps.example', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
  presence_locations: [{ id: 'd1d1d1d1-0000-4000-8000-000000000001', site_id: SITE, address_line1: '12 Main St', city: 'Burbank', region: 'CA', postal_code: '91502', phone: '', timezone: 'America/Los_Angeles', hours: [], holiday_exceptions: [], created_at: '2026-12-01T00:00:00Z' }],
  presence_offerings: [], presence_testimonials: [], presence_redirects: [], presence_reviews: [], presence_media: [], presence_content_library: [], presence_dev_customizations: [], presence_page_locks: [],
  presence_faqs: [{ id: 'f1f1f1f1-0000-4000-8000-000000000001', site_id: SITE, question: 'Do you come to me?', answer: 'Yes.', is_visible: true, sort_order: 0, deleted_at: null, created_at: '2026-12-01T00:00:00Z' }],
  presence_posts: [{ id: 'e1e1e1e1-0000-4000-8000-000000000001', site_id: SITE, title: 'Winter hours', slug: 'winter-hours', body_md: 'We open at nine.', excerpt: '', status: 'published', published_at: '2026-12-19T18:00:00Z', deleted_at: null, noindex: false }],
  presence_settings: [{ site_id: SITE, industry_key: 'plumber', category_order: [], pages: OWN, pages_noindex: ['page:quiet'], nav: [], blocks: [], llms_txt: null, ...settings }],
  ...more,
});
const draft = async () => { const r = await handleLlmsDraft(site, {}); return { status: r.status, ...(await r.json()) }; };
const links = (text) => [...text.matchAll(/\]\(https:\/\/lamps\.example(\/[^)]*)\)/g)].map((m) => m[1]);
/** The site as a publish draws it from the same draft: the private pages gone, the password ones sealed. */
const published = async () => {
  const { snapshot } = await serializeDraft(SITE, getTemplate(site.template_slug, site.template_version).manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: new Date().toISOString() });
  const live = liveContent(snapshot.content, new Set([LOCK]));
  return { snapshot, sealed: live.sealed.map((s) => `/${s.slug}/`), files: await renderSnapshot({ ...snapshot, content: live.content }, { baseUrl: 'https://lamps.example' }) };
};
const drawn = (files, path) => typeof files[path === '/' ? 'index.html' : /\.[a-z]+$/.test(path) ? path.slice(1) : `${path.slice(1)}index.html`] === 'string';

// ═══ A · the text from the business details ═══
{
  world();
  const { data } = await draft(), named = links(data.text), site1 = await published();
  ok('A1 the main pages are in it, and the owner’s own open page', JSON.stringify(named) === JSON.stringify(['/', '/services/', '/about/', '/faq/', '/updates/', '/contact/', '/our-lamps/']), JSON.stringify(named));
  ok('A2 no private page, none with a password, and none that only stands in for another', !/not-ready-yet|members-only|contact-sections|our-privacy|\/lost\//i.test(data.text) && !/Not ready yet|Members only/.test(data.text), data.text);
  ok('A3 nor one kept off Google', !data.text.includes('quiet'));
  ok('A4 every address in it is a page the publish draws, open to anyone', named.length > 5 && named.every((p) => drawn(site1.files, p) && !site1.sealed.includes(p)), named.filter((p) => !drawn(site1.files, p)).join());
  world({ nav: NAV });
  const words = (await draft()).data.text;
  ok('A5 a main page goes by the menu’s own word for it', words.includes('[Q & A](https://lamps.example/faq/)') && words.includes('[Repairs](https://lamps.example/services/)') && words.includes('[About](https://lamps.example/about/)'), words);
  world({ pages_noindex: ['about', 'updates'] }, { presence_faqs: [] });
  const fewer = links((await draft()).data.text);
  ok('A6 a main page kept off Google, or with nothing on it so the site has none, stays out', JSON.stringify(fewer.slice(0, 3)) === JSON.stringify(['/', '/services/', '/contact/']) && !(drawn((await published()).files, '/faq/')), JSON.stringify(fewer));
}
{
  const many = Array.from({ length: 40 }, (_, i) => page(`a-page-with-a-rather-long-address-${i + 1}`, `A page with a rather long name, number ${i + 1}`));
  world({ pages: many });
  const { data } = await draft(), named = links(data.text), { files } = await published();
  const said = /- (\d+) more pages are in the site’s own list: https:\/\/lamps\.example\/sitemap\.xml$/.exec(data.text);
  ok('A7 what doesn’t fit is counted, with where the whole list is', data.text.length <= 4000 && !!said && named.length + Number(said[1]) === 46 && drawn(files, '/sitemap.xml'), JSON.stringify([data.text.length, named.length, data.text.slice(-120)]));
  ok('A8 …the main pages are never the ones left off, and no address is cut in half', named.slice(0, 6).join() === '/,/services/,/about/,/faq/,/updates/,/contact/' && named.every((p) => drawn(files, p)));
  world({ pages: many.slice(0, 20).map((p, i) => page(`p-${i}`, `P ${i}`)) });
  ok('A9 twenty-six short ones all fit, and nothing is said about more', links((await draft()).data.text).length === 26 && !/ more page/.test((await draft()).data.text));
}
for (const table of ['presence_identity', 'presence_settings', 'presence_faqs', 'presence_posts']) {
  world();
  db.failMethod.set(table, 'GET');
  const r = await draft();
  db.failMethod.delete(table);
  ok(`A10 with ${table.replace('presence_', '')} not read just now it says so, and gives no text that leaves pages out`, r.status === 502 && !r.data && r.message === 'Your details and pages couldn’t be read just now. Nothing was changed. Try again in a minute.', JSON.stringify(r).slice(0, 200));
}

// ═══ B · a text somebody saved ═══
const SAVED = `# Example Lamps

> We mend lamps.

- [Our lamps](https://lamps.example/our-lamps/), [Winter hours](https://www.lamps.example/updates/winter-hours/) and [Services](/services/)
- [Not ready yet](https://lamps.example/not-ready-yet/)
- Members: https://lamps.example/members-only.
- [Contact](https://lamps.example/contact-sections/)
- [An old page](/gone/#top)
- [Winter news](https://lamps.example/updates/category/news/), [the list](https://lamps.example/sitemap.xml), [elsewhere](https://other.example/gone/)
`;
const check = async () => { const { snapshot } = await published(); return addPublishStops(SITE, snapshot.content, [], { ok: true, blockers: [], warnings: [] }, siteHosts(site), site.template_slug); };
{
  world({ llms_txt: SAVED });
  const v = await check(), said = v.warnings.filter((w) => w.field === 'settings.llms_txt');
  ok('B1 the publish list names the addresses visitors can’t open, and nothing else', said.length === 1 && said[0].message === 'Your text for AI tools links to /not-ready-yet/, /members-only/, /contact-sections/ and /gone/, which aren’t pages anyone can open. Change it on the Google tab, under llms.txt.', JSON.stringify(said));
  ok('B2 it doesn’t stop the publish', v.blockers.every((b) => !/llms/.test(b.field)));
  ok('B3 the words go out as they were written', (await published()).files['llms.txt'] === SAVED.trim() + '\n');
  ok('B4 the editor is told the same as it opens the text', (await draft()).data.note === 'This text links to /not-ready-yet/, /members-only/, /contact-sections/ and /gone/, which aren’t pages anyone can open.', (await draft()).data.note);
  world({ llms_txt: '# Example Lamps\n\n[Our lamps](https://lamps.example/our-lamps/) [Old](https://lamps.example/old/)', pages: [page('our-lamps', 'Our lamps')] }, { presence_redirects: [{ id: 'b1b1b1b1-0000-4000-8000-000000000001', site_id: SITE, from_path: '/old/', to_path: '/our-lamps/', created_at: '2026-12-01T00:00:00Z' }] });
  ok('B5 a text whose addresses all open, or are forwarded, is left in peace', (await check()).warnings.length === 0 && (await draft()).data.note === undefined);
  world();
  const fresh = (await draft()).data;
  world({ llms_txt: fresh.text });
  ok('B6 the text it writes itself has nothing to say about it', (await check()).warnings.length === 0);
  // their own privacy page on another website: this site has no page there, but it forwards the address
  world({ llms_txt: '# Example Lamps\n\n[Privacy](https://lamps.example/privacy/)', privacy_url: 'https://policies.example/lamps' });
  const { files } = await published();
  ok('B7 the privacy address is left in peace when it is forwarded to their own page elsewhere', !drawn(files, '/privacy/') && /^\/privacy\/? +https:\/\/policies\.example\/lamps\b/m.test(files['_redirects'] || '') && (await check()).warnings.filter((w) => w.field === 'settings.llms_txt').length === 0 && (await draft()).data.note === undefined, JSON.stringify([files['_redirects'], (await draft()).data.note]));
}

// ═══ C · the rule, for the lists that take it next ═══
{
  ok('C1 one own page at a time', openPage({ slug: 'a' }) && openPage({ slug: 'a', hideNav: true }) && [null, {}, { slug: '' }, { slug: 'a', access: 'private' }, { slug: 'a', access: 'password' }, { slug: 'a', serves: 'about' }, { slug: 'a', serves: 'accessibility' }, { slug: 'a', notFound: true }].every((p) => !openPage(p)));
  const list = openPages({ settings: { pages: OWN }, faqs: [], posts: [] }, { path: '/menu/', label: 'Menu' });
  ok('C2 a site’s own list: its name in the settings, its words and its address', JSON.stringify(list.map((p) => [p.key, p.title, p.path])) === JSON.stringify([['home', 'Home', '/'], ['offerings', 'Menu', '/menu/'], ['about', 'About', '/about/'], ['contact', 'Contact', '/contact/'], ['page:our-lamps', 'Our lamps', '/our-lamps/'], ['page:quiet', 'Quiet page', '/quiet/']]), JSON.stringify(list));
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
