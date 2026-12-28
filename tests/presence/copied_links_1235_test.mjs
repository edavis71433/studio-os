// ── Links that a copy brought: to the first site's pay page, and to a post it doesn't have (builder item 1235) ──
//   deno run --allow-read --allow-env tests/presence/copied_links_1235_test.mjs
// A site made from another one came with its buttons: to that business's pay page, its booking page, its own
// website. The publish list named the section while it stood exactly as copied. With the words around it
// rewritten, nothing said any more that the button still went to the first business. Now every copied link that
// leaves the site is named until it is changed, taken out or kept. And a button to a post came along while posts
// don't, so it led nowhere: a link to a post that isn't on the site is named too, on any site, as worth a look.
// Drives the real routes against the strict stand-in database. Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest();
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const path = new URL(String(url?.url || url), 'http://stub.local').pathname;
  if (path === '/storage/v1/object/copy') return new Response(JSON.stringify({ Key: JSON.parse(init.body).destinationKey }), { status: 200 });
  if (path.startsWith('/storage/v1/object/')) return new Response('{}', { status: 200 });
  return inner(url, init);
};
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { addPublishStops } = await import('../../supabase/functions/presence/lib/publish_stops.ts');
const { serializeDraft } = await import('../../supabase/functions/presence/lib/serializer.ts');
const { getTemplate } = await import('../../supabase/functions/presence/lib/render.ts');
const { validateSnapshot } = await import('../../supabase/functions/presence/lib/manifest_validate.ts');
const { normalizeCopied } = await import('../../supabase/functions/presence/lib/site_layout.ts');
const { unfinishedSectionsOf } = await import('../../supabase/functions/presence/lib/unfinished.ts');
const words = await import('../../supabase/functions/presence/lib/copied_words.ts');

