// ── How a published site's photo files are made (the Nov 30 speed test) ──────
// Every photo goes up in sizes (the template's image_variants: 400, 800, 1,200 and
// 1,600 px wide) and in two formats, AVIF for the browsers that show it and WebP for
// the rest, each made by the storage's image transform at publish time.
//
// The test found a new site's Services page weighing 1.83 MB on a phone: the photos
// were made at quality 80, which for AVIF is far finer than the eye needs (Greenway's
// cover AVIF was 688 kB, bigger than its own WebP), and a phone took the 1,600 px file
// for anything shown wider than 267 px. So: quality 50 for AVIF and 70 for WebP,
// measured on the test site's own photos against the live files (reports/speed-nov-30),
// a 1,200 px step for phones, and a photo whose AVIF is still no smaller than its WebP
// goes up as WebP only.
//
// Pure: lib/media.ts fetches the files and routes/publish.ts applies the choice, and asks for each
// page's first photo at once (eagerFirstPhoto).

/** The encoder quality per format (the transform's 20 to 100 scale). */
export const PHOTO_QUALITY = { avif: 50, webp: 70 } as const;

/** Which way of making photo files this is. Part of every file's address (lib/serializer.ts
 *  variantPath), so a live site's files made the old way are made again on its next publish,
 *  and a visitor's browser, which keeps /img/ files a year, never holds a stale one.
 *  Change it whenever PHOTO_QUALITY or the transform's settings change: the address
 *  promises the bytes behind it. Files made before Nov 30 2026 carry no mark (way 1). */
export const PHOTO_GENERATION = 2;

/** The mark a file's address carries for PHOTO_GENERATION ('' for way 1). */
export const photoMark = (generation = PHOTO_GENERATION): string => (generation > 1 ? `.v${generation}` : '');

/** One photo's files in a publish: its WebP and AVIF addresses at each size. */
export interface PhotoFormats { webp: string[]; avif: string[] }

/** Which photos go up without their AVIF files, decided from what a publish has in hand:
 *  `size(path)` is a fresh file's byte count, or null when the file is the live site's own
 *  (reused, never fetched again). `live(path)` says whether the live site has that file.
 *  - A photo whose files were all fetched now keeps AVIF only when its AVIF files add up
 *    to fewer bytes than its WebP ones.
 *  - A photo the live site already shows keeps the choice it went up with: AVIF stays when
 *    the live site has an AVIF file of it, and stays off when it has WebP files and no AVIF.
 *  Answers the AVIF addresses to leave out. Pure. */
export function avifToDrop(photos: PhotoFormats[], size: (path: string) => number | null, live: (path: string) => boolean): string[] {
  const drop: string[] = [];
  for (const p of photos) {
    if (!p.avif.length || !p.webp.length) continue;
    if (p.avif.some(live)) continue;                                  // it went up with AVIF: keep it
    if (p.webp.some(live)) { drop.push(...p.avif); continue; }        // it went up without: stay without
    const a = p.avif.map(size), w = p.webp.map(size);
    if (a.some((n) => n === null) || w.some((n) => n === null)) continue;
    const sum = (xs: Array<number | null>) => xs.reduce((t: number, n) => t + (n || 0), 0);
    if (sum(a) >= sum(w)) drop.push(...p.avif);
  }
  return drop;
}

/** A page without the AVIF files `drop` names: each <picture>'s AVIF <source> naming one goes,
 *  and its WebP <source> and <img> stay, so the browser takes the WebP. Pure. */
export function withoutAvif(html: string, drop: Iterable<string>): string {
  const gone = new Set(drop);
  if (!gone.size || typeof html !== 'string' || !html.includes('.avif')) return html;
  const names = (set: string) => set.split(',').map((c) => c.trim().split(/\s+/)[0]).filter(Boolean);
  return html.replace(/<source type="image\/avif" srcset="([^"]*)"[^>]*>/g, (tag, set: string) => (names(set).some((u) => gone.has(u)) ? '' : tag));
}

