// ── Lighter photos on published sites (the Nov 30 speed test, change 2 and bug 4) ──
//   deno run --allow-read --allow-env tests/presence/photo_files_nov30_test.mjs
// 1. a photo whose AVIF files are no smaller than its WebP ones goes up as WebP only, and a
//    photo keeps the choice it went up with on the next publish (lib/photo_files.ts avifToDrop)
// 2. the pages stop naming the AVIF files left out: the <source> goes (withoutAvif)
// 3. the publish's fetch (lib/media.ts fetchVariants): each format at its own quality, the
//    1,200 px size, the choice made from the bytes, and a photo shown without AVIF never made
//    in AVIF again
// 4. a site's photos are offered at 400, 800, 1,200 and 1,600 px, in files whose address
//    names how they were made; published, the first photo on an inner page is asked for at once
//    by the page itself, so each browser fetches it once (bug 4)
// 5. the welcome photo behind the words asks for a file wide enough for a phone's tall crop
// 6. a section copied before the new file names still counts as copied (its print is the same)
// 7. a phone at three screen pixels a point is sent photos for two (capAtTwice)
import { avifToDrop, withoutAvif, PHOTO_QUALITY, photoMark, capAtTwice, eagerFirstPhoto } from '../../supabase/functions/presence/lib/photo_files.ts';
import { fetchVariants } from '../../supabase/functions/presence/lib/media.ts';
import { mediaResolver } from '../../supabase/functions/presence/lib/serializer.ts';
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { coverSizes } from '../../supabase/functions/presence/lib/template_kit.ts';
import { printSections } from '../../supabase/functions/presence/lib/site_layout.ts';
import { fixture } from './full_fixture.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name, detail); } };

const photo = (id) => ({ webp: [400, 800, 1200, 1600].map((w) => `/img/${id}-${w}.v2.webp`), avif: [400, 800, 1200, 1600].map((w) => `/img/${id}-${w}.v2.avif`) });

// ═══ 1. which photos go up without AVIF ═══
{
  const big = photo('aaaa0001'), small = photo('aaaa0002'), even = photo('aaaa0003');
  const bytes = new Map([
    ...big.webp.map((p) => [p, 100]), ...big.avif.map((p) => [p, 130]),       // a lawn at quality 80: AVIF bigger
    ...small.webp.map((p) => [p, 100]), ...small.avif.map((p) => [p, 60]),
    ...even.webp.map((p) => [p, 100]), ...even.avif.map((p) => [p, 100]),
  ]);
  const drop = avifToDrop([big, small, even], (p) => bytes.get(p) ?? null, () => false);
  ok('1 a photo whose AVIF files add up to more bytes goes up without them', big.avif.every((p) => drop.includes(p)));
  ok('1 a photo whose AVIF files are smaller keeps them', small.avif.every((p) => !drop.includes(p)));
  ok('1 a tie goes to WebP, which every browser shows', even.avif.every((p) => drop.includes(p)));
  ok('1 never a WebP file', !drop.some((p) => p.endsWith('.webp')));

  // the next publish: the live site's files say which way each photo went up
  const liveSet = new Set([...big.webp, ...small.webp, ...small.avif]);
  const again = avifToDrop([big, small], () => null, (p) => liveSet.has(p));
  ok('1 a photo the live site shows without AVIF stays without, with nothing fetched to decide', big.avif.every((p) => again.includes(p)));
  ok('1 a photo the live site shows with AVIF keeps it', small.avif.every((p) => !again.includes(p)));
  // a site published before this change has both formats live: nothing changes for it
  const old = { webp: ['/img/aaaa0004-400.webp', '/img/aaaa0004-1600.webp'], avif: ['/img/aaaa0004-400.avif', '/img/aaaa0004-1600.avif'] };
  ok('1 a photo that went up in both formats before keeps both', avifToDrop([old], () => null, () => true).length === 0);
  ok('1 a photo with a size not known (a reused file) is left as it is', avifToDrop([photo('aaaa0005')], () => null, () => false).length === 0);
  ok('1 a document (no AVIF at all) is never touched', avifToDrop([{ webp: [], avif: [] }, { webp: ['/files/x.pdf'], avif: [] }], () => 1, () => false).length === 0);
}

