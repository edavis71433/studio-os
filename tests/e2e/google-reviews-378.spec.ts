import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── Your Google reviews on the Reviews page (builder items 545 and 378) ─────────────
// A connected listing's reviews are listed under its card, each with a tick that shows it on the
// site's reviews wall and a Reply box. The box says first that the reply is public on Google, and
// nothing is sent until Send is pressed; the studio, replying for a business, ticks that the business
// asked before Send works. Hermetic: the API is fixtures; every name is made up.

const PAGE_API = {
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/health': { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: { website: { state: 'live', label: 'Live', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Sun, Oct 5', detail: 'published by you' }, domain: { label: 'marlows.example', state: 'ok', detail: '' } } } },
  '/settings': { data: { blocks: [], section_meta: {}, pages: [] } },
  '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/site': { data: {
    site: { id: '00000000-0000-4000-8000-000000000001', status: 'live', edition: 'presence', custom_domain: 'marlows.example', template_slug: 'bistro', last_published_at: '2026-07-01T00:00:00Z', netlify_site_id: 'n1' },
    identity: { business_name: 'Marlow’s Kitchen' }, location: {}, voice: {}, offerings: [], faqs: [], testimonials: [], posts: [],
  } },
};
const G_LIVE = { connected: true, link: 'https://search.google.com/local/writereview?placeid=FromGoogle123', source: 'google', place_id: null, can_save_place_id: true,
  listing: { rating: 4.6, review_count: 128, new_reviews: 2, unreplied: 3, name: 'Marlow’s Kitchen', maps_uri: 'https://maps.google.com/?cid=1', as_of: '2026-11-10T00:00:00Z' } };
const REVIEWS = [
  { id: 'AbCdEfGh123', author: 'Pat Example', rating: 5, text: 'Lovely dinner.\nWe will be back.', written_at: '2026-11-20T18:00:00Z', shown: false, reply: null },
  { id: 'ZzYyXx987', author: 'Sam Lee', rating: 3, text: 'Good food, slow service.', written_at: '2026-11-10T00:00:00Z', shown: true, reply: { text: 'Sorry for the wait!', at: '2026-11-11T00:00:00Z', state: 'APPROVED', state_words: '' } },
];

async function withGoogle(page: Page, opts: { studio?: boolean; state?: string; message?: string; next?: string | null; wall?: { on: string[]; live_on: string[]; max: number; published: boolean } } = {}) {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  await page.route('**/functions/v1/presence/reviews**', async (route) => {
    const req = route.request(), m = req.method();
    const path = new URL(req.url()).pathname.replace(/^.*\/presence/, '');
    const ok = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/reviews' && m === 'GET') return ok({ data: { reviews: [], counts: { pending: 0, approved: 0, hidden: 0 }, aggregate: { count: 0, average: 0 }, aggregate_text: '', wall: opts.wall, google: G_LIVE, recently_paid: [] } });
    if (path === '/reviews/google' && m === 'GET') {
      const more = new URL(req.url()).searchParams.get('page');
      if (more) return ok({ data: { state: 'ok', studio: !!opts.studio, can_show: true, show_max: 24, shown_count: 1, reviews: [{ id: 'Older00001', author: 'Jo Older', rating: 4, text: 'An older one.', written_at: '2026-01-02T00:00:00Z', shown: false, reply: null }], next: null } });
      return ok({ data: { state: opts.state || 'ok', message: opts.message, studio: !!opts.studio, can_show: true, show_max: 24, shown_count: 1, reviews: opts.state && opts.state !== 'ok' ? [] : REVIEWS, next: opts.next ?? null } });
    }
    if (m === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      posts.push({ path, body });
      if (/\/show$/.test(path)) return ok({ data: { ok: true, shown: body.show === true } });
      if (/\/reply$/.test(path)) return ok({ data: { ok: true, reply: { text: String(body.comment).trim(), at: '2026-12-12T20:00:00Z', state: 'PENDING', state_words: 'Waiting for Google’s check' } } });
    }
    return ok({ data: {} });
  });
  return posts;
}