/** Review Dec 13, 02 #6: the sizes a photo's files really are, for a srcset: [file key, width]
 *  smallest first. A file is made at its step's width, but never wider than the photo itself (the
 *  photo store doesn't enlarge), so a tall stock photo 867 px wide made "1200" and "1600" files that
 *  were the same 867 px file, and the page told the browser they were 1,200 and 1,600 px wide: a
 *  sharp screen took the "1600" one and drew it soft. Each file is named at its real width now, and
 *  one no wider than the file before it is left out. A photo whose width isn't known keeps the
 *  steps' own widths. Pure. */
export function photoSteps(variants: Record<string, unknown> | null | undefined, photoWidth: unknown): Array<[string, number]> {
  const own = Number(photoWidth);
  const out: Array<[string, number]> = [];
  for (const k of ['w400', 'w800', 'w1200', 'w1600']) {
    if (!variants?.[k]) continue;
    const w = Number.isFinite(own) && own > 0 ? Math.min(Number(k.slice(1)), Math.round(own)) : Number(k.slice(1));
    if (!out.length || w > out[out.length - 1][1]) out.push([k, w]);
  }
  return out;
}

/** Review Dec 13, 02 #7: the welcome photo under the words (a dark or light veil over it) is drawn
 *  wider than the screen on a phone, up to 173% of it for a photo four by three, so even at the two
 *  thirds capAtTwice asks of a sharp phone, an iPhone took the 1,600 px file, three quarters of
 *  what its first visit downloads. Under a veil and behind the words, half is plenty: a sharp phone
 *  is asked for half the width, and takes the 1,200 px file (about 90 kB less as AVIF). The list
 *  then starts with its own sharp-screen entry, which capAtTwice leaves as it is. Pure. */
export function veiledSizes(sizes: string): string {
  const list = String(sizes || '').trim();
  const m = /^\(max-width:\s*(\d+)px\)\s+(\d+(?:\.\d+)?)vw/.exec(list);
  if (!m || list.startsWith(DENSE)) return sizes;
  return `${DENSE} and (max-width:${m[1]}px) ${Math.round(Number(m[2]) / 2)}vw, ${list}`;
}

/** A phone with three screen pixels to each point is sent photos as if it had two (the Nov 30
 *  speed test): at that density the difference doesn't show in a photo, and the file is about half
 *  the bytes. On Greenway's Services page that took the largest paint on the test's slowed phone
 *  from 2.95 s to 2.10 s. The list's first entry (the phone's, held upright) gets a twin at two
 *  thirds of its width, asked only of such a screen; a browser that can't read the condition, and a
 *  phone held sideways, read the list as it was. A list it can't read is left as it is. Pure. */
export function capAtTwice(sizes: string): string {
  const list = String(sizes || '').trim();
  if (!list || list.startsWith(DENSE)) return sizes;
  const first = list.split(',')[0].trim();
  const m = /^(\(.*\))\s+(\d+(?:\.\d+)?)(vw|px)$/.exec(first) || /^()(\d+(?:\.\d+)?)(vw|px)$/.exec(first);
  if (!m) return sizes;
  const small = `${Math.round((Number(m[2]) * 2) / 3)}${m[3]}`;
  return `${m[1] ? `${DENSE} and ${m[1]}` : DENSE} ${small}, ${list}`;
}
const DENSE = '(min-resolution:2.5dppx)';

/** Item 308, redone after the Nov 30 speed test (bug 4): the first photo on a published page with
 *  no eager one is the main thing the page paints, so the page asks for it at once and first: its
 *  <img> loses loading="lazy" and gains fetchpriority="high". The page's own <picture> still picks
 *  the format and the size, so every browser fetches it once. A preload in the head did not: one
 *  naming the <img>'s WebP made a browser that shows AVIF fetch the photo twice, and Safari fetched
 *  even an AVIF preload a second time for the lazy <img>. Pure. */
export function eagerFirstPhoto(html: string): string {
  if (typeof html !== 'string' || html.includes('fetchpriority="high"')) return html;
  return html.replace(/(<img src="[^"]*"[^>]*?) loading="lazy"/, '$1 fetchpriority="high"');
}
