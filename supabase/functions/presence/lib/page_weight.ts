// ── How heavy a published page is (builder list item 211) ─────────────────────────
// Review file 01, finding 1: a Squarespace home page took 58 requests and 1.26 MB, and
// one client's 8.4 MB; a page Studio OS publishes is about 25 kB. That is a selling point,
// so it is kept: a test (page_weight_211_test.mjs) fails when any page of any template's
// samples passes PAGE_WEIGHT_LIMIT_KB, and the pitch pack quotes the same numbers.
//
// A page's weight is what a phone must fetch before it can draw it: the page itself and
// the style sheets and scripts it loads from the site. Photos are left out: they are sized
// to the screen and wait until they are scrolled to.

/** The most a published page may weigh, in kB. */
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
 *  before compression; the heaviest typical page, Atelier's Contact with the Message us button on, is 43.0 kB. */
export const TYPICAL_PAGE_KB = 44;

const enc = new TextEncoder();
const bytesOf = (v: string | Uint8Array): number => (typeof v === 'string' ? enc.encode(v).length : v.byteLength);

/** Each page's weight in bytes, heaviest first: the page and the site's own style sheets
 *  and scripts it names. Pure. */
export function pageWeights(files: Record<string, string | Uint8Array>): Array<{ path: string; bytes: number; parts: string[] }> {
  const out: Array<{ path: string; bytes: number; parts: string[] }> = [];
  for (const [path, body] of Object.entries(files)) {
    if (!path.endsWith('.html')) continue;
    const html = typeof body === 'string' ? body : new TextDecoder().decode(body);
    const parts = [...new Set([...html.matchAll(/(?:href|src)="\/?([^"?#:]+\.(?:css|js))(?:[?#][^"]*)?"/g)].map((m) => m[1]))].filter((p) => files[p] !== undefined);
    out.push({ path, bytes: bytesOf(body) + parts.reduce((n, p) => n + bytesOf(files[p]), 0), parts });
  }
  return out.sort((a, b) => b.bytes - a.bytes);
}
