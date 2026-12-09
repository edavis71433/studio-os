import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';

// Builder item 535 (Nov 29 2026 whole-product check, going-live gap 1): bring in an old website.
// The Pages panel's "Bring in pages from an old website…" reads the old site's list, offers each
// page and post with a tick, brings the ticked ones in a few at a time, and says what came in.
// Hermetic; the server's side is tests/presence/site_import_535_test.mjs.

const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Willow Bakery</h1></section></main></body></html>';
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 };
const API = {
  '/site': { data: { site: SITE, identity: { business_name: 'Willow Bakery', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [{ slug: 'prices', title: 'Prices', blocks: [] }] } },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
};
const PLAN = { data: { host: 'old-bakery.example', left_out: 2, batch: 3, room: { pages: 19, posts: 200, files: 500, pagesNow: 1 }, items: [
  { url: 'https://old-bakery.example/our-story/', path: '/our-story/', kind: 'page', done: false },
  { url: 'https://old-bakery.example/catering', path: '/catering', kind: 'page', done: true },
  { url: 'https://old-bakery.example/gallery', path: '/gallery', kind: 'page', done: false },
  { url: 'https://old-bakery.example/blog/fresh-bread-day', path: '/blog/fresh-bread-day', kind: 'post', done: false },
  { url: 'https://old-bakery.example/blog/spring', path: '/blog/spring', kind: 'post', done: false },
] } };

async function open(page: Page) {
  const sent: Array<{ path: string; body: any }> = [];
  await installApp(page, { api: API });
  await page.route(/\/functions\/v1\/presence\/import\/old-site\/(plan|bring)$/, (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = route.request().postDataJSON(); sent.push({ path, body });
    if (path.endsWith('/plan')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PLAN) });
    const results = (body.urls as string[]).map((u) => ({ url: u, path: new URL(u).pathname, state: 'in', kind: /\/blog\//.test(u) ? 'post' : /\/home$/.test(u) ? 'home' : 'page', photos: 2 }));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { results, forwards: results.filter((r) => r.kind === 'post').length, room: PLAN.data.room } }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });
  await page.goto('/presence.html#design');
  await expect(page.locator('html')).toHaveClass(/dc-edit/);
  await page.locator('#dcPageSwitch').click();
  await expect(page.locator('#pagesCard')).toBeVisible();
  return sent;
}

test.describe('item 535: bring in an old website', () => {
  // builder item 645: the result line promised posts with the next publish when none came in
  test('645: pages alone came in, so the line says where they wait and nothing about posts', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Bring in pages from an old website…' }).click();
    const dlg = page.locator('dialog.sv-dlg');
    await dlg.getByRole('textbox', { name: 'The old website’s address' }).fill('old-bakery.example');
    await dlg.getByRole('button', { name: 'Read its pages' }).click();
    await expect(dlg.locator('.si-item')).toHaveCount(5);
    await dlg.locator('.si-item').filter({ hasText: '/our-story/' }).getByRole('checkbox').check();
    await dlg.locator('.si-item').filter({ hasText: '/gallery' }).getByRole('checkbox').check();
    await dlg.getByRole('button', { name: 'Bring in 2' }).click();
    await expect(dlg.locator('.si-prog')).toHaveText('Brought in 2 pages, with 4 photos in Files. The pages wait under Not in the menu.');
  });

  test('read its list, tick what to bring, and it comes in a few at a time', async ({ page }) => {
    const sent = await open(page);
    await page.getByRole('button', { name: 'Bring in pages from an old website…' }).click();
    const dlg = page.locator('dialog.sv-dlg');
    await expect(dlg.getByRole('heading', { name: 'Bring in an old website' })).toBeVisible();
    await expect(dlg).toContainText('Nothing goes live until you publish.');
    const box = dlg.getByRole('textbox', { name: 'The old website’s address' });
    await expect(box).toBeFocused();
    await box.fill('old-bakery.example');
    await dlg.getByRole('button', { name: 'Read its pages' }).click();
    await expect.poll(() => sent[0]?.body).toEqual({ from: 'old-bakery.example' });
    await expect(dlg.locator('.si-sum')).toHaveText('old-bakery.example has 3 pages and 2 posts. 2 other addresses are left out: archives, tags and files. Room here for 19 more pages, 200 more posts and 500 more photos.');
    await expect(dlg.locator('.si-item')).toHaveCount(5);
    const done = dlg.locator('.si-item').filter({ hasText: '/catering' });
    await expect(done).toContainText('Already in');
    await expect(done.getByRole('checkbox')).toBeDisabled();
    // item 617: nothing starts ticked (a first press brought in a whole site); Tick all ticks what isn't in yet
    await expect(dlg.getByRole('button', { name: 'Tick what to bring in' })).toBeDisabled();
    await dlg.getByRole('button', { name: 'Tick all' }).click();
    const go = dlg.getByRole('button', { name: 'Bring in 4' });
    await expect(go).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Untick all' })).toBeVisible();
    await dlg.locator('.si-item').filter({ hasText: '/gallery' }).getByRole('checkbox').uncheck();
    await expect(dlg.getByRole('button', { name: 'Tick all' })).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Bring in 3' })).toBeVisible();
    await dlg.getByRole('button', { name: 'Bring in 3' }).click();
    await expect.poll(() => sent.filter((s) => s.path.endsWith('/bring')).length).toBe(1);
    expect(sent.find((s) => s.path.endsWith('/bring'))!.body).toEqual({ from: 'old-bakery.example', urls: ['https://old-bakery.example/our-story/', 'https://old-bakery.example/blog/fresh-bread-day', 'https://old-bakery.example/blog/spring'] });
    await expect(dlg.locator('.si-prog')).toHaveText('Brought in 1 page and 2 posts, with 6 photos in Files and 2 forwards from old addresses. The page waits under Not in the menu; the posts go up with your next publish.');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  // item 617: the box opened pinned to the top-left corner (the page's margin reset beat the
  // browser's centring); the old home page is offered first, as the home page
  test('the box opens in the middle, and an old home page is offered as the home page', async ({ page }) => {
    PLAN.data.items.unshift({ url: 'https://old-bakery.example/home', path: '/home', kind: 'home', done: false } as any);
    try {
      const sent = await open(page);
      await page.getByRole('button', { name: 'Bring in pages from an old website…' }).click();
      const dlg = page.locator('dialog.sv-dlg');
      await expect(dlg).toBeVisible();
      const box = await dlg.boundingBox();
      const vp = page.viewportSize()!;
      expect(box).not.toBeNull();
      expect(Math.abs((box!.x + box!.width / 2) - vp.width / 2)).toBeLessThanOrEqual(2);
      expect(box!.y).toBeGreaterThan(0);
      await dlg.getByRole('textbox', { name: 'The old website’s address' }).fill('old-bakery.example');
      await dlg.getByRole('button', { name: 'Read its pages' }).click();
      await expect.poll(() => sent.length).toBe(1);
      await expect(dlg.locator('.si-sum')).toHaveText('old-bakery.example has its home page, 3 other pages and 2 posts. 2 other addresses are left out: archives, tags and files. Room here for 19 more pages, 200 more posts and 500 more photos.');
      await expect(dlg.locator('.si-group').first()).toHaveText(/home page/i);
      const home = dlg.locator('.si-item').first();
      await expect(home).toContainText('/home');
      await expect(home).toContainText('Home page');
      await home.getByRole('checkbox').check();
      await dlg.getByRole('button', { name: 'Bring in 1' }).click();
      // builder item 645: only the home page came in, so nothing is said about other pages or posts
      await expect(dlg.locator('.si-prog')).toHaveText('Brought in the home page, with 2 photos in Files. The old home page’s words are under Old home page, for Home.');
    } finally { PLAN.data.items.shift(); }
  });
});
