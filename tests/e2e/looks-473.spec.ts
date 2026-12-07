import { test, expect, Page, Route } from '@playwright/test';

// Builder item 473: under the "Hard hat" look the site failed the product's own contrast check,
// "Words too faint for their background, Home, 1.5 to 1". Traced to the check itself: the white words
// over the welcome photo were measured against the page's yellow paper, because the photo is a
// picture laid behind them (and a dark veil over it), not a background the check could read. It now
// leaves words over a photo layer alone, as it always did over a background picture, and still finds
// faint words everywhere else. This runs the real check (a11y-check.js) in the browser.
const PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{margin:0;background:#f2c230;color:#111;font:16px system-ui}
.hero-photo{position:relative;isolation:isolate;overflow:hidden;min-height:420px;display:flex;align-items:center}
.hero-photo .hero-bg{position:absolute;inset:0;z-index:-2}.hero-photo .hero-bg img{width:100%;height:100%;object-fit:cover;display:block}
.hero-photo::before{content:"";position:absolute;inset:0;z-index:-1;background:rgba(12,10,16,.55)}
.hero-photo,.hero-photo h1,.hero-photo .tagline{color:#fff}.kicker{background:rgba(255,255,255,.16);padding:4px 10px;border-radius:999px}
section{padding:40px 24px}.pale{color:#e9d27a}.card{background:#fff;padding:20px}.card .soft{color:#c4c4c4}</style></head><body>
<main id="main"><section class="hero hero-photo veil-dark" data-dds-core="hero"><div class="hero-bg" aria-hidden="true"><picture><img src="/zz-look/photo.svg" alt=""></picture></div>
<div class="wrap hero-copy"><p class="kicker">Glendale, Burbank and Pasadena</p><h1>Copper Line Plumbing</h1><p class="tagline">Licensed plumbers, same-day repairs</p></div></section>
<section data-dds-core="about"><h2>About us</h2><p>Family run since 1998.</p><p class="pale">Pale words on the yellow paper</p></section>
<section data-dds-core="faqs"><div class="card"><p class="soft">Grey words on a white card</p></div></section></main></body></html>`;
const PHOTO = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#d9d9d9"/></svg>';

async function check(page: Page) {
  await page.route('**/zz-look/photo.svg', (r: Route) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: PHOTO }));
  await page.route('**/zz-look/', (r: Route) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE }));
  await page.goto('/zz-look/');
  await page.addScriptTag({ url: '/a11y-check.js' });
  return page.evaluate(() => (window as unknown as { DDSA11Y: { checkDocument: (d: Document) => Array<{ kind: string; words?: string; ratio?: number }> } }).DDSA11Y
    .checkDocument(document).filter((f) => f.kind === 'faint').map((f) => `${f.words} ${f.ratio}`));
}

test.describe('Builder item 473: the contrast check and words over a photo', () => {
  test('white words over the welcome photo on a yellow look are not called faint; faint words elsewhere still are', async ({ page }) => {
    const faint = await check(page);
    expect(faint.some((f) => /Glendale|Copper Line|Licensed plumbers/.test(f)), faint.join(' | ')).toBe(false);
    expect(faint.some((f) => f.startsWith('Pale words on the yellow paper')), faint.join(' | ')).toBe(true);
    expect(faint.some((f) => f.startsWith('Grey words on a white card')), faint.join(' | ')).toBe(true);
    expect(faint).toHaveLength(2);
  });
});
