import { test, expect, Route, Page } from '@playwright/test';
import { applyMotion } from '../../supabase/functions/presence/lib/site_motion';

// Round eight, sites-fixes-dec-13: faults the sixth full review (Dec 13 2026) found on published
// sites, each pressed for real in a browser. The pages are drawn from the same parts the renderer
// uses, served at a made-up address.

const PHONE = { width: 390, height: 664 };

async function serveAt(page: Page, html: string, extra: Record<string, { type: string; body: string }> = {}) {
  await page.route('**/zz-site/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  for (const [glob, file] of Object.entries(extra)) await page.route(glob, (route: Route) => route.fulfill({ status: 200, contentType: file.type, body: file.body }));
  await page.goto('/zz-site/');
}

// ── Review 02 #1: with a motion style on, a section taller than ten screens never appeared ──
// A section below the first screen waits, then rises when it is reached. It used to rise once a
// tenth of it was in view, which a section taller than ten screens can never have: the visitor
// scrolled through a long blank gap. Now any part of it on screen brings it in.
test.describe('motion: a very long section still comes in (review 02 #1)', () => {
  const sec = (h: number, label: string, id = '') => `<section class="block"${id ? ` id="${id}"` : ''}><div class="wrap" style="height:${h}px"><h2>${label}</h2></div></section>`;
  const page = (tall: number) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}.block{padding:40px 0}</style></head><body><main id="main">${sec(900, 'Welcome')}${sec(500, 'Services')}${sec(tall, 'Our policies', 'tall')}${sec(400, 'Contact', 'last')}</main><footer><p>© Copper Line Plumbing</p></footer></body></html>`;

  for (const motion of ['gentle', 'slide'] as const) {
    test(`${motion}: a section of 9,000 and 20,000 px shows when the visitor reaches it @layout`, async ({ page: p }) => {
      for (const tall of [9000, 20000]) {
        const html = applyMotion({ 'index.html': page(tall) }, motion)['index.html'] as string;
        await p.unroute('**/zz-site/**');
        if (p.viewportSize()!.width > 720) await p.setViewportSize(PHONE);
        await serveAt(p, html);
        await expect.poll(() => p.locator('#tall.dds-rise').count(), `${tall}px: the tall section waits below the fold`).toBe(1);
        // the visitor scrolls until the tall section fills the screen, well short of a tenth of it
        await p.evaluate(() => { const t = document.getElementById('tall')!; window.scrollTo(0, t.getBoundingClientRect().top + window.scrollY + 1500); });
        await expect.poll(() => p.locator('#tall').evaluate((n) => n.classList.contains('dds-up')), `${tall}px: the section came in once it filled the screen`).toBe(true);
        await expect.poll(() => p.locator('#tall').evaluate((n) => getComputedStyle(n).opacity), { message: `${tall}px: its words can be read`, timeout: 5000 }).toBe('1');
        // the short last section still comes in when the visitor reaches the end of the page
        await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await expect.poll(() => p.locator('#last').evaluate((n) => !n.classList.contains('dds-rise') || n.classList.contains('dds-up')), `${tall}px: the last section came in at the end of the page`).toBe(true);
      }
    });
  }
});
