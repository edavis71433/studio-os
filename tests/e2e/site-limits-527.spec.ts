import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 527 (whole-product check of Nov 29 2026): page 21 was saved and then silently never
// published, and post 51, review 13, question 21 or service 81 stopped the whole site from
// publishing. The editor now says each list's count from 75% of its limit on ("46 of 60
// questions"), and at the limit an add says why it can't, in a sentence, before anything opens.
// The numbers come from GET /site (`limits`, lib/site_limits.ts); site_limits_527_test.mjs drives
// the server's own refusals. Hermetic, fake names only.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LIMITS = { pages: 40, posts: 200, offerings: 200, testimonials: 50, faqs: 60, locations: 2, media: 500 };
const faqs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(100 + i), question: `Question ${i + 1}?`, answer: 'An answer.', is_visible: true, sort_order: i }));
const reviews = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(400 + i), quote: 'Lovely.', author: `Guest ${i + 1}`, source: '', is_visible: true, sort_order: i }));
const services = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(1000 + i), name: `Service ${i + 1}`, category: 'Main', price_text: '', description: '', is_visible: true, sort_order: i }));
const posts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(5000 + i), title: `Update ${i + 1}`, slug: `update-${i + 1}`, body_md: 'Words.', excerpt: '', hero_media_id: null, status: 'published', published_at: new Date(Date.parse('2026-01-01T00:00:00Z') + i * 86_400_000).toISOString(), tags: [], noindex: false, category: '', author: '', updated_at: '2026-11-01T00:00:00Z' }));

async function open(page: Page, hash: string, lists: { faqs?: unknown[]; testimonials?: unknown[]; offerings?: unknown[]; posts?: unknown[] }, limits: unknown = LIMITS) {
  await installApp(page, { api: {
    '/site': { data: { site: { id: id(1), status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', last_published_at: '2026-11-01T00:00:00Z', netlify_site_id: 'n1' },
      identity: { business_name: 'Sample Office' }, location: { timezone: 'America/Los_Angeles' }, counts: {}, ...(limits ? { limits } : {}) } },
    '/offerings': { data: lists.offerings || [] }, '/faqs': { data: lists.faqs || [] }, '/testimonials': { data: lists.testimonials || [] }, '/posts': { data: lists.posts || [] },
    '/media': { data: [] }, '/settings': { data: { pages: [] } }, '/health': { data: {} },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, font_library: [] } },
  } as never });
  await pinClock(page, '2026-11-30T12:00:00Z');
  await page.goto('/presence.html' + hash);
}

