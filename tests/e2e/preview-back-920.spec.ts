import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES } from './helpers/app';

// ── Builder item 920: Back in Preview, and in the client portal's full-screen draft (Dec 2026) ──
// Every page Preview drew added steps to the browser's history that led nowhere: after two pages turned, five presses
// of Back did nothing and the sixth left the workspace. In the portal's full screen the first press left the portal.
// Now each page is one step (back-steps.js): Back turns to the page before it, and from the first one closes the
// screen. Closed by its own button, the screen leaves no step behind. Every project runs it: computer, tablet, phone.

const drawn = (name: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${name}</title></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>${name}</h1><a href="/about/">About us</a> <a href="/contact/">Contact</a></section></main></body></html>`;
const NAMES: Record<string, string> = { '/': 'Welcome to Marlow’s', '/about/': 'Who we are', '/contact/': 'Come and see us' };
const WORKSPACE = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] }, '/health': { data: {} },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} } } },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['view_all'], landing: '/presence.html', attention_count: 0, nav: [] } },
};
const BEFORE = '/404.html';   // the page someone was on before
const back = (page: Page) => page.evaluate(() => { history.back(); }).catch(() => { /* the page went with it */ });
const forward = (page: Page) => page.evaluate(() => { history.forward(); });
const left = (page: Page) => expect(page).toHaveURL(new RegExp(BEFORE.replace('.', '\\.') + '$'));

test.describe('Preview', () => {
  const shown = (page: Page) => page.frameLocator('#previewFrame').locator('h1');
  const stage = (page: Page) => page.locator('#stage');
  const opener = (page: Page) => page.locator(page.viewportSize()!.width <= 760 ? '#dock [data-tab="preview"]' : '#btnPreview');
  const turn = async (page: Page, link: string, to: string) => {
    await page.frameLocator('#previewFrame').getByRole('link', { name: link }).click();
    await expect(shown(page)).toHaveText(NAMES[to]);
  };
  async function open(page: Page) {
    await installApp(page, { api: WORKSPACE as never });
    await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: drawn(NAMES[new URL(route.request().url()).searchParams.get('page') || '/']) }));
    await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'publish-atomic': 1 })); } catch { /* storage may be denied */ } });
    await page.goto(BEFORE);
    await page.goto('/presence.html#pages');
    await expect(page.locator('#view-pages')).toBeVisible();
    await opener(page).click();
    await expect(shown(page)).toHaveText(NAMES['/']);
  }

  test('Back turns to the page before, then closes Preview, then leaves', async ({ page, browserName }) => {
    await open(page);
    await turn(page, 'About us', '/about/');
    await turn(page, 'Contact', '/contact/');
    await back(page);
    await expect(shown(page)).toHaveText(NAMES['/about/']);
    await back(page);
    await expect(shown(page)).toHaveText(NAMES['/']);
    await expect(page.locator('#pageWords button[data-page="/"]')).toHaveAttribute('aria-pressed', 'true');
    await back(page);
    await expect(stage(page)).toBeHidden();
    await expect(page).toHaveURL(/\/presence\.html#pages$/);
    await expect(page.locator('#view-pages')).toBeVisible();
    if (browserName === 'chromium') await expect(opener(page)).toBeFocused();   // Safari doesn't focus a button on a tap
    await back(page);
    await left(page);
  });

  test('Forward goes on to the page Back left, and does nothing once Preview is closed', async ({ page }) => {
    await open(page);
    await turn(page, 'About us', '/about/');
    await back(page);
    await expect(shown(page)).toHaveText(NAMES['/']);
    await forward(page);
    await expect(shown(page)).toHaveText(NAMES['/about/']);
    await back(page);
    await expect(shown(page)).toHaveText(NAMES['/']);
    await back(page);
    await expect(stage(page)).toBeHidden();
    await forward(page);
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    await expect(stage(page)).toBeHidden();
    await back(page);
    await left(page);
  });

  for (const way of ['Close', 'Escape']) test(`closed with ${way}, Preview leaves no step behind`, async ({ page }) => {
    await open(page);
    await turn(page, 'About us', '/about/');
    await turn(page, 'Contact', '/contact/');
    if (way === 'Close') await page.locator('#btnStageClose').click();
    else { await page.locator('#btnStageClose').focus(); await page.keyboard.press('Escape'); }
    await expect(stage(page)).toBeHidden();
    await expect(page.locator('#view-pages')).toBeVisible();
    await back(page);
    await left(page);
  });

  test('loaded again with Preview open, the workspace has no step left over', async ({ page }) => {
    await open(page);
    await turn(page, 'About us', '/about/');
    await page.reload();
    await expect(page.locator('#view-pages')).toBeVisible();
    await expect(stage(page)).toBeHidden();
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    await expect(page).toHaveURL(/\/presence\.html#pages$/);
    await back(page);
    await left(page);
  });

  test('from Preview into the editor: the editor stays, and Back leaves', async ({ page }) => {
    await open(page);
    await turn(page, 'About us', '/about/');
    await page.evaluate(() => (0, eval)('eeEditCore("design")'));   // what a section's Edit does: Preview closes and the editor opens, in one go
    await expect(stage(page)).toBeHidden();
    await expect(page).toHaveURL(/#design$/);
    await page.waitForTimeout(400);   // time for a step back that would take the editor with it
    await expect(page.locator('#view-design')).toBeVisible();
    await expect(page).toHaveURL(/#design$/);
    await back(page);
    await left(page);
  });

  // each section opened wrote an empty page to Preview's hidden frame, and that was a step too
  test('sections opened in the editor add no step', async ({ page }) => {
    await open(page);
    await page.locator('#btnStageClose').click();
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    const steps = () => page.evaluate(() => history.length);
    const before = await steps();
    for (let i = 0; i < 3; i++) await page.evaluate(() => (0, eval)('eeEditCore("design")'));
    await expect(page.locator('#view-design')).toBeVisible();
    await page.waitForTimeout(400);
    expect(await steps()).toBe(before);
    await back(page);
    await left(page);
  });

  test('closed and opened again at once, it is open, and Back closes it', async ({ page }) => {
    await open(page);
    await turn(page, 'About us', '/about/');
    await page.evaluate(() => (0, eval)('closePreview(); PV.page = "/contact/"; openPreview("draft")'));
    await expect(shown(page)).toHaveText(NAMES['/contact/']);
    await page.waitForTimeout(400);
    await expect(stage(page)).toBeVisible();
    await back(page);
    await expect(stage(page)).toBeHidden();
    await back(page);
    await left(page);
  });
});

test.describe('The client portal’s full screen', () => {
  const PID = '11111111-1111-4111-8111-111111111111', AW = 'a0a0a0a0-0000-4000-8000-000000000001';
  const draft = (page: string, html: string) => ({ data: { approval: { id: AW, status: 'pending' }, page, pages: [{ slug: '', title: 'Home' }, { slug: 'menu', title: 'Our menu' }], sections: [], notes: [], html: `<html><body><h1>${html}</h1></body></html>` } });
  const PORTAL = {
    '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false }, client_first_name: 'Maria' } },
    '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
    '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
    [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: [], events: [], deliverables: [], approvals: [{ id: AW, subject_type: 'website', subject_id: 'e0e0e0e0-0000-4000-8000-000000000000', title: 'Your website draft', summary: '', content_hash: 'hw1', status: 'pending' }], surveys: [], progress: { total: 10, done: 2, pct: 20 } } },
    [`/client/projects/${PID}/report`]: { data: { summary: null } }, [`/client/projects/${PID}/messages`]: { data: [] }, '/client/support': { data: [] }, '/client/billing': { data: { invoices: [] } },
  };
  const full = (page: Page) => page.getByRole('dialog', { name: 'Your website draft, full screen' });
  const shown = (page: Page) => page.frameLocator('#dfull iframe').locator('h1');
  async function open(page: Page) {
    await installApp(page, { api: PORTAL as never });
    await page.route(`**/functions/v1/presence/client/approvals/${AW}/draft*`, (route) => route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify(new URL(route.request().url()).searchParams.get('page') === 'menu' ? draft('menu', 'What we cook') : draft('', 'Fresh flowers daily')) }));
    await page.goto(BEFORE);
    await page.goto(`/client.html?project=${PID}&approval=${AW}`);
    await page.getByRole('button', { name: 'Full screen ↗' }).click();
    await expect(shown(page)).toHaveText('Fresh flowers daily');
    await full(page).getByRole('button', { name: 'Our menu' }).click();
    await expect(shown(page)).toHaveText('What we cook');
  }

  test('Back turns to the page before, then closes it and stays in the portal', async ({ page }) => {
    await open(page);
    await back(page);
    await expect(shown(page)).toHaveText('Fresh flowers daily');
    await expect(full(page).getByRole('button', { name: 'Home' })).toHaveAttribute('aria-pressed', 'true');
    await back(page);
    await expect(full(page)).toBeHidden();
    await expect(page.locator('#main h1')).toHaveText('Your website draft');
    await expect(page.getByRole('button', { name: 'Full screen ↗' })).toBeFocused();
    await back(page);
    await left(page);
  });

  test('closed with Close, it leaves no step behind', async ({ page }) => {
    await open(page);
    await full(page).getByRole('button', { name: 'Close' }).click();
    await expect(full(page)).toBeHidden();
    await back(page);
    await left(page);
  });
});