// ═══ 2. the pages stop naming what was left out ═══
{
  const set = (id, fmt) => [400, 800, 1200, 1600].map((w) => `/img/${id}-${w}.v2.${fmt} ${w}w`).join(', ');
  const pic = (id) => `<picture><source type="image/avif" srcset="${set(id, 'avif')}" sizes="(max-width:640px) 100vw, 320px"><source type="image/webp" srcset="${set(id, 'webp')}" sizes="(max-width:640px) 100vw, 320px"><img src="/img/${id}-800.v2.webp" srcset="${set(id, 'webp')}" sizes="(max-width:640px) 100vw, 320px" alt="A lawn" width="975" height="1300" loading="lazy" decoding="async"></picture>`;
  const page = `<!DOCTYPE html><html><head></head><body>${pic('bbbb0001')}${pic('bbbb0002')}</body></html>`;
  const out = withoutAvif(page, photo('bbbb0001').avif);
  ok('2 the AVIF <source> of a photo left out goes', !out.includes('bbbb0001-400.v2.avif') && !/bbbb0001[^"]*\.avif/.test(out));
  ok('2 its WebP <source> and <img> stay as they were', out.includes(`<source type="image/webp" srcset="${set('bbbb0001', 'webp')}"`) && out.includes('<img src="/img/bbbb0001-800.v2.webp"'));
  ok('2 another photo keeps its AVIF', out.includes(`<source type="image/avif" srcset="${set('bbbb0002', 'avif')}"`));
  ok('2 a page that names none of them is untouched, byte for byte', withoutAvif(page, photo('cccc0001').avif) === page && withoutAvif(page, []) === page);
  ok('2 doing it twice changes nothing more', withoutAvif(out, photo('bbbb0001').avif) === out);
  ok('2 what is left is still one picture per photo', (out.match(/<picture>/g) || []).length === 2 && (out.match(/<\/picture>/g) || []).length === 2);
}

// ═══ 3. the publish's fetch ═══
{
  const realFetch = globalThis.fetch;
  const asked = [];
  // a lawn (AVIF bigger) and a portrait (AVIF smaller), as the transform would make them
  const sizeOf = (url) => {
    const fmt = /format=(\w+)/.exec(url)?.[1], w = Number(/width=(\d+)/.exec(url)?.[1]);
    const lawn = url.includes('lawn.jpg');
    return Math.round(w * (fmt === 'avif' ? (lawn ? 1.3 : 0.5) : 1));
  };
  globalThis.fetch = async (url) => { asked.push(String(url)); return new Response(new Uint8Array(sizeOf(String(url)))); };
  const entry = (id, file) => {
    const sp = `presence-media/site/${file}`;
    return { media_id: id, storage_path: sp, variants: [400, 800, 1200, 1600].flatMap((w) => [
      { name: `w${w}`, width: w, format: 'webp', output_path: `/img/${id}-${w}.v2.webp` },
      { name: `w${w}_avif`, width: w, format: 'avif', output_path: `/img/${id}-${w}.v2.avif` },
    ]) };
  };
  try {
    const manifest = [entry('dddd0001', 'lawn.jpg'), entry('dddd0002', 'portrait.jpg')];
    const first = await fetchVariants(manifest, null, { smallerOnly: true });
    const render = asked.filter((u) => u.includes('/render/image/'));
    ok('3 every size of both formats is made once, the 1,200 px one too', render.length === 16 && render.filter((u) => u.includes('width=1200')).length === 4);
    ok('3 AVIF at its own quality, WebP at its own', render.filter((u) => u.includes('format=avif')).every((u) => u.endsWith(`quality=${PHOTO_QUALITY.avif}`)) && render.filter((u) => u.includes('format=webp')).every((u) => u.endsWith(`quality=${PHOTO_QUALITY.webp}`)) && PHOTO_QUALITY.avif < 80 && PHOTO_QUALITY.webp < 80);
    ok('3 the lawn goes up as WebP only: its AVIF files are not sent', [400, 800, 1200, 1600].every((w) => !(`img/dddd0001-${w}.v2.avif` in first.files) && `img/dddd0001-${w}.v2.webp` in first.files));
    ok('3 and the pages are told which to stop naming', first.noAvif.length === 4 && first.noAvif.every((p) => p.startsWith('/img/dddd0001-') && p.endsWith('.avif')));
    ok('3 the portrait keeps both formats', [400, 800, 1200, 1600].every((w) => `img/dddd0002-${w}.v2.avif` in first.files && `img/dddd0002-${w}.v2.webp` in first.files));
    ok('3 nothing failed', first.failed.length === 0);

    // the next publish, from what the live site went up with
    const known = Object.fromEntries(Object.keys(first.files).map((p) => ['/' + p, 'sha-' + p]));
    asked.length = 0;
    const second = await fetchVariants(manifest, known, { smallerOnly: true });
    ok('3 next time nothing is made again: every file the live site has is reused', asked.length === 0 && second.reused === 12, `${asked.length} asked, ${second.reused} reused`);
    ok('3 and the lawn stays WebP only, without its AVIF being made to decide', second.noAvif.length === 4 && Object.keys(second.files).every((p) => !p.startsWith('img/dddd0001-') || p.endsWith('.webp')));
    ok('3 the portrait keeps its AVIF', Object.keys(second.files).filter((p) => p.endsWith('.avif')).length === 4);

    // a handover pack (no choice asked for) still gets every file
    asked.length = 0;
    const all = await fetchVariants(manifest);
    ok('3 without the choice every file comes back, as before', Object.keys(all.files).length === 16 && all.noAvif.length === 0);
  } finally {
    globalThis.fetch = realFetch;
  }
}

// ═══ 4. a site's photos: four sizes, named for how they were made, preloaded as shown ═══
{
  const media = [{ id: '11111111-1111-4111-8111-111111111111', storage_path: 'presence-media/site/mower.jpg', alt_text: 'A mower on the lawn', mime: 'image/jpeg', width: 3024, height: 4032 }];
  const base = fixture('harbor');
  const { ref, used } = mediaResolver(media, { image_variants: { w400: { width: 400, format: 'webp' }, w800: { width: 800, format: 'webp' }, w1200: { width: 1200, format: 'webp' }, w1600: { width: 1600, format: 'webp' } } });
  const m = ref(media[0].id);
  ok('4 a photo is offered at 400, 800, 1,200 and 1,600 px', JSON.stringify(Object.keys(m.variants)) === JSON.stringify(['w400', 'w800', 'w1200', 'w1600']));
  ok('4 its files are named for the way they are made now', Object.values(m.variants).every((p) => p.endsWith(`${photoMark()}.webp`)) && photoMark() === '.v2');
  ok('4 and the publish makes each in both formats', used()[0].variants.length === 8 && used()[0].variants.filter((v) => v.format === 'avif').length === 4);

  const snap = structuredClone(base);
  snap.content.offerings = snap.content.offerings.map((o, i) => ({ ...o, media: i === 0 ? m : null }));
  const files = await renderSnapshot(snap, { baseUrl: 'https://plumber.example' });
  const page = Object.entries(files).find(([k, v]) => k !== 'index.html' && k.endsWith('.html') && String(v).includes('A mower on the lawn'));
  ok('4 an inner page shows the photo', !!page, Object.keys(files).filter((k) => k.endsWith('.html')).join(','));
  if (page) {
    const html = String(page[1]);
    const pic = /<picture>[\s\S]*?A mower on the lawn[\s\S]*?<\/picture>/.exec(html)?.[0] || '';
    const avifSet = /type="image\/avif" srcset="([^"]*)"/.exec(pic)?.[1] || '';
    ok('4 the picture offers the 1,200 px file in both formats', /-1200\.v2\.avif 1200w/.test(avifSet) && /<source type="image\/webp" srcset="[^"]*-1200\.v2\.webp 1200w/.test(pic) && /<img [^>]*srcset="[^"]*-1200\.v2\.webp 1200w/.test(pic));
    ok('4 drawn, the page names no photo in its head (the editor\'s canvas draws it as it is)', !html.includes('rel="preload" as="image"'));
    const pub = /<picture>[\s\S]*?A mower on the lawn[\s\S]*?<\/picture>/.exec(eagerFirstPhoto(html))?.[0] || '';
    ok('4 bug 4: published, the photo is asked for at once by the page itself, not by a preload of another format', /<img [^>]*fetchpriority="high"/.test(pub) && !/loading="lazy"/.test(pub) && pub.includes('<source type="image/avif"'), pub.slice(0, 300));
  }
  // a version saved before the change (three sizes, no mark) draws as it did, its first photo asked for at once
  const oldPic = '<picture><source type="image/avif" srcset="/img/eeee0001-400.avif 400w, /img/eeee0001-800.avif 800w, /img/eeee0001-1600.avif 1600w" sizes="100vw"><source type="image/webp" srcset="/img/eeee0001-400.webp 400w" sizes="100vw"><img src="/img/eeee0001-800.webp" alt="" loading="lazy"></picture>';
  ok('4 a version saved before draws its three sizes as before', eagerFirstPhoto(oldPic) === oldPic.replace(' loading="lazy"', ' fetchpriority="high"'));
}

