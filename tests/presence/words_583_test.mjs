// ── Builder items 583, 584 and 585: other trades' words, the town, and photo descriptions ─────────
// The Nov 30 test built a landscaper's site: Business details asked for a "Reservation link", Files said a
// photo was used on "menu item Lawn care", hints said "e.g. Haircut", "Burst pipe?" and "Fresh pasta with
// basil", the first draft filled in Repairs, Installations and Maintenance, and Recent activity said
// "Updated a offering". The town typed on the new-site sheet became only the opening's "Serving Burbank,
// CA", which Google was told as the area served, and the City box stayed empty. An Image section's own
// description was replaced on the live page by the file's, and stock photos brought catalogue words.
//
//   deno run --allow-read --allow-env tests/presence/words_583_test.mjs
import { whatItShows } from '../../supabase/functions/presence/lib/stock/contract.ts';
import { aNoun } from '../../supabase/functions/presence/routes/content.ts';
import { areaServedOf } from '../../supabase/functions/presence/lib/template_kit.ts';
import { townParts } from '../../supabase/functions/presence/agency/first_draft.ts';
import { STARTER_BY_KIND, galleryPayload } from '../../supabase/functions/presence/lib/design_gallery.ts';
import { renderSiteBlocks } from '../../supabase/functions/presence/lib/site_blocks.ts';
import { esc, attr, safeHref } from '../../supabase/functions/presence/lib/markdown.ts';

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

// ═══ 585: a photo's words ═══
eq('585 A1: a stock photo keeps what it shows and drops the catalogue talk', whatItShows('Person planting lettuce seedlings in a garden, wearing gloves outdoors. Ideal for gardening themes.'), 'Person planting lettuce seedlings in a garden, wearing gloves outdoors.');
eq('585 A2: …any sentence that sells it', whatItShows('A plumber fixing a sink. Perfect for home repair blogs! Great for websites. Tools on the counter.'), 'A plumber fixing a sink. Tools on the counter.');
eq('585 A3: …and nothing left is nothing (the import says "Stock photo" then)', whatItShows('Ideal for gardening themes.'), '');
{
  const image = { variants: { w400: '/img/a-400.webp', w800: '/img/a-800.webp' }, alt: 'Person planting lettuce seedlings in a garden', width: 800, height: 600 };
  const [mine] = renderSiteBlocks([{ type: 'image', image, alt: 'Gardener setting young lettuce plants into fresh soil' }], { esc, attr, safeHref });
  const [theirs] = renderSiteBlocks([{ type: 'image', image }], { esc, attr, safeHref });
  ok('585 B1: the words typed in the Image section win on the live page', !!mine && mine.html.includes('alt="Gardener setting young lettuce plants into fresh soil"') && !mine.html.includes('alt="Person planting'), mine?.html.slice(0, 200));
  ok('585 B2: with none typed, the file\'s own description stands', !!theirs && theirs.html.includes('alt="Person planting lettuce seedlings in a garden"'));
}

// ═══ 584: the town ═══
eq('584 A1: the town typed on the sheet splits for the City and State boxes', [townParts('Burbank, CA'), townParts(' Austin '), townParts('')], [{ city: 'Burbank', region: 'CA' }, { city: 'Austin', region: '' }, { city: '', region: '' }]);
eq('584 A2: Google is told the places alone, not the opening\'s words', [areaServedOf('Serving Burbank, CA'), areaServedOf('Proudly serving the San Fernando Valley'), areaServedOf('We serve Glendale and Pasadena'), areaServedOf('Burbank, CA')], ['Burbank, CA', 'San Fernando Valley', 'Glendale and Pasadena', 'Burbank, CA']);

// ═══ 583: the trade's own words ═══
eq('583 A1: Recent activity says "a service", "an FAQ", "a post", never "a update"', [aNoun('service'), aNoun('FAQ'), aNoun('post'), aNoun('update'), aNoun('address & hours')], ['a service', 'an FAQ', 'a post', 'an update', 'an address & hours']);
{
  const g = galleryPayload([], {});
  const home = g.kinds.find((k) => k.key === 'home_services');
  const land = home.exact.find((e) => e.key === 'landscaping');
  ok('583 B1: a landscaper picked on the new-site sheet starts with lawn care, planting and clean-ups', JSON.stringify(land.services) === JSON.stringify(STARTER_BY_KIND.landscaping) && STARTER_BY_KIND.landscaping[0] === 'Lawn care and mowing');
  ok('583 B2: a kind with no three of its own keeps its family\'s', JSON.stringify(home.services) === '["Repairs","Installations","Maintenance"]' && !home.exact.find((e) => e.key === 'contractor').services);
}

console.log(`\n════ BUILDER ITEMS 583, 584, 585: WORDS, TOWN, PHOTOS: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
