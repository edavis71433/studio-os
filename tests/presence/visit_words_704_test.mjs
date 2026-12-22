// ── Builder item 704, its Book a visit part (live checks, Dec 21) ─────────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/visit_words_704_test.mjs
// A landscaper that goes to its customers got a Book a visit page saying "Before you come", from Add a page and from
// New site alike. A business that goes to its customers now gets words for a visit at the customer's own place; the
// lines the owner is meant to replace are still sample words, so the publish check names them. Made-up businesses.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const L = await import('../../supabase/functions/presence/lib/page_layouts.ts');
const { bookingPageBlocks } = await import('../../supabase/functions/presence/lib/new_site_answers.ts');
const { isSampleText, sampleWordWarnings } = await import('../../supabase/functions/presence/lib/sample_words_check.ts');
const { handleReadyPages } = await import('../../supabase/functions/presence/routes/saved_pages.ts');

const titles = (blocks) => blocks.filter((b) => b.type === 'accordion').map((b) => b.title);
const bookOf = (pages) => pages.find((p) => p.key === 'book_a_visit');
const words = (blocks) => JSON.stringify(blocks);

// ═══ A. the ready-made page, as one business sees it ═══
{
  const out = bookOf(L.readyPagesFor({ goesOut: true })), shop = bookOf(L.readyPagesFor({ goesOut: false }));
  ok('A1: a business that goes to its customers: no "Before you come" on Book a visit', !words(out.blocks).includes('Before you come'), JSON.stringify(titles(out.blocks)));
  ok('A2: …its section is about a visit at their place', titles(out.blocks).includes('Before we come to you'), JSON.stringify(titles(out.blocks)));
  ok('A3: a business people come to keeps "Before you come"', titles(shop.blocks).includes('Before you come') && words(shop.blocks) === words(bookOf(L.listReadyPages()).blocks));
  ok('A4: every other ready-made page is the same either way', JSON.stringify(L.readyPagesFor({ goesOut: true }).filter((p) => p.key !== 'book_a_visit')) === JSON.stringify(L.listReadyPages().filter((p) => p.key !== 'book_a_visit')));
  ok('A5: the shared list is left as it was', titles(bookOf(L.listReadyPages()).blocks).includes('Before you come'));
  const lines = out.blocks.find((b) => b.title === 'Before we come to you').items.map((i) => i.body);
  ok('A6: the lines to replace are sample words, so the publish check names them', lines.length === 2 && lines.every((l) => isSampleText(l)), JSON.stringify(lines));
  const warns = sampleWordWarnings({ identity: {}, locations: [], offerings: [], testimonials: [], faqs: [], posts: [], redirects: [], settings: { pages: [{ slug: out.slug, title: out.title, blocks: out.blocks }] } });
  ok('A7: a new Book a visit page of theirs is named for that section until it is written', warns.some((w) => /“Before we come to you” on the Book a visit page still has sample words\./.test(w.message)), JSON.stringify(warns.map((w) => w.message)));
}

// ═══ B. New site's Book a visit page ═══
{
  const out = bookingPageBlocks(['Lawn care', 'Hedge trimming'], { goesOut: true }), shop = bookingPageBlocks(['Lawn care']);
  ok('B1: a new site that goes to its customers: its Book a visit says "Before we come to you"', titles(out).includes('Before we come to you') && !words(out).includes('Before you come'), JSON.stringify(titles(out)));
  ok('B2: …and still names what can be booked', words(out).includes('Lawn care') && words(out).includes('Hedge trimming'));
  ok('B3: a new site people come to keeps "Before you come"', titles(shop).includes('Before you come'));
}

// ═══ C. Add a page reads the site's own place (GET /pages/ready) ═══
{
  const SITE = { id: 'd7040000-0000-4000-8000-000000000704' };
  const read = async () => (await (await handleReadyPages(SITE, {})).json()).data.pages;
  db.reset({ presence_settings: [{ site_id: SITE.id, industry_key: 'landscaping' }], presence_locations: [{ site_id: SITE.id, goes_to_customers: true, created_at: '2026-12-01T00:00:00Z' }] });
  ok('C1: a site that goes to its customers gets the words for a visit at their place', titles(bookOf(await read()).blocks).includes('Before we come to you'));
  db.reset({ presence_settings: [{ site_id: SITE.id, industry_key: 'barber' }], presence_locations: [{ site_id: SITE.id, goes_to_customers: false, created_at: '2026-12-01T00:00:00Z' }] });
  ok('C2: a shop keeps "Before you come"', titles(bookOf(await read()).blocks).includes('Before you come'));
  db.reset({ presence_settings: [{ site_id: SITE.id, industry_key: 'barber' }] });
  ok('C3: no place saved yet: "Before you come", as before', titles(bookOf(await read()).blocks).includes('Before you come'));
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
if (failed) Deno.exit(1);
