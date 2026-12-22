import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── The pictures of a site's older photos (builder item 679) ──
// The editor lists every photo a site has. The answer carries pictures for the photos at work on the site
// and for the newest sixty; an older one says `thumb_later`, and later-photos.js asks for its picture when
// its tile is seen, with its neighbours', sixty at most to one ask. Two hundred made-up photos here.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const N = 200, FIRST = 60;
const pic = (n: number) => `/__e2e_photo__/${id(n)}.png`;
const rows = () => Array.from({ length: N }, (_, n) => ({
  id: id(n), alt_text: `Photo number ${n}`, mime: 'image/png', width: 800, height: 600, created_at: '2026-11-01T00:00:00Z', used_by: [],
  ...(n < FIRST ? { thumb: pic(n) } : { thumb: null, thumb_later: true }),
}));
const POST = {
  id: id(9001), title: 'Our first spring', slug: 'first-spring', excerpt: '', hero_media_id: null, status: 'draft', published_at: null, tags: [], noindex: false, category: '', author: '',
  body_md: `How it began.\n\n![The old gate](media:${id(180)})\n\nAnd on.`,
};

interface Store { asks: string[][]; lists: number; fail: boolean }
async function setup(page: Page, posts: unknown[] = []): Promise<Store> {
  const store: Store = { asks: [], lists: 0, fail: false };
  await pinClock(page);
  await installApp(page, { api: { '/posts': { data: posts }, '/settings': { data: { blocks: [], section_meta: {}, pages: [], post_categories: [], post_authors: [] } } } as never });
  await page.route(/\/__e2e_photo__\//, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route(/\/functions\/v1\/presence\/media\?/, (route) => {
    const want = new URL(route.request().url()).searchParams.get('thumbs') || '';
    if (want === 'first') { store.lists++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: rows() }) }); }
    const ids = want.split(','); store.asks.push(ids);
    if (store.fail) return route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"read_failed","message":"We couldn’t read that just now."}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: Object.fromEntries(ids.map((x) => [x, `/__e2e_photo__/${x}.png`])) }) });
  });
  await page.goto('/presence.html');
  await page.waitForFunction(`typeof openPicker === "function" && Array.isArray(S.media) && S.media.length === ${N}`);
  return store;
}
const choose = async (page: Page) => {
  await page.evaluate('openPicker((id) => { window.__picked = id; })');
  await expect(page.locator('#pickerScrim')).toHaveClass(/\bon\b/);
};
const tile = (page: Page, n: number) => page.locator('#pickerGrid .mcell').nth(n);

test('the photo chooser lists every photo, and asks for an older one’s picture when its tile is seen', async ({ page }) => {
  const store = await setup(page);
  await choose(page);
  await expect(page.locator('#pickerGrid .mcell')).toHaveCount(N);
  await expect(tile(page, 0).locator('img')).toHaveCount(1);
  await expect(tile(page, 150).locator('img')).toHaveCount(0);
  await expect(tile(page, 150)).toContainText('Photo number 150');
  expect(store.asks, 'nothing is asked for while only the newest are seen').toEqual([]);

  await tile(page, 150).scrollIntoViewIfNeeded();
  await expect(tile(page, 150).locator('img')).toHaveAttribute('src', pic(150));
  await expect(tile(page, 150).locator('img')).toHaveAttribute('alt', 'Photo number 150');
  const asked = store.asks.flat();
  expect(store.asks.every((a) => a.length <= 60), 'sixty at most to one ask').toBe(true);
  expect(new Set(asked).size, 'none is asked for twice').toBe(asked.length);
  expect(asked.length, 'only those near the ones seen').toBeLessThan(N - FIRST);
  expect(asked.every((x) => Number(x.slice(0, 8)) >= FIRST), 'never one that came with its picture').toBe(true);

  // it can be chosen like any other
  await tile(page, 150).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __picked?: string }).__picked)).toBe(id(150));
});

test('a picture already here is kept when the list is read again', async ({ page }) => {
  const store = await setup(page);
  await choose(page);
  await tile(page, 150).scrollIntoViewIfNeeded();
  await expect(tile(page, 150).locator('img')).toHaveCount(1);
  const before = store.asks.length, lists = store.lists;
  await page.evaluate('closeSheet("pickerScrim"); loadMedia()');
  await expect.poll(() => store.lists).toBe(lists + 1);
  await expect.poll(() => page.evaluate(`S.media[150].thumb || ""`)).toBe(pic(150));
  await choose(page);
  await tile(page, 150).scrollIntoViewIfNeeded();
  await expect(tile(page, 150).locator('img')).toHaveCount(1);
  expect(store.asks.slice(before).flat(), 'it isn’t asked for again').not.toContain(id(150));
});

test('a picture that didn’t come leaves the photo’s words, and is asked for again the next time', async ({ page }) => {
  const store = await setup(page);
  store.fail = true;
  await choose(page);
  await tile(page, 150).scrollIntoViewIfNeeded();
  await expect.poll(() => store.asks.flat().includes(id(150))).toBe(true);
  await expect(tile(page, 150)).toContainText('Photo number 150');
  await expect(tile(page, 150).locator('img')).toHaveCount(0);
  const tries = store.asks.length;
  await settled(page);   // it isn't asked for over and over while the server can't answer
  expect(store.asks.length).toBe(tries);
  store.fail = false;
  await page.evaluate('closeSheet("pickerScrim")');
  await choose(page);
  await tile(page, 150).scrollIntoViewIfNeeded();
  await expect(tile(page, 150).locator('img')).toHaveCount(1);
});

test('a photo in a post’s words has its picture, however old the photo is', async ({ page }) => {
  const store = await setup(page, [POST]);
  await expect.poll(() => store.asks.length).toBe(1);
  expect(store.asks[0], 'only the one the post shows').toEqual([id(180)]);
  await expect.poll(() => page.evaluate(`S.media[180].thumb || ""`)).toBe(pic(180));
  await page.evaluate('openPost(S.posts[0])');
  await expect(page.locator('figure.bs-fig img')).toHaveAttribute('src', pic(180));
});

test('a page’s share picture can be any photo, the older ones too', async ({ page }) => {
  await setup(page);
  const names = await page.evaluate(`Array.from(seoFieldsBox("about", "About").querySelectorAll('select[aria-label^="Share picture"] option')).map((o) => o.textContent)`) as string[];
  expect(names).toHaveLength(N + 1);
  expect(names).toContain('Photo number 199');
});
