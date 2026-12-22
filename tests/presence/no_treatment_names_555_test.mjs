// ── Builder item 555 (live check, Dec 21): a health practice's booking page names no treatment ────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/no_treatment_names_555_test.mjs
// On a made-up dental practice's published Book a visit page, the picker offered "30-minute appointment", but "What you
// can book" under it still named each treatment with its price. On a health practice's site that section keeps only
// visits named by their length, and with none it isn't drawn; the sections after it keep their places. New site gives a
// health practice's Book a visit page no such section. Other kinds of business are as before. Made-up businesses only.
import { installFakePostgrest } from './fake_pgrst.mjs';

installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { bookingPageBlocks } = await import('../../supabase/functions/presence/lib/new_site_answers.ts');
const { fullFixture } = await import('./full_fixture.mjs');
const SITE = { baseUrl: 'https://smile.example', bookEndpoint: 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000555' };

const TREATMENTS = [{ heading: 'Root canal treatment', text: '1 hour 30 minutes · $950' }, { heading: 'Teeth whitening', text: '1 hour · $350' }];
const page = (cards) => ({ slug: 'book-a-visit', title: 'Book a visit', blocks_src: [0, 1, 2, 3], blocks: [
  { type: 'title', title: 'Book a visit', subtitle: 'Pick a time that suits you.' },
  { type: 'booking', title: 'Choose a time', intro: 'Pick a visit, then a time.' },
  { type: 'cards', id: 'cards_bookable', title: 'What you can book', cards },
  { type: 'accordion', title: 'Before you come', items: [{ summary: 'Changing or cancelling', body: 'Call us a day ahead.' }] },
] });
const site = (industry, cards) => { const fx = fullFixture('aurora'); fx.content.settings = { ...fx.content.settings, industry, pages: [...(fx.content.settings.pages || []), page(cards)] }; return fx; };
const bookPage = async (industry, cards) => String((await renderSnapshot(site(industry, cards), SITE))['book-a-visit/index.html'] || '');

// ═══ A. the drawn page ═══
{
  const dental = await bookPage('dental', TREATMENTS);
  ok('A1: the page is drawn, with its booking form', dental.includes('booking-widget'), dental.slice(0, 200));
  ok('A2: a health practice’s page names no treatment', !dental.includes('Root canal') && !dental.includes('Teeth whitening'));
  ok('A3: …and shows none of their prices', !dental.includes('$950') && !dental.includes('$350'));
  ok('A4: …and no empty "What you can book"', !dental.includes('What you can book'));
  ok('A5: the section after it is drawn, and the editor finds it in its place', dental.includes('Changing or cancelling') && /<section id="before-you-come"[^>]*data-dds-src="3"/.test(dental), (dental.match(/<section id="before-you-come"[^>]*>/) || [''])[0]);
  const visits = await bookPage('dental', [{ heading: '30-minute appointment', text: '30 minutes' }, { heading: 'Root canal treatment', text: '1 hour' }, { heading: '1-hour appointment', text: '1 hour' }]);
  ok('A6: visits named by their length stay; a treatment among them goes', visits.includes('What you can book') && visits.includes('30-minute appointment') && visits.includes('1-hour appointment') && !visits.includes('Root canal'));
  const plumber = await bookPage('plumber', TREATMENTS);
  ok('A7: another kind of business keeps its services and prices', plumber.includes('Root canal treatment') && plumber.includes('$950') && plumber.includes('What you can book'));
  const chiro = await bookPage('chiropractor', TREATMENTS);
  ok('A8: every health kind follows (a chiropractor too)', !chiro.includes('Root canal') && !chiro.includes('$950'));
}

// ═══ B. New site's Book a visit page ═══
{
  const health = bookingPageBlocks(['Root canal treatment', 'Teeth whitening'], { health: true });
  ok('B1: a health practice’s new Book a visit page has no "What you can book"', !health.some((b) => b.type === 'cards') && !JSON.stringify(health).includes('Root canal'), JSON.stringify(health.map((b) => b.type)));
  ok('B2: …and keeps its booking form', health.some((b) => b.type === 'booking'));
  const shop = bookingPageBlocks(['Lawn care']);
  ok('B3: another kind of business still lists its services there', shop.some((b) => b.type === 'cards' && JSON.stringify(b).includes('Lawn care')));
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
if (failed) Deno.exit(1);