async function openReviews(page: Page) {
  await page.goto('/presence.html#reviews');
  await expect(page.locator('#view-reviews')).toBeVisible();
  await expect(page.getByText('4.6 from 128 Google reviews')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await pinClock(page, '2026-12-12T20:00:00Z');   // the reviews hold dates (builder item 421), before any page.goto
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as unknown as { __errors: string[] }).__errors = errors;
});
test.afterEach(async ({ page }) => {
  expect((page as unknown as { __errors: string[] }).__errors).toEqual([]);
});

test('the listing\'s reviews, each with its words, its reply and a tick; loading sends nothing', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  const posts = await withGoogle(page);
  await openReviews(page);
  const pat = page.locator('.grv-row[data-review="AbCdEfGh123"]');
  await expect(pat.locator('.grv-who')).toHaveText('Pat Example');
  await expect(pat.locator('.grv-text')).toContainText('We will be back.');
  await expect(page.getByText('A reply you send here is public on Google, under the review.')).toBeVisible();
  const sam = page.locator('.grv-row[data-review="ZzYyXx987"]');
  await expect(sam.getByText('Your reply on Google: Sorry for the wait!')).toBeVisible();
  await expect(sam.getByRole('checkbox', { name: 'Show on my website' })).toBeChecked();
  await expect(sam.getByRole('button', { name: 'Change reply' })).toBeVisible();
  await expect(page.getByText('Google reviews are read here, not managed here')).toHaveCount(0);
  expect(posts).toEqual([]);
});

test('ticking shows a review on the website, unticking takes it off: one call each', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  const posts = await withGoogle(page);
  await openReviews(page);
  await page.locator('.grv-row[data-review="AbCdEfGh123"]').getByRole('checkbox', { name: 'Show on my website' }).check();
  await expect(page.locator('.dds-toast, #toast').getByText('Shown on your reviews wall, marked From Google')).toBeVisible();
  await page.locator('.grv-row[data-review="ZzYyXx987"]').getByRole('checkbox', { name: 'Show on my website' }).uncheck();
  await expect(page.locator('.dds-toast, #toast').getByText('Taken off your reviews wall')).toBeVisible();
  expect(posts).toEqual([
    { path: '/reviews/google/AbCdEfGh123/show', body: { show: true } },
    { path: '/reviews/google/ZzYyXx987/show', body: { show: false } },
  ]);
});

// builder item 915: "Shown on your reviews wall" was said while no page had one
test('a tick says when it shows: once a page has the wall, once that is published', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  const wall = { on: [] as string[], live_on: [] as string[], max: 12, published: true };
  await withGoogle(page, { wall });
  await openReviews(page);
  const tick = page.locator('.grv-row[data-review="AbCdEfGh123"]').getByRole('checkbox', { name: 'Show on my website' });
  await tick.check();
  await expect(page.locator('.dds-toast, #toast').getByText('Ticked. It shows once a page has a Reviews wall')).toBeVisible();
  wall.on = ['Home'];
  await page.reload();
  await expect(page.getByText('4.6 from 128 Google reviews')).toBeVisible();
  await tick.check();
  await expect(page.locator('.dds-toast, #toast').getByText('Ticked. It shows after your next publish')).toBeVisible();
});

test('a reply: the box says it is public on Google, nothing goes until Send, then one call with the words', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  const posts = await withGoogle(page);
  await openReviews(page);
  const pat = page.locator('.grv-row[data-review="AbCdEfGh123"]');
  await pat.getByRole('button', { name: 'Reply' }).click();
  await expect(pat.getByText('This reply will be public on Google, under this review, with your business’s name.')).toBeVisible();
  const send = pat.getByRole('button', { name: 'Send to Google' });
  await expect(send).toBeDisabled();   // nothing written yet
  await pat.getByLabel('Your reply').fill('Thank you, Pat!\nSee you soon.');
  await expect(send).toBeEnabled();
  expect(posts).toEqual([]);   // writing is not sending
  await send.click();
  await expect(page.locator('.dds-toast, #toast').getByText('Sent to Google. Google checks replies before they show.')).toBeVisible();
  await expect(pat.getByText('Your reply on Google: Thank you, Pat!')).toBeVisible();
  await expect(pat.getByText('Waiting for Google’s check')).toBeVisible();
  await expect(pat.getByRole('button', { name: 'Change reply' })).toBeFocused();
  expect(posts).toEqual([{ path: '/reviews/google/AbCdEfGh123/reply', body: { comment: 'Thank you, Pat!\nSee you soon.' } }]);
});

