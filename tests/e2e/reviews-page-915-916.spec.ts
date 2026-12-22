import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { API, META, PAGE_HTML, SECTIONS, BLOCKS } from './helpers/editor';

// ── The Reviews page (builder items 915 and 916) ─────────────────────────────────────
// 915: it says where an approved review shows, by what the server knows of the pages: on which one, after the next
// publish, or on no page yet, with a button that puts a Reviews wall on Home.
// Hermetic: a small pretend server keeps the reviews; every name is made up.

type Rev = { id: string; reviewer_name: string; rating: number; body: string; status: 'pending' | 'approved' | 'hidden'; owner_reply: string; created_at: string; approved_at: string | null; on_site?: true; site_reply?: string };
type Wall = { on: string[]; live_on: string[]; max: number; published: boolean } | null | undefined;
const rev = (n: number, over: Partial<Rev> = {}): Rev => ({
  id: `0000000${n}-0000-4000-8000-000000000000`, reviewer_name: `Rae Reviewer ${n}`, rating: 5, body: `Made-up review number ${n}.`, status: 'approved', owner_reply: '',
  created_at: `2026-12-${String(10 + n).padStart(2, '0')}T18:00:00Z`, approved_at: `2026-12-${String(10 + n).padStart(2, '0')}T19:00:00Z`, ...over });
const HOME: Wall = { on: ['Home'], live_on: ['Home'], max: 12, published: true };
const NONE: Wall = { on: [], live_on: [], max: 12, published: true };

type World = { reviews: Rev[]; wall?: Wall; google?: Record<string, unknown>; refuse?: string; reads: number; sent: Array<{ path: string; body: any }>; puts: any[] };
async function openReviews(page: Page, w: Partial<World> & { reviews: Rev[] }): Promise<World> {
  const world: World = { reads: 0, sent: [], puts: [], ...w };
  const settings = { blocks: BLOCKS, section_meta: META, pages: [] };
  await installApp(page, { api: { ...API, '/settings': { data: settings } } as never });
  await page.route('**/functions/v1/presence/settings**', (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
    const body = route.request().postDataJSON(); world.puts.push(body);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...settings, ...body } }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE_HTML(SECTIONS) }));
  await page.route('**/functions/v1/presence/reviews**', (route: Route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/presence/, '');
    const answer = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'GET') {
      world.reads++;
      const up = world.reviews.filter((r) => r.status === 'approved'), avg = up.length ? Math.round((up.reduce((n, r) => n + r.rating, 0) / up.length) * 10) / 10 : 0;
      return answer({ data: { reviews: world.reviews, ...(world.wall === undefined ? {} : { wall: world.wall }), more: 0, aggregate: { count: up.length, average: avg },
        google: { connected: false, link: null, source: null, place_id: null, can_save_place_id: true, listing: null, ...world.google }, recently_paid: [] } });
    }
    const body = req.postDataJSON(); world.sent.push({ path, body });
    if (world.refuse && path.endsWith(world.refuse)) return answer({ error: 'unavailable', message: 'That didn’t go through. Try again.' }, 503);
    if (path === '/reviews/google-link') { world.google = { link: 'https://g.example/r', source: 'pasted', place_id: body.place_id }; return answer({ data: { ok: true, ...world.google } }); }
    const [, , id, act] = path.split('/'), r = world.reviews.find((x) => x.id === id);
    if (!r) return answer({ error: 'not_found', message: 'That review is gone.' }, 404);
    if (act === 'approve') { r.status = 'approved'; r.approved_at = '2026-12-22T18:00:00Z'; }
    if (act === 'hide') r.status = 'hidden';
    if (act === 'reply') r.owner_reply = String(body.reply || '');
    return answer({ data: { ok: true, status: r.status, owner_reply: r.owner_reply } });
  });
  await page.goto('/presence.html#reviews');
  await expect(page.getByRole('heading', { name: /^Approved/ })).toBeVisible();
  return world;
}
const card = (page: Page, title: RegExp) => page.locator('#reviewsWrap .card').filter({ has: page.getByRole('heading', { name: title }) });
const row = (page: Page, n: number) => page.locator('#reviewsWrap .rv-row').filter({ hasText: `Made-up review number ${n}.` });
const said = (page: Page, words: string) => expect(page.locator('.dds-toast, #toast').getByText(words)).toBeVisible();

test.beforeEach(async ({ page }) => {
  await pinClock(page, '2026-12-22T18:00:00Z');   // the reviews hold dates (builder item 421), before any page.goto
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as unknown as { __errors: string[] }).__errors = errors;
});
test.afterEach(async ({ page }) => { expect((page as unknown as { __errors: string[] }).__errors).toEqual([]); });

test.describe('where an approved review shows (915)', () => {
  test('on no page: it says so, and its button puts a Reviews wall at the end of Home', { tag: '@layout' }, async ({ page }) => {
    const w = await openReviews(page, { reviews: [rev(1)], wall: NONE });
    const c = card(page, /^Approved/);
    await expect(c.getByRole('heading')).toHaveText('Approved · 5★ from 1');
    await expect(c.locator('.rv-where')).toContainText('On no page yet. They show once a page has a Reviews wall.');
    await expect(page.getByText('Showing on your site')).toHaveCount(0);
    await expect(row(page, 1).locator('.rv-mark')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await c.getByRole('button', { name: 'Add one to your Home page' }).click();
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await said(page, 'A Reviews wall is at the end of your Home page. It goes live when you publish.');
    await expect.poll(() => w.puts.length).toBe(1);
    expect(w.puts[0].blocks.map((b: { type: string }) => b.type)).toEqual([...BLOCKS.map((b) => b.type), 'reviews_wall']);
  });

  test('on Home: it says so, and what waits for the next publish says that for itself', { tag: '@layout' }, async ({ page }) => {
    await openReviews(page, { wall: HOME, reviews: [
      rev(1, { on_site: true, site_reply: '' }), rev(2), rev(3, { on_site: true, site_reply: '', owner_reply: 'Thank you, Rae.' }),
      rev(4, { status: 'hidden', on_site: true, site_reply: '' }), rev(5, { status: 'hidden' }), rev(6, { status: 'pending', approved_at: null })] });
    await expect(card(page, /^Approved/).locator('.rv-where')).toHaveText('On your Home page.');
    await expect(card(page, /^Approved/).getByRole('button', { name: /your Home page/ })).toHaveCount(0);
    await expect(row(page, 1).locator('.rv-mark')).toHaveCount(0);
    await expect(row(page, 2).locator('.rv-mark')).toHaveText('After your next publish');
    await expect(row(page, 3).locator('.rv-mark')).toHaveText('Your reply shows after your next publish');
    await expect(row(page, 4).locator('.rv-mark')).toHaveText('On your site until your next publish');
    await expect(row(page, 5).locator('.rv-mark')).toHaveCount(0);
    await expect(row(page, 6).locator('.rv-mark')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });

  test('what isn’t known isn’t said: a server from before this', async ({ page }) => {
    await openReviews(page, { reviews: [rev(1)] });
    await expect(card(page, /^Approved/).locator('.rv-where')).toHaveText('They show where a page has a Reviews wall, once you publish.');
    await expect(card(page, /^Approved/).getByRole('button', { name: /your Home page/ })).toHaveCount(0);
  });
});
