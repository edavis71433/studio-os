// ── The sixth full review (Dec 13 2026), round eight, 02 #6 and #7: the sizes a page offers its photos in ──
//   deno run --allow-read --allow-env tests/presence/photo_sizes_dec_13_test.mjs
//
// 02 #6: a photo's files are made at 400, 800, 1,200 and 1,600 px wide, but never wider than the photo
// (the store doesn't enlarge). A tall stock photo comes in 1,300 px tall, so 867 px wide: its "1200"
// and "1600" files were the same 867 px file, yet the page said they were 1,200 and 1,600 px wide, and
// a sharp screen took the "1600" one and drew it soft. Each file is now offered at its real width.
// 02 #7: the welcome photo under the words is drawn 173% of a phone's width (a photo four by three), so
// even at two thirds an iPhone took the 1,600 px file. Under the veil, half is plenty.
// The browser's own pick (tests/e2e/sites-fixes-dec-13.spec.ts) is modelled here by its rule: the
// first sizes entry whose condition holds gives the slot; the smallest file at least slot x density.
const P = '../../supabase/functions/presence';
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
const { validateBlocks, resolveBlockMedia, renderSiteBlocks } = await import(`${P}/lib/site_blocks.ts`);
const PF = await import(`${P}/lib/photo_files.ts`);
const { fullFixture } = await import('./full_fixture.mjs');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const V = (base) => ({ w400: `/img/${base}-400.webp`, w800: `/img/${base}-800.webp`, w1200: `/img/${base}-1200.webp`, w1600: `/img/${base}-1600.webp` });
const srcsetOf = (html, type = 'image/webp') => (new RegExp(`<source type="${type.replace('/', '\\/')}" srcset="([^"]*)"`).exec(html) || [])[1] || '';
// The browser's rule, for a phone `vw` points wide at `dppx` screen pixels to a point.
function pick(sizes, srcset, vw, dppx) {
  const holds = (cond) => cond.split(/\s+and\s+/).every((c) => {
    const m = /\((min-resolution|max-width):\s*([\d.]+)(dppx|px)\)/.exec(c.trim());
    return !m ? false : m[1] === 'min-resolution' ? dppx >= Number(m[2]) : vw <= Number(m[2]);
  });
  let slot = vw;
  for (const part of sizes.split(',').map((x) => x.trim())) {
    const m = /^(.*?)\s*(\d+(?:\.\d+)?)(vw|px)$/.exec(part);
    if (!m) continue;
    if (!m[1] || holds(m[1])) { slot = m[3] === 'vw' ? (vw * Number(m[2])) / 100 : Number(m[2]); break; }
  }
  const cands = srcset.split(',').map((c) => c.trim().split(/\s+/)).map(([u, w]) => ({ u, w: parseInt(w, 10) })).sort((a, b) => a.w - b.w);
  const need = slot * dppx;
  return (cands.find((c) => c.w >= need) || cands[cands.length - 1]).u;
}

// ═══ A · each file at the width it really is ═══
{
  const steps = PF.photoSteps;
  ok('A1: there is one rule for the widths a photo\'s files are offered at', typeof steps === 'function');
  if (typeof steps === 'function') {
    ok('A2: a photo 867 px wide: 400, 800, then its "1200" file at 867, and no "1600"', JSON.stringify(steps(V('t'), 867)) === JSON.stringify([['w400', 400], ['w800', 800], ['w1200', 867]]), JSON.stringify(steps(V('t'), 867)));
    ok('A3: a photo 1,300 px wide: its "1600" file at 1,300', JSON.stringify(steps(V('s'), 1300)) === JSON.stringify([['w400', 400], ['w800', 800], ['w1200', 1200], ['w1600', 1300]]));
    ok('A4: a photo wider than 1,600 px, or of no known width, keeps the four steps', JSON.stringify(steps(V('l'), 2400)) === JSON.stringify(steps(V('l'), undefined)) && steps(V('l'), 2400).map(([, w]) => w).join() === '400,800,1200,1600');
  }
  const blocks = validateBlocks([{ type: 'gallery', image_ids: ['00000000-0000-4000-8000-000000001306', '00000000-0000-4000-8000-000000001307'] }]);
  const tall = { alt: 'A tall stock photo', variants: V('tall'), width: 867, height: 1300 }, wide = { alt: 'A wide photo', variants: V('wide'), width: 2400, height: 1600 };
  const html = renderSiteBlocks(resolveBlockMedia(blocks, (id) => (id.endsWith('1306') ? tall : wide)), { esc, attr, safeHref }).map((r) => r.html).join('');
  const sets = [...html.matchAll(/<source type="image\/webp" srcset="([^"]*)"/g)].map((m) => m[1]);
  ok('A5: in a gallery, the tall photo\'s files say 400, 800 and 867 px; none claims 1,200 or 1,600', sets[0] === '/img/tall-400.webp 400w, /img/tall-800.webp 800w, /img/tall-1200.webp 867w', sets[0]);
  ok('A6: …and the wide photo\'s say all four', sets[1] === '/img/wide-400.webp 400w, /img/wide-800.webp 800w, /img/wide-1200.webp 1200w, /img/wide-1600.webp 1600w', sets[1]);
}

// ═══ B · the welcome photo under the words, on an iPhone ═══
{
  const SITE = { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' };
  for (const [layout, w, h] of [['photo', 1600, 1200], ['photo-light', 1600, 1067]]) {
    const snap = fullFixture('harbor');
    snap.content.settings = { ...snap.content.settings, hero_layout: layout, cover: { alt: 'The shop', width: w, height: h, variants: V('cover') } };
    const home = String((await renderSnapshot(snap, SITE))['index.html']);
    const bg = home.slice(home.indexOf('class="hero-bg"'), home.indexOf('</picture>', home.indexOf('class="hero-bg"')));
    const sizes = (/<source type="image\/avif" srcset="[^"]*" sizes="([^"]*)"/.exec(bg) || [])[1] || '';
    const avif = srcsetOf(bg, 'image/avif');
    const got = pick(sizes, avif, 390, 3);
    ok(`B: a ${w} by ${h} welcome photo under the words (${layout}): an iPhone (390 points, 3 pixels a point) takes the 1,200 px file, not the 1,600`, got === '/img/cover-1200.avif', `${got} from sizes="${sizes}"`);
    ok(`…a computer still takes the 1,600 px file (${layout})`, pick(sizes, avif, 1280, 1) === '/img/cover-1600.avif' && pick(sizes, avif, 1440, 2) === '/img/cover-1600.avif');
  }
}

const fails = results.filter((r) => !r.p);
console.log(`\n════ PHOTO SIZES (review Dec 13, 02 #6 and #7): ${results.length - fails.length}/${results.length} PASSED ════`);
if (fails.length) { for (const f of fails) console.log(' FAIL:', f.n); Deno.exit(1); }