// builder item 916: coming back to the page drew everything again, and a reply half typed was gone
test('a reply half typed is still there after a look at another page', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  await withGoogle(page);
  await openReviews(page);
  const pat = page.locator('.grv-row[data-review="AbCdEfGh123"]');
  await pat.getByRole('button', { name: 'Reply' }).click();
  await pat.getByRole('textbox').fill('Thank you, Pat. We');
  await page.evaluate(() => { location.hash = '#search'; });
  await expect(page.locator('#view-reviews')).toBeHidden();
  const read = page.waitForResponse((r) => /\/presence\/reviews(\?|$)/.test(r.url()));
  await page.evaluate(() => { location.hash = '#reviews'; });
  await read;
  await expect(page.locator('#view-reviews')).toBeVisible();
  await expect(pat.getByRole('textbox')).toHaveValue('Thank you, Pat. We');
});

test('the publish card closed over the page reads what is on the site again, not Google’s list', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  const wall = { on: ['Home'], live_on: [] as string[], max: 12, published: true };
  await withGoogle(page, { wall });
  let google = 0; page.on('request', (r) => { if (/\/presence\/reviews\/google(\?|$)/.test(r.url())) google++; });
  await openReviews(page);
  const pat = page.locator('.grv-row[data-review="AbCdEfGh123"]');
  await expect(pat).toBeVisible();
  wall.live_on = ['Home'];
  await page.locator('#btnPublish:visible, #dock button:visible').filter({ hasText: 'Publish' }).first().click();
  const read = page.waitForResponse((r) => /\/presence\/reviews(\?|$)/.test(r.url()));
  await page.locator('#btnRitualBack').click();
  await (await read).finished();
  await pat.getByRole('checkbox', { name: 'Show on my website' }).check();
  await expect(page.locator('.dds-toast, #toast').getByText('Shown on your reviews wall, marked From Google')).toBeVisible();
  expect(google).toBe(1);
});

test('changing a reply says it replaces the one on Google; Cancel sends nothing', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  const posts = await withGoogle(page);
  await openReviews(page);
  const sam = page.locator('.grv-row[data-review="ZzYyXx987"]');
  await sam.getByRole('button', { name: 'Change reply' }).click();
  await expect(sam.getByLabel('Your new reply')).toHaveValue('Sorry for the wait!');
  await expect(sam.getByText('Sending replaces the reply there now.')).toBeVisible();
  await sam.getByRole('button', { name: 'Cancel' }).click();
  await expect(sam.locator('.grv-box')).toHaveCount(0);
  expect(posts).toEqual([]);
});

test('the studio replying for a business ticks that the business asked before Send works', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  const posts = await withGoogle(page, { studio: true });
  await openReviews(page);
  const pat = page.locator('.grv-row[data-review="AbCdEfGh123"]');
  await pat.getByRole('button', { name: 'Reply' }).click();
  await pat.getByLabel('Your reply').fill('Thanks from all of us.');
  const send = pat.getByRole('button', { name: 'Send to Google' });
  await expect(send).toBeDisabled();
  await pat.getByRole('checkbox', { name: 'The business asked us to send this reply' }).check();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.locator('.dds-toast, #toast').getByText('Sent to Google. Google checks replies before they show.')).toBeVisible();
  expect(posts).toEqual([{ path: '/reviews/google/AbCdEfGh123/reply', body: { comment: 'Thanks from all of us.', on_behalf: true } }]);
});

test('older reviews come a page at a time', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  await withGoogle(page, { next: 'NEXT_2' });
  await openReviews(page);
  await page.getByRole('button', { name: 'Show more Google reviews' }).click();
  await expect(page.locator('.grv-row[data-review="Older00001"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show more Google reviews' })).toBeHidden();
});

test('a listing that can\'t be read says why, and lists nothing', async ({ page }) => {
  await installApp(page, { api: PAGE_API as never });
  await withGoogle(page, { state: 'needs_reconnect', message: 'Your Google listing needs a quick reconnect before its reviews can be read or answered here. Nothing on Google changed.' });
  await openReviews(page);
  await expect(page.getByText('Your Google listing needs a quick reconnect before its reviews can be read or answered here.')).toBeVisible();
  await expect(page.locator('.grv-row')).toHaveCount(0);
});