// ═══ 5. the welcome photo behind the words, on a phone ═══
{
  ok('5 a landscape photo asks for its tall-crop width on a phone, the screen width elsewhere', coverSizes({ width: 2999, height: 2249 }) === '(max-width:640px) 173vw, 100vw');
  ok('5 a wide one asks for more', coverSizes({ width: 1600, height: 900 }) === '(max-width:640px) 231vw, 100vw');
  ok('5 a portrait photo fills a phone across: the screen width', coverSizes({ width: 3024, height: 4032 }) === '100vw');
  ok('5 a photo with no known shape: the screen width, as before', coverSizes({}) === '100vw' && coverSizes(null) === '100vw');
}

// ═══ 6. a copied section's print does not move with the new file names ═══
{
  const section = (paths) => ({ settings: { blocks: [{ type: 'image', title: 'Our yard', image: { alt: 'A lawn', variants: paths } }] } });
  const before = printSections(section({ w400: '/img/ffff0001-400.webp', w800: '/img/ffff0001-800.webp', w1600: '/img/ffff0001-1600.webp' }))[0]?.print;
  const after = printSections(section({ w400: '/img/ffff0001-400.v2.webp', w800: '/img/ffff0001-800.v2.webp', w1200: '/img/ffff0001-1200.v2.webp', w1600: '/img/ffff0001-1600.v2.webp' }))[0]?.print;
  const other = printSections(section({ w400: '/img/ffff0002-400.v2.webp' }))[0]?.print;
  ok('6 the same photo prints the same, made either way', !!before && before === after);
  ok('6 another photo still prints differently', !!other && other !== after);
}