test.describe('Size limits said before they are reached (builder item 527)', () => {
  test('questions: the count from 75% on', async ({ page }) => {
    await open(page, '#faqs', { faqs: faqs(46) });
    const line = page.locator('#faqList .limitline');
    await expect(line).toHaveText('46 of 60 questions');
    await expect(line).not.toHaveClass(/\bfull\b/);
  });

  test('questions: none below 75%', async ({ page }) => {
    await open(page, '#faqs', { faqs: faqs(44) });
    await expect(page.locator('#faqList .artifact')).toHaveCount(44);
    await expect(page.locator('#faqList .limitline')).toHaveCount(0);
  });

  test('questions at the limit: it says so, and the add says why in a sentence before anything opens', async ({ page }) => {
    await open(page, '#faqs', { faqs: faqs(60) });
    await expect(page.locator('#faqList .limitline')).toHaveText('60 of 60 questions. Your site holds no more: remove one to add another.');
    await expect(page.locator('#faqList .limitline')).toHaveClass(/\bfull\b/);
    let posted = 0;
    page.on('request', (r) => { if (r.method() === 'POST' && /\/faqs$/.test(new URL(r.url()).pathname)) posted++; });
    await page.locator('#btnAddFaq').click();
    await expect(page.getByText('Your site holds up to 60 questions. Remove one before adding another.')).toBeVisible();
    await expect(page.locator('#faqAddWrap')).toBeEmpty();
    expect(posted).toBe(0);
  });

  test('a hidden question doesn’t count against the site', async ({ page }) => {
    // 60 in the list, 20 of them taken off the page: 40 count, under the 75% line, and the add opens
    const list = faqs(60).map((f, i) => (i < 20 ? { ...f, is_visible: false } : f));
    await open(page, '#faqs', { faqs: list });
    await expect(page.locator('#faqList .artifact')).toHaveCount(60);
    await expect(page.locator('#faqList .limitline')).toHaveCount(0);
    await page.locator('#btnAddFaq').click();
    await expect(page.locator('#faqAddWrap textarea, #faqAddWrap input').first()).toBeVisible();
  });

  test('reviews say their count, and the add says why at the limit', async ({ page }) => {
    await open(page, '#testimonials', { testimonials: reviews(50) });
    await expect(page.locator('#tesList .limitline')).toHaveText('50 of 50 reviews. Your site holds no more: remove one to add another.');
    await page.locator('#btnAddTes').click();
    await expect(page.getByText('Your site holds up to 50 reviews. Remove one before adding another.')).toBeVisible();
    await expect(page.locator('#tesAddWrap')).toBeEmpty();
  });

  test('services say their count in the trade’s own words', async ({ page }) => {
    await open(page, '#offerings', { offerings: services(150) });
    await expect(page.locator('#offeringsWrap .limitline')).toHaveText('150 of 200 services');
  });

  test('updates: the count of those on the site', async ({ page }) => {
    await open(page, '#updates', { posts: posts(160) });
    await expect(page.locator('#blLimit')).toHaveText('160 of 200 updates on your site');
  });

  test('updates at the limit: what publishing another does, and a new draft is never refused', async ({ page }) => {
    await open(page, '#updates', { posts: posts(200) });
    await expect(page.locator('#blLimit')).toHaveText('Your site shows the newest 200 updates, and you have 200. Publishing another takes the oldest off it.');
    await expect(page.locator('#blLimit')).toHaveClass(/\bfull\b/);
    await expect(page.locator('#btnAddPost')).toBeEnabled();
  });

  test('a server from before the limits: the same numbers', async ({ page }) => {
    await open(page, '#faqs', { faqs: faqs(46) }, null);
    await expect(page.locator('#faqList .limitline')).toHaveText('46 of 60 questions');
  });

  // ── pages: the editor's own canvas, mounted as builder-menu-folders.spec.ts mounts it ──
  const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Sample Office</h1></section></main></body></html>';
  const ownPages = (n: number) => Array.from({ length: n }, (_, i) => ({ slug: `area-${i + 1}`, title: `Area ${i + 1}`, blocks: [] }));
  async function mountPages(page: Page, n: number) {
    await installApp(page, { api: {
      '/site': { data: { site: { id: id(1), status: 'ready', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0' }, identity: { business_name: 'Sample Office' }, location: {}, limits: LIMITS } },
      '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
      '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
      '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
      '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
      '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: ownPages(n) } },
    } as never });
    await page.route('**/functions/v1/presence/preview**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
    await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });
    await pinClock(page, '2026-11-30T12:00:00Z');
    await page.goto('/presence.html#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await page.locator('#dcPageSwitch').click();
    await expect(page.locator('#pagesCard')).toHaveClass(/\bon\b/);
  }

  test('pages: the Pages card says how many of its own the site holds, from 75% on', async ({ page }) => {
    await mountPages(page, 30);
    await expect(page.locator('#pagesSub')).toContainText('· 30 of 40 pages of your own');
  });

  test('page 41: Add page says why in a sentence before a layout is chosen', async ({ page }) => {
    await mountPages(page, 40);
    await expect(page.locator('#pagesSub')).toContainText('· 40 of 40 pages of your own');
    await page.locator('#btnPageAdd').click();
    await expect(page.getByText('Your site holds up to 40 pages of its own. Remove one before adding another.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add a page' })).toHaveCount(0);
  });

  test('on a phone the count fits, with no sideways scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, '#faqs', { faqs: faqs(60) });
    await expect(page.locator('#faqList .limitline')).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, 'the page must not scroll sideways').toBeLessThanOrEqual(1);
  });
});
