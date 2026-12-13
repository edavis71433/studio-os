import { test, expect, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { pinClock } from './helpers/clock';

// Builder item 545 on a published page: the reviews wall asks our server for the Google reviews the
// owner ticked, and draws each as plain text, as written, marked From Google, after the wall's own
// reviews, with a link to read every review on Google. A wall with none of its own and nothing to
// show takes itself off the page. The pages are tests/e2e/fixtures/google-wall-545/*.html, written
// by tests/presence/google_reviews_545_378_test.mjs from the real renderer. Every name is made up.
const FIX = (name: string) => readFileSync(join(__dirname, 'fixtures/google-wall-545', name), 'utf8');
const SITE = 'https://shop.example';
const SID = '54500000-0000-4000-8000-000000000001';
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });

async function open(page: Page, name: string, answer: (route: Route) => unknown) {
  const asked: string[] = [];
  await page.route(`${SITE}/**`, (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/reviews/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIX('reviews.html') });
    if (p === '/more-reviews/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIX('more-reviews.html') });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.route('https://fn.example/**', (route) => { asked.push(new URL(route.request().url()).pathname); return answer(route) as Promise<void>; });
  await page.goto(`${SITE}/${name}/`);
  return asked;
}

test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-12T20:00:00Z'); });   // the reviews hold dates (builder item 421), before any page.goto

const TWO = { reviews: [
  { author: 'Pat Example', rating: 5, text: 'Lovely work on our porch.\nWould hire again. <img src=x onerror="window.__hit=1">', date: '2026-11-20', reply: 'Thank you, Pat!' },
  { author: 'A Google user', rating: 4, text: '', date: '2026-10-01' },
], listing_url: 'https://maps.google.com/?cid=77' };

test('the wall\'s own reviews first, then the ticked Google ones, as written and marked From Google', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const asked = await open(page, 'reviews', (route) => json(route, { data: TWO }));
  const wall = page.locator('section.block-reviews-wall');
  await expect(wall.locator('.rw-card')).toHaveCount(3);
  await expect(wall.locator('.rw-card').first()).toContainText('Collected on our own site.');
  const pat = wall.locator('.rw-card.rw-g').first();
  await expect(pat.locator('.rw-src')).toHaveText('From Google');
  await expect(pat.locator('.rw-author')).toContainText('Pat Example');
  await expect(pat.locator('.rw-reply-body')).toHaveText('Thank you, Pat!');
  // the words are text, never markup: what looks like a tag stays on the page as written
  await expect(pat.locator('.rw-body p')).toContainText('Would hire again. <img src=x onerror="window.__hit=1">');
  expect(await pat.locator('.rw-body p').evaluate((n) => n.textContent)).toBe('Lovely work on our porch.\nWould hire again. <img src=x onerror="window.__hit=1">');
  expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
  await expect(pat.locator('img')).toHaveCount(0);
  // a review of stars alone, from someone Google gives no name for
  await expect(wall.locator('.rw-card.rw-g').nth(1).locator('.rw-author')).toContainText('A Google user');
  await expect(wall.locator('.rw-card.rw-g').nth(1).locator('.rw-body')).toHaveCount(0);
  // the site's own average stays its own: one review, Google's stars never added in
  await expect(wall.locator('.rw-agg')).toContainText('1 review');
  await expect(wall.getByRole('link', { name: 'Read all our reviews on Google' })).toHaveAttribute('href', 'https://maps.google.com/?cid=77');
  expect(asked).toEqual([`/functions/v1/presence/google-reviews/${SID}`]);
  expect(errors).toEqual([]);
});

test('nothing ticked any more: the wall keeps its own reviews and adds nothing', async ({ page }) => {
  await open(page, 'reviews', (route) => json(route, { data: { reviews: [], listing_url: null } }));
  const wall = page.locator('section.block-reviews-wall');
  await expect(wall.locator('.rw-card')).toHaveCount(1);
  await expect(wall).toBeVisible();
  await expect(wall.getByRole('link', { name: 'Read all our reviews on Google' })).toHaveCount(0);
});

test('a wall of Google reviews only, in the quotes design, and one with nothing to show leaves the page', async ({ page }) => {
  await open(page, 'more-reviews', (route) => json(route, { data: TWO }));
  const wall = page.locator('section.block-reviews-wall');
  await expect(wall.locator('.rw-quote.rw-g')).toHaveCount(2);
  await expect(wall.locator('.rw-quote.rw-g').first().locator('.rw-src')).toHaveText('From Google');
  await expect(wall.locator('.rw-agg')).toHaveCount(0);   // no average: none of its own
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  const asked = await open(page, 'more-reviews', (route) => json(route, { data: { reviews: [], listing_url: null } }));
  await expect.poll(() => asked.length).toBe(1);
  await expect(page.locator('section.block-reviews-wall')).toBeHidden();
});

test('the server not answering: the wall\'s own reviews stay, and a Google-only wall leaves the page', async ({ page }) => {
  await open(page, 'reviews', (route) => route.abort());
  await expect(page.locator('section.block-reviews-wall .rw-card')).toHaveCount(1);
  await expect(page.locator('section.block-reviews-wall')).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await open(page, 'more-reviews', (route) => json(route, { error: 'boom' }, 500));
  await expect(page.locator('section.block-reviews-wall')).toBeHidden();
});
