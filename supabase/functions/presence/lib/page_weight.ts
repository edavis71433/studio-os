// ── How heavy a published page is (builder list item 211) ─────────────────────────
// Review file 01, finding 1: a Squarespace home page took 58 requests and 1.26 MB, and
// one client's 8.4 MB; a page Studio OS publishes is about 25 kB. That is a selling point,
// so it is kept: a test (page_weight_211_test.mjs) fails when any page of any template's
// samples passes PAGE_WEIGHT_LIMIT_KB, and the pitch pack quotes the same numbers.
//
// A page's weight is what a phone must fetch before it can draw it: the page itself and
// the style sheets and scripts it loads from the site. Photos are left out: they are sized
// to the screen and wait until they are scrolled to.

/** The most a published page may weigh, in kB, as a phone downloads it (builder item 743, Dec 13 2026:
 *  compressed, with its fonts and every script it loads; downloadBytes). Before that the test counted
 *  the bytes before compression with the phone bar off and the booking files and fonts left out, so
 *  the promise left those out; with the phone bar on, the full sample's heaviest page is about 110 kB
 *  before compression and about 76 kB downloaded. */
export const PAGE_WEIGHT_LIMIT_KB = 100;
/** What a typical site's pages weigh, in kB, at most (the test keeps it true). Nov 22 2026: 30 became
 *  40 when every page took on the phone menu, the shell's rules and the site's one script file
 *  (items 288, 292, 298, 306): about 6 kB more before compression, 2 kB after. Nov 29 2026: 40
 *  became 42 when every phone page took on a Call button beside Menu and a Call row in its menu,
 *  and the menu its dim, its marked page and room beside a phone's camera (items 462 and 469):
 *  about 1 kB more before compression: the heaviest typical page is 40.9 kB, 72 bytes under 40, so 42 leaves room.
 *  Dec 6 2026: 42 became 43 when the menu learned to fold wherever the header's row doesn't fit (builder item
 *  470): the site's one script file measures the row, about 0.8 kB more before compression and 0.3 kB after; the
 *  heaviest typical page, Harbor's home with the Message us button on (item 514), is 42.5 kB.
 *  Dec 13 2026: 43 became 44 when the form sender on a page with a form learned to send photos with their
 *  progress and to try a failed send once more (review Dec 13, builder 714 and 718): about 0.9 kB more
 *  before compression; the heaviest typical page, Atelier's Contact with the Message us button on, is 43.0 kB.
 *  Dec 13 2026 (round nine's budgets): 44 came down to 43.5, what main measured then (43.0 kB, Atelier's
 *  Contact) and half a kB. Merged with main at 73923f67 the heaviest typical page is Harbor's home with the
 *  Message us button on, 42.6 kB, so 43.5 leaves 0.9 kB. A raise needs the measured page and what added the weight, here. */
export const TYPICAL_PAGE_KB = 43.5;

import { bookingScript, BOOKING_FILES } from './site_send.ts';

const enc = new TextEncoder();
const BOOKING_LOADER_TAG = bookingScript();
const BOOKING_PARTS = Object.keys(BOOKING_FILES).map((p) => p.replace(/^\//, ''));
const bytesOf = (v: string | Uint8Array): number => (typeof v === 'string' ? enc.encode(v).length : v.byteLength);

/** Builder item 743 (review 02 #8): the fonts a published page loads, measured on a live site on
 *  Dec 13 2026 (two woff2 files, 46.5 kB, already compressed). A publish copies them from storage, so
 *  what a render draws doesn't hold them; the download figure adds them as measured. */
export const FONT_KB = 47;

const text = (v: string | Uint8Array) => (typeof v === 'string' ? v : new TextDecoder().decode(v));

/** Each page's weight in bytes, heaviest first: the page, the site's own style sheets and scripts it
 *  names, and (builder item 743) on a page with the booking form, the form's two script files, which
 *  its loader adds as the form comes near (they were left out: a script loads them, not the page).
 *  A file the site's shared script loads only when asked (the Message us bubble's booking) waits, as
 *  a photo does, and isn't counted. Pure. */
export function pageWeights(files: Record<string, string | Uint8Array>): Array<{ path: string; bytes: number; parts: string[] }> {
  const out: Array<{ path: string; bytes: number; parts: string[] }> = [];
  for (const [path, body] of Object.entries(files)) {
    if (!path.endsWith('.html')) continue;
    const html = text(body);
    const parts = [...new Set([...html.matchAll(/(?:href|src)="\/?([^"?#:]+\.(?:css|js))(?:[?#][^"]*)?"/g)].map((m) => m[1]))].filter((p) => files[p] !== undefined);
    if (html.includes(BOOKING_LOADER_TAG)) for (const p of BOOKING_PARTS) if (files[p] !== undefined && !parts.includes(p)) parts.push(p);
    out.push({ path, bytes: bytesOf(body) + parts.reduce((n, p) => n + bytesOf(files[p]), 0), parts });
  }
  return out.sort((a, b) => b.bytes - a.bytes);
}

/** Builder item 743: what a phone downloads for a page, the number the "under 100 kB" promise means:
 *  the page and each file it loads, compressed as the host sends them (gzip here; the live host's
 *  brotli is smaller still), plus the fonts as measured (FONT_KB). Photos are left out: they are sized
 *  to the screen and wait until they are scrolled to. */
export async function downloadBytes(files: Record<string, string | Uint8Array>, page: { path: string; parts: string[] }): Promise<number> {
  const gz = async (v: string | Uint8Array) => {
    const bytes: Uint8Array<ArrayBuffer> = typeof v === 'string' ? new Uint8Array(enc.encode(v)) : new Uint8Array(v);   // a plain buffer, as Blob takes
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    return (await new Response(stream).arrayBuffer()).byteLength;
  };
  let n = await gz(files[page.path]);
  for (const p of page.parts) n += await gz(files[p]);
  return n + FONT_KB * 1024;
}
