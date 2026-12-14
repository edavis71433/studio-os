// ── Builder item 772: first-draft and photo polish from building a barber's site ──
//   deno run --allow-read --allow-env --allow-net tests/presence/barber_polish_772_test.mjs
// Review of Dec 13 (report 11 and 25: 25 #13 with L07 #13, 11 #20j, 11 #14, 11 #20a, 11 #20g with 11 d3, 25 #14,
// 11 #17, 11 #15, 11 #18, 11 #13). 11 #6b, the booking link box, was built in round eight.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// 25 #13: + New site keeps the owner's capitals
{
  const NS = await import('../../supabase/functions/presence/lib/new_site_answers.ts');
  const d = NS.startDescription({ services: ['Brazilian wax', 'Botox', 'Invisalign'], town: 'Burbank, CA', different: '' });
  ok('1: services read as typed inside a sentence ("botox" read careless)', d === 'Brazilian wax, Botox and Invisalign in Burbank, CA.', d);
}
// 11 #20j: the state isn't a town
{
  const S = await import('../../supabase/functions/presence/lib/search_phrases.ts');
  const ideas = S.phraseIdeas({ industry: 'barber', offerings: [{ name: 'Classic cut' }], serviceArea: 'Burbank, CA' });
  ok('2a: search ideas use the town, never the state ("barber ca")', ideas.includes('barber burbank') && !ideas.some((x) => / ca$/.test(x)), JSON.stringify(ideas));
  ok('2b: "LA" said first is the place people mean', S.phraseIdeas({ industry: 'barber', serviceArea: 'Serving LA and Burbank' }).includes('barber la'));
}
// 11 #14: a stock photo's words say what it shows, not where the photographer was
{
  const C = await import('../../supabase/functions/presence/lib/stock/contract.ts');
  ok('3a: the place in the caption goes', C.whatItShows('Traditional barber pole in Proença-a-Nova, Portugal') === 'Traditional barber pole', C.whatItShows('Traditional barber pole in Proença-a-Nova, Portugal'));
  ok('3b: "in a garden" stays', C.whatItShows('Person planting lettuce seedlings in a garden.') === 'Person planting lettuce seedlings in a garden.');
}
// 11 #20a: a barber isn't offered a women's salon look
{
  const G = await import('../../supabase/functions/presence/lib/design_gallery.ts');
  ok('4a: a barber\'s first designs are dark, classic and plain, not Atelier', G.suggestedFor('barber').join(',') === 'slate,editorial,harbor' && G.suggestedFor('salon')[0] === 'atelier');
}
// 11 #20g, 11 d3: the AI knows the site's own booking page
{
  const F = await import('../../supabase/functions/presence/writer/facts.ts');
  const SITE = 'a7720000-0000-4000-8000-000000000772';
  db.tables.presence_identity = [{ site_id: SITE, business_name: 'Corner Cuts', booking_url: '' }];
  db.tables.presence_settings = [{ site_id: SITE, industry_key: 'barber', pages: [{ slug: 'book-a-visit', title: 'Book a visit' }] }];
  const facts = await F.buildFactSheet({ id: SITE, client_id: 'c', template_slug: 'atelier' });
  ok('5: with no booking link written, the facts say the site books at its own /book-a-visit/ page', facts.booking_url === '/book-a-visit/', facts.booking_url);
}
// 25 #14, 11 #17: an address only with a street; "Find us" for a shop (the real renderer)
{
  const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
  const { fullFixture } = await import('./full_fixture.mjs');
  const SITE = { baseUrl: 'https://example.com', formEndpoint: 'https://example.com/forms/submit', bookEndpoint: 'https://example.com/book' };
  const withPlace = (loc, area) => { const f = fullFixture('harbor'); f.content.identity.service_area = area; f.content.locations = [{ ...f.content.locations[0], ...loc }]; return f; };
  const noStreet = await renderSnapshot(withPlace({ address_line1: '', city: 'Burbank', region: 'CA', goes_to_customers: false }, 'Burbank, CA'), SITE);
  const strip = (String(noStreet['index.html'] || '').match(/<div class="strip">[\s\S]*?<\/div><\/div>/) || [''])[0];
  ok('6a: with only a town, the address strip has no "Get directions" and no ", Burbank"', !!strip && !/Get directions/.test(strip) && !/>, Burbank</.test(strip), strip);
  const shop = await renderSnapshot(withPlace({ address_line1: '120 N San Fernando Blvd', city: 'Burbank', region: 'CA', postal_code: '91502', goes_to_customers: false }, 'Burbank, CA'), SITE);
  const about = String(shop['about/index.html'] || '');
  ok('6b: a shop whose area is only its town says Find us with the address on About', /<h2>Find us<\/h2><p[^>]*>120 N San Fernando Blvd, Burbank, CA 91502<\/p>/.test(about) && !/Where we work/.test(about), (about.match(/<h2>(Find us|Where we work)[\s\S]{0,160}/) || [''])[0]);
}
// 11 #15: the booking form the published page runs (the script the code sends)
{
  const { BOOKING_JS } = await import('../../supabase/functions/presence/lib/site_send.ts');
  const js = String(BOOKING_JS);
  ok('7a: each booking box has a name for a screen reader, and the details step shows what is booked first', js.includes("i.setAttribute('aria-label',lb)") && js.indexOf("'4. Your details'") < js.indexOf("'bk-summary'") && js.indexOf("'bk-summary'") < js.indexOf("field('Your name'"));
  ok('7b: the form speaks as the shop ("we\'ll call you")', js.includes('phone number and we’ll call you to confirm'));
}
// 11 #18, 11 #13, 11 #20c and 11 #20a's page half (+ New site) are page changes checked by hand; listed in the PR.

const failed = results.filter((x) => !x).length;
console.log(`\n════ BARBER POLISH (builder 772): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
