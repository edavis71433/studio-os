import { test, expect, Page, Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eagerFirstPhoto } from '../../supabase/functions/presence/lib/photo_files';

// The Nov 30 speed test's bug 4: a published page whose first photo is lazy preloaded that photo's
// WebP while its <picture> showed the AVIF, so a phone downloaded the photo twice (1.2 MB of a
// 1.83 MB page). An AVIF preload fixed Chromium but not Safari's engine, which fetched the photo
// again for the lazy <img>; so a published page now asks for its first photo itself, at once. These
// pages are what the renderer draws today (the golden copies tests/presence/render_test.mjs keeps in
// step with lib/template_kit.ts), as the publish sends them (routes/publish.ts runs eagerFirstPhoto
// on every page). Every photo address answers with a tiny real file of its own format, and each
// photo must be asked for once, at whatever size and in whichever format the browser picks, on a
// phone, a tablet and a desktop.
const SITE = 'https://shop.example';
const GOLDEN = join(__dirname, '..', 'presence', 'golden');
const AVIF = Buffer.from('AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAJAAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAACAAAAAgAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAALG1kYXQSAAoIGAi/aICGg0IyFhlHh4Yhh5555oAAAJBAyRxVpAD6flo=', 'base64');
const WEBP = Buffer.from('UklGRjIAAABXRUJQVlA4ICYAAABwAQCdASoIAAgAAsBMJaACdAGgAAD+0Mr6FesvvpGuuLmyG8AAAA==', 'base64');
// one page per template whose first photo is lazy: the offerings page, and the updates list
const PAGES: Array<[string, string]> = [['harbor-1.0.0', 'services'], ['meadow-1.0.0', 'products'], ['restaurant-classic-1.0.0', 'menu'], ['atelier-1.0.0', 'updates']];
/** A page as the publish sends it. */
const published = (golden: string, path: string) => eagerFirstPhoto(readFileSync(join(GOLDEN, golden, path, 'index.html'), 'utf8'));
/** A photo, whatever its size, format and file mark: /img/leak-repair-800.webp → /img/leak-repair. */
const photoOf = (url: string) => new URL(url).pathname.replace(/-\d+(?:\.v\d+)?\.(?:webp|avif)$/, '');

async function openPage(page: Page, golden: string, path: string) {
  const photos: string[] = [];
  const warnings: string[] = [];
  page.on('console', (m) => { if (/preload/i.test(m.text())) warnings.push(m.text()); });
  // the last route registered answers first: anything else on the site, then photos, then the page and its style sheet
  await page.route('**/*', (route: Route) => route.fulfill({ status: 404, body: '' }));
  await page.route(`${SITE}/img/**`, (route: Route) => {
    photos.push(route.request().url());
    const avif = route.request().url().endsWith('.avif');
    // as a published site sends them (lib/security_headers.ts: /img/* is kept a year)
    return route.fulfill({ status: 200, contentType: avif ? 'image/avif' : 'image/webp', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, body: avif ? AVIF : WEBP });
  });
  await page.route(`${SITE}/assets/site.css`, (route: Route) => route.fulfill({ status: 200, contentType: 'text/css', body: readFileSync(join(GOLDEN, golden, 'assets', 'site.css'), 'utf8') }));
  await page.route(`${SITE}/${path}/`, (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: published(golden, path) }));
  await page.goto(`${SITE}/${path}/`);
  await expect(page.locator('main')).toBeVisible();
  // down the page a screen at a time, so every lazy photo is asked for
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += Math.floor(innerHeight * 0.8)) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); }
  });
  await expect.poll(async () => page.evaluate(() => [...document.images].filter((i) => i.loading === 'lazy' || i.currentSrc).every((i) => i.complete))).toBe(true);
  return { photos, warnings };
}

test.describe('each photo on a published page is downloaded once (the Nov 30 speed test, bug 4)', { tag: '@layout' }, () => {
  for (const [golden, path] of PAGES) {
    test(`${golden.replace(/-1\.0\.0$/, '')} /${path}/: the first photo is asked for at once, and no photo twice`, async ({ page }) => {
      const html = published(golden, path);
      expect(html, 'the first photo is the page\'s own, asked for at once').toMatch(/<picture>\s*(?:<source\b[^>]*>\s*)*<img [^>]*fetchpriority="high"/);
      expect(html, 'and no preload of a photo in the head').not.toContain('rel="preload" as="image"');
      const { photos, warnings } = await openPage(page, golden, path);
      expect(photos.length, 'the page has photos').toBeGreaterThan(0);
      const count = new Map<string, string[]>();
      for (const u of photos) count.set(photoOf(u), [...(count.get(photoOf(u)) || []), new URL(u).pathname]);
      const twice = [...count].filter(([, urls]) => urls.length > 1);
      expect(twice, 'no photo is asked for twice, in two formats or two sizes').toEqual([]);
      expect(warnings.filter((w) => /preloaded .* not used/i.test(w)), 'nothing preloaded goes unused').toEqual([]);
    });
  }
});
