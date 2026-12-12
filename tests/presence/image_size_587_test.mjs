// ── Builder item 587, its last part: an Image section's height and size ──
// A portrait stock photo in an Image section was drawn about 1,550 px tall on a computer, two
// screens, from a 666 px copy, with no size choice. A tall photo now keeps to most of a screen
// (80% of it, 760 px at most), and the owner picks Full width, Medium or Small in the section's
// card. Drives the real validator, the drawing and the trimmed styles. Pure.
//   deno run --allow-read --allow-env tests/presence/image_size_587_test.mjs
import { validateBlocks, resolveBlockMedia, renderSiteBlocks, sectionStyles } from '../../supabase/functions/presence/lib/site_blocks.ts';
import { esc, attr, safeHref } from '../../supabase/functions/presence/lib/markdown.ts';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const ctx = { esc, attr, safeHref };
const ID = '00000001-0000-4000-8000-000000000001';
const photo = (w, h) => () => ({ alt: 'A garden path', variants: { w400: '/img/p-400.webp', w800: '/img/p-800.webp' }, width: w, height: h });
const draw = (block, w, h) => renderSiteBlocks(resolveBlockMedia(validateBlocks([block]), photo(w, h)), ctx)[0].html;
const fig = (html) => (/<figure class="([^"]*)"/.exec(html) || [])[1] || '';

{
  const v = validateBlocks([{ type: 'image', image_id: ID, size: 'm' }, { type: 'image', image_id: ID, size: 's' }, { type: 'image', image_id: ID, size: 'huge' }, { type: 'image', image_id: ID }]);
  ok('the size is kept when it is small or medium, and dropped otherwise', v[0].size === 'm' && v[1].size === 's' && !('size' in v[2]) && !('size' in v[3]), JSON.stringify(v));
}
{
  ok('a portrait photo keeps to most of a screen', fig(draw({ type: 'image', image_id: ID }, 666, 1000)) === 'img-fig img-tall');
  ok('a landscape photo is drawn as before, full width', fig(draw({ type: 'image', image_id: ID }, 1600, 900)) === 'img-fig');
  ok('a photo with no known size is drawn as before', fig(renderSiteBlocks(resolveBlockMedia(validateBlocks([{ type: 'image', image_id: ID }]), () => ({ alt: 'x', variants: { w800: '/img/p.webp' } })), ctx)[0].html) === 'img-fig');
  ok('medium and small widths', fig(draw({ type: 'image', image_id: ID, size: 'm' }, 1600, 900)) === 'img-fig img-m' && fig(draw({ type: 'image', image_id: ID, size: 's' }, 666, 1000)) === 'img-fig img-s img-tall');
}
{
  const css = sectionStyles(new Set(['block', 'block-image', 'img-fig', 'img-tall', 'img-m']));
  ok('a page with a tall photo carries the height rule', /\.block-image \.img-fig\.img-tall img\{width:auto;max-width:100%;max-height:min\(80vh,760px\);margin-inline:auto\}/.test(css));
  ok('…and the medium width, not the small one it doesn’t use', /\.img-fig\.img-m\{max-width:680px/.test(css) && !/\.img-fig\.img-s\{/.test(css));
}

console.log(`\n════ IMAGE SIZE 587: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