const results = [];
const eq = (n, got, want) => { const p = JSON.stringify(got) === JSON.stringify(want); results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p ? '' : ` — got ${JSON.stringify(got)}`}`); };

const AG = 'aaaaaaaa-0000-4000-8000-000000000001', SRC = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', NEW = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3';
const MEMBER = { agency_id: AG, member_id: '11111111-1111-4111-8111-111111111111', email: 'pat@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const DAY = '2026-11-01T00:00:00Z', BOTH = [SRC, NEW];
const post = (site_id, slug, more = {}) => ({ id: crypto.randomUUID(), site_id, slug, title: slug, body_md: 'News.', status: 'published', published_at: DAY, created_at: DAY, updated_at: DAY, deleted_at: null, ...more });
function seed() {
  db.reset({
    presence_agency_clients: BOTH.map((s) => ({ agency_id: AG, site_id: s, status: 'active' })),
    clients: BOTH.map((s, i) => ({ id: s, name: ['Lantern Garage', 'Ridge Garage'][i] })),
    presence_sites: BOTH.map((id) => ({ id, client_id: id, status: 'draft', edition: 'presence', template_slug: 'harbor', template_version: '1.0.0', last_published_at: null, custom_domain: null, unfinished_sections: null, last_change_at: null })),
    presence_identity: BOTH.map((s, i) => ({ site_id: s, business_name: ['Lantern Garage', 'Ridge Garage'][i], description: 'A garage.', phone: ['(555) 201-0142', '(555) 201-0177'][i], email: ['hello@lantern.example', 'hello@ridge.example'][i], social: i ? { instagram: 'https://www.instagram.com/ridge.garage' } : {} })),
    presence_locations: [], presence_offerings: [], presence_faqs: [], presence_brand_profile: [], presence_appointment_types: [], presence_booking_settings: [], presence_sales_templates: [],
    presence_posts: [post(SRC, 'winter-tires')],
    presence_settings: [
      { site_id: SRC, industry_key: 'auto', category_order: [], nav: [{ label: 'Home', href: '/' }],
        blocks: [
          { type: 'cta', text: 'Pay your bill here.', button: 'Pay now', url: 'https://pay.lantern.example/bill?from=site' },
          { type: 'cta', text: 'Read how to choose winter tires.', button: 'Read it', url: '/updates/winter-tires/' },
          { type: 'richtext', title: 'Booking', body: 'We take bookings [on this page](https://book.lantern.example/garage).' },
        ],
        pages: [{ slug: 'visit', title: 'Visit', blocks: [{ type: 'cta', text: 'All our news.', button: 'News', url: '/updates/' }] }] },
      { site_id: NEW, industry_key: 'generic', category_order: [] },
    ],
  });
}
async function call(method, route, body) {
  const res = await handleAgency(new Request('http://stub.local/functions/v1/presence' + route, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' } }), route, method, MEMBER, { kind: 'client', userId: 'u-1', email: MEMBER.email }, {});
  const j = await res.json().catch(() => null);
  if (res.status !== 200) throw new Error(`${method} ${route}: ${res.status} ${JSON.stringify(j)}`);
  return j?.data;
}
const setOf = (id = NEW) => db.tables.presence_settings.find((r) => r.site_id === id);
async function check(id = NEW, hosts = []) {
  const s = db.tables.presence_sites.find((x) => x.id === id), t = getTemplate(s.template_slug, s.template_version);
  const d = await serializeDraft(id, t.manifest, { templateSlug: s.template_slug, templateVersion: s.template_version, now: '2026-11-10T00:00:00Z' });
  const v = await addPublishStops(id, d.snapshot.content, d.mediaManifest, validateSnapshot(d.snapshot, t.manifest), hosts);
  return { stop: v.blockers.find((b) => b.field === 'copied') || null, posts: v.warnings.filter((w) => /leads nowhere/.test(w.message)) };
}
const HEAD = 'Still exactly as copied from another site: ', TAIL = '. Change them for this business before publishing.';
const TO_POST = (where) => `A link in ${where} goes to a post that isn’t on this site, so it leads nowhere. Send it somewhere else, or publish that post.`;
const TO_NEWS = (where) => `A link in ${where} goes to your updates, and there are none yet, so it leads nowhere. Send it somewhere else, or publish one.`;

// ── a duplicate: fresh, then rewritten ──
seed();
await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
{
  const st = setOf();
  let c = await check();
  eq('just copied: the sections are named, and a link in one of them isn’t named a second time', c.stop?.message.includes('link to another website'), false);
  eq('…and the button to a post, and the one to the news, are worth a look, each with its place', c.posts, [
    { field: 'blocks.1', message: TO_POST('Home: Call to action'), at: { page: '', index: 1 } }, { field: 'page:visit.blocks.0', message: TO_NEWS('Visit: Call to action'), at: { page: 'visit', index: 0 } }]);
  // every section gets new words; the buttons stay
  st.blocks[0].text = 'Pay for your repair.'; st.blocks[1].text = 'New to winter driving?'; st.blocks[2] = { ...st.blocks[2], title: 'Come by', body: 'Ring the bell.' }; st.pages[0].blocks[0].text = 'What is new.';
  c = await check();
  eq('the words rewritten: the pay link of the first business is still named, and Fix opens it', c.stop, { field: 'copied', message: HEAD + 'a link to another website in 1 place (Home: Call to action)' + TAIL, at: { page: '', index: 0 } });
  st.blocks[0].url = 'https://PAY.lantern.example/bill?from=site#top';
  eq('…also written a little differently', !!(await check()).stop, true);
  st.blocks[2].body = 'Book at https://book.lantern.example/garage.';
  c = await check();
  eq('…and a booking page typed in the words comes first, as an address', c.stop?.message, HEAD + 'a phone number, an email or an address in 1 place (Home: Come by) and a link to another website in 1 place (Home: Call to action)' + TAIL);
  st.blocks[2].body = 'Ring the bell.';
  st.blocks[0].url = 'https://pay.ridge.example/bill';
  eq('its own pay page in its place: nothing is held back', (await check()).stop, null);
}
// ── this business's own links aren't somebody else's ──
{
  seed();
  setOf(SRC).blocks = [{ type: 'cta', text: 'Follow us.', button: 'Photos', url: 'https://instagram.com/ridge.garage/' }, { type: 'cta', text: 'Our shop.', button: 'Shop', url: 'https://www.ridge.example/shop' }];
  setOf(SRC).pages = [];
  await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
  setOf().blocks.forEach((b, i) => { b.text = `New words ${i}.`; });
  eq('its own profile isn’t named; its own website is while it isn’t this site’s', (await check()).stop?.message, HEAD + 'a link to another website in 1 place (Home: Call to action)' + TAIL);
  eq('…and not once this site is at that address', (await check(NEW, ['ridge.example'])).stop, null);
  const s = db.tables.presence_sites.find((x) => x.id === NEW), count = async (d) => { Object.assign(s, { unfinished_sections: null, custom_domain: d }); return unfinishedSectionsOf({ ...s }); };
  eq('…which Home’s count of what Publish waits for knows too', (await count(null)) - (await count('ridge.example')), 1);
}
// ── posts, on any site ──
{
  seed();
  eq('the first site itself: its post is there, and so are its updates', (await check(SRC)).posts, []);
  db.tables.presence_posts[0].status = 'draft';
  eq('a post taken back to a draft: said there too', (await check(SRC)).posts.map((w) => w.message), [TO_POST('Home: Call to action'), TO_NEWS('Visit: Call to action')]);
  db.tables.presence_posts.push(post(SRC, 'tires-all-year'));
  eq('…only the post, when there are others', (await check(SRC)).posts.map((w) => w.message), [TO_POST('Home: Call to action')]);
  db.tables.presence_redirects = [{ id: crypto.randomUUID(), site_id: SRC, from_path: '/updates/winter-tires/', to_path: '/updates/tires-all-year/', created_at: DAY }];
  eq('…and not when its old address forwards', (await check(SRC)).posts, []);
  db.tables.presence_redirects = [];
  setOf(SRC).blocks = [{ type: 'richtext', title: 'Tips', body: 'See [winter tires](/updates/winter-tires/) and [all year](/updates/tires-all-year/#sizes).' }];
  Object.assign(setOf(SRC), { announcement_text: 'Read about winter tires', announcement_url: '/updates/winter-tires/' });
  db.tables.presence_posts[1].body_md = 'More in [our older post](/updates/winter-tires/).';
  db.tables.presence_faqs = [{ id: 'f1f1f1f1-0000-4000-8000-000000000001', site_id: SRC, sort_order: 0, created_at: DAY, is_visible: true, deleted_at: null, question: 'Which tires?', answer: 'We wrote [this](/updates/winter-tires).' }];
  eq('a link in the words, in an answer, in another post and in the bar too, each by its place', (await check(SRC)).posts.map((w) => [w.message, w.field, w.go]), [
    [TO_POST('Home: Tips'), 'blocks.0', undefined], [TO_POST('the question “Which tires?”'), 'faqs.f1f1f1f1-0000-4000-8000-000000000001', 'faqs.f1f1f1f1-0000-4000-8000-000000000001'],
    [TO_POST('the post “tires-all-year”'), `posts.${db.tables.presence_posts[1].id}`, `posts.${db.tables.presence_posts[1].id}`], [TO_POST('the announcement bar'), 'announcement', 'announcement']]);
  seed(); db.tables.presence_posts = []; setOf(SRC).blocks = []; setOf(SRC).pages = []; setOf(SRC).nav = [{ label: 'Home', href: '/' }, { label: 'News', href: '/updates/' }];
  eq('the menu leaves out updates that are empty by itself: nothing to say', (await check(SRC)).posts, []);
  eq('an address that only looks like one is left alone', words.postLinksLost({ settings: { blocks: [{ type: 'cta', text: 'a', button: 'b', url: '/updates/category/tips/' }, { type: 'cta', text: 'a', button: 'b', url: '/updates/feed.xml' }] }, posts: [{ slug: 'x' }], redirects: [] }), []);
}
// ── the record keeps phone numbers when a big site has hundreds of links ──
{
  const many = { settings: { blocks: [...Array.from({ length: 500 }, (_, i) => ({ type: 'cta', text: 'x', button: 'y', url: `https://shop${i}.example/p` })), { type: 'richtext', title: 'Call', body: 'Call (555) 201-0142.' }] } };
  const kept = normalizeCopied({ from: 'x', at: DAY, sections: [], media: [], ways: words.pageWays(many) }).ways;
  eq('500 links and one phone number: all of them are kept', [kept.length, kept.includes(words.wayPrints('(555) 201-0142')[0])], [501, true]);
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
Deno.exit(bad ? 1 : 0);