// ═══ 7. a phone at three pixels a point is sent photos as if it had two ═══
{
  ok('7 the phone\'s entry gets a twin at two thirds, asked only of such a screen, ahead of the list as it was',
    capAtTwice('(max-width:640px) 100vw, 320px') === '(min-resolution:2.5dppx) and (max-width:640px) 67vw, (max-width:640px) 100vw, 320px');
  ok('7 a single width too', capAtTwice('100vw') === '(min-resolution:2.5dppx) 67vw, 100vw' && capAtTwice('150px') === '(min-resolution:2.5dppx) 100px, 150px');
  ok('7 doing it twice changes nothing more', capAtTwice(capAtTwice('(max-width:900px) 100vw, 820px')) === capAtTwice('(max-width:900px) 100vw, 820px'));
  ok('7 a list it can\'t read is left as it is', capAtTwice('calc(100vw - 2rem)') === 'calc(100vw - 2rem)' && capAtTwice('') === '');
  const media = [{ id: '22222222-2222-4222-8222-222222222222', storage_path: 'presence-media/site/hedge.jpg', alt_text: 'A trimmed hedge', mime: 'image/jpeg', width: 1600, height: 1200 }];
  const { ref } = mediaResolver(media, { image_variants: { w400: { width: 400, format: 'webp' }, w800: { width: 800, format: 'webp' }, w1200: { width: 1200, format: 'webp' }, w1600: { width: 1600, format: 'webp' } } });
  const snap = structuredClone(fixture('harbor'));
  snap.content.offerings = snap.content.offerings.map((o, i) => ({ ...o, media: i === 0 ? ref(media[0].id) : null }));
  const files = await renderSnapshot(snap, { baseUrl: 'https://plumber.example' });
  const pics = Object.entries(files).filter(([k]) => k.endsWith('.html')).flatMap(([, v]) => String(v).match(/<picture>[\s\S]*?<\/picture>/g) || []);
  ok('7 every picture a page draws carries the twins on both its sources (the <img>, read by no browser that shows either, keeps its list)', pics.length > 0 && pics.every((p) => (p.match(/<source [^>]*sizes="\(min-resolution:2\.5dppx\)/g) || []).length === 2 && !/<img [^>]*sizes="\(min-resolution/.test(p)), String(pics.length));
}

console.log(`\n════ PHOTO FILES (NOV 30): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
