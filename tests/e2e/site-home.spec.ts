import { test, expect, devices, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES, answerAsks } from './helpers/app';
import { BUSINESS_KINDS, galleryIndustryKeys } from '../../supabase/functions/presence/lib/design_gallery.ts';
import { pointAt, pressButton, touchScreen, showTips, settled } from './helpers/app';
import { fitHeadline } from '../../supabase/functions/presence/lib/head_fit';

// The Website page, Squarespace style (Nov 2026): the Overview is the site itself, with
// one bar and one to-do line, and the menu lives in the sidebar, grouped by job.
const BLOCKS = [
  { type: 'title', title: 'Your heading', subtitle: 'A quiet sub line' },
  { type: 'richtext', title: 'Our story', body: 'Hello' },
];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }, { sid: 'richtext', key: 'block_richtext', src_index: 1 }], pages: {} };
const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Marlow’s Kitchen</h1></section>'
  + '<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Your heading</h2></section>'
  + '<section id="b" data-dds-sid="richtext" data-dds-key="block_richtext" data-dds-src="1" class="block"><h2 data-dds-field="title">Our story</h2></section></main><div id="presence-preview-badge" role="status" style="position:fixed;left:0;right:0;bottom:0">Preview of this site</div></body></html>';
const API = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/offerings': { data: [{ id: 'o1', name: 'Soup', category: 'Starters', price_text: '$5', description: '', is_visible: true, sort_order: 0 }] },
  '/faqs': { data: [{ id: 'f1', question: 'Open late?', answer: 'Until nine.', is_visible: true, sort_order: 0 }] },
  '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 1, first_publish: false, changes: [{ section: 'business', sentence: 'x' }], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
};
type Write = { method: string; path: string; body: any };
async function mount(page: Page, url: string, api: Record<string, unknown> = {}) {
  let settings: Record<string, unknown> = { blocks: BLOCKS, section_meta: META, pages: [], ...((api['/settings'] as any)?.data || {}) };
  await installApp(page, { api: { ...API, ...api, '/settings': { data: settings } } });
  const writes: Write[] = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : null;
    writes.push({ method: req.method(), path, body });
    if (path === '/settings') { settings = { ...settings, ...body }; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) }); }
    const data = req.method() === 'POST' ? { id: 'new-' + writes.length, ...body } : (body || {});
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: (api as any).__html || HTML }));
  await page.goto(url);
  return writes;
}
const isPhone = (page: Page) => page.viewportSize()!.width <= 760;
const SITE_HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><header><nav><a href="/">Home</a> <a href="/about/">About</a> <a href="/visit/">Visit</a> <a href="https://elsewhere.example/">Off site</a></nav></header><main id="main"><h1>Marlow’s Kitchen</h1></main><div id="presence-preview-badge" style="position:fixed;bottom:0;left:0;right:0">Preview of this site</div></body></html>';
const CHANGES = (blockers: number) => ({ '/changes': { data: { count: 1, first_publish: false, changes: [{ section: 'business', sentence: 'x' }], blockers, warnings: 0, draft_hash: 'h' } } });
// A site with every setup step done: details, address, hours, an offering (API's), logo,
// welcome picture, its own address, published.
const ALL_SET = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, custom_domain: 'marlows.example', last_published_at: '2026-10-30T15:00:00Z' },
    identity: { business_name: 'Marlow’s Kitchen', description: 'Hello', phone: '555-0100' },
    location: { address_line1: '1 Main St', city: 'Burbank', hours: [{ day: 'mon', closed: false, intervals: [{ open: '09:00', close: '17:00' }] }] } } },
  '/settings': { data: { logo_media_id: 'm1', cover_media_id: 'm2' } },
};

test.describe('the Overview is the site', () => {
  test('the site fills the screen, under one bar with the page’s buttons', async ({ page }) => {
    await mount(page, '/presence.html');
    const frame = page.frameLocator('#siteFrame');
    await expect(frame.locator('h1').first()).toHaveText('Marlow’s Kitchen');
    await expect(page.locator('.topbar')).toBeHidden();
    await expect(page.locator('#ssBar #btnEditSite')).toBeVisible();
    if (!isPhone(page)) { await expect(page.locator('#ssBar #btnPreview')).toBeVisible(); await expect(page.locator('#ssBar #btnPublish')).toBeVisible(); }
    // no scrolling a report: the page is one screen
    const h = await page.evaluate(() => ({ doc: document.documentElement.scrollHeight, win: innerHeight, bottom: document.getElementById('siteStage')!.getBoundingClientRect().bottom }));
    expect(h.bottom).toBeLessThanOrEqual(h.win);
    if (!isPhone(page)) expect(h.doc).toBeLessThanOrEqual(h.win);
    const box = (await page.locator('#siteFrame').boundingBox())!;
    expect(box.height).toBeGreaterThan(h.win * 0.5);
  });

  test('none of the old report is on it', async ({ page }) => {
    await mount(page, '/presence.html');
    for (const sel of ['#statStrip', '#notesWrap', '#healthWrap', '.envelope', '.welcomebar', '#toolsCard', '#photosCard', '#designRailCard']) await expect(page.locator(sel)).toHaveCount(0);
  });

  test('leaving the Overview gives the buttons back to the title row', async ({ page }) => {
    await mount(page, '/presence.html');
    await expect(page.locator('#ssBar #btnEditSite')).toBeAttached();
    await page.evaluate(() => (window as any).go('faqs'));
    await expect(page.locator('.topbar')).toBeVisible();
    await expect(page.locator('.topbar #btnEditSite')).toBeAttached();
    await expect(page.locator('#ssBar #btnEditSite')).toHaveCount(0);
  });

  test('the preview ribbon stays out: the bar already says whether it’s live', async ({ page }) => {
    await mount(page, '/presence.html');
    await page.route('**/functions/v1/presence/preview**', (r: Route) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: SITE_HTML }));
    await page.evaluate(() => (window as any).loadSiteStage(true));
    await expect(page.frameLocator('#siteFrame').locator('#presence-preview-badge')).toBeHidden();
    await expect(page.locator('#ssStatus')).toHaveText('Not live yet');
  });

  test('links walk the site in place, and a link off the site goes nowhere', async ({ page }) => {
    await mount(page, '/presence.html', { '/settings': { data: { pages: [{ slug: 'visit', title: 'Visit', blocks: [{ type: 'richtext', body: 'v' }] }] } } });
    const asked: string[] = [];
    await page.route('**/functions/v1/presence/preview**', (r: Route) => { asked.push(new URL(r.request().url()).searchParams.get('page') || ''); return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: SITE_HTML }); });
    await page.evaluate(() => (window as any).loadSiteStage(true));
    const frame = page.frameLocator('#siteFrame');
    await frame.getByRole('link', { name: 'About' }).click();
    await expect.poll(() => asked.at(-1)).toBe('/about/');
    await expect(page.locator('#ssPage')).toHaveText('About');
    await frame.getByRole('link', { name: 'Off site' }).click();
    await page.waitForTimeout(200);
    expect(asked.filter((a) => a.includes('elsewhere'))).toHaveLength(0);
    await expect(page.locator('#ssPage')).toHaveText('About');
    expect(page.url()).toContain('/presence.html');
    // Edit opens the page you were looking at, when it's one of your own
    await frame.getByRole('link', { name: 'Visit' }).click();
    await expect(page.locator('#ssPage')).toHaveText('Visit');
    await page.locator('#btnEditSite').click();
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(page.locator('#pagesBar .page-pill.on .pp-name')).toHaveText('Visit');
  });

  // Item 100 too: a second draw a few milliseconds after the first could be dropped when the first
  // finished loading late, leaving the Overview on its first drawing. "links walk the site in place"
  // caught it under load: its links weren't there to click. The frame is given the newest again.
  test('the Overview left on an older drawing is given the newest again', async ({ page }) => {
    await mount(page, '/presence.html');
    const frame = page.frameLocator('#siteFrame');
    await expect(frame.locator('h1').first()).toHaveText('Marlow’s Kitchen');
    await page.evaluate(() => (window as any).loadSiteStage(true));   // a second drawing, so there is an older one
    await expect.poll(() => page.evaluate('SS_FRAME.count')).toBeGreaterThan(1);
    await expect(frame.locator('h1').first()).toHaveText('Marlow’s Kitchen');
    const newest = (await page.evaluate('SS_FRAME.count')) as number;
    // as the browser left it: the frame on the drawing before the newest
    await page.evaluate((n) => new Promise<void>((done) => {
      const f = document.getElementById('siteFrame') as HTMLIFrameElement;
      f.addEventListener('load', () => done(), { once: true });
      f.srcdoc = `<h1>An older drawing</h1><!--dds-proof ${n - 1}-->`;
    }), newest);
    await expect(frame.locator('h1').first()).toHaveText('Marlow’s Kitchen');
    expect(await page.evaluate('SS_FRAME.count')).toBe(newest);   // the same drawing again, not a new read
  });

  test('a deep link doesn’t draw the site until the Overview is opened', async ({ page }) => {
    let reads = 0;
    await page.route('**/functions/v1/presence/preview**', async (r: Route) => { reads++; await r.fallback(); });
    await mount(page, '/presence.html#faqs');
    await expect(page.locator('#view-faqs')).toBeVisible();
    await settled(page);
    expect(reads).toBe(0);
    await page.evaluate(() => (window as any).go('today'));
    await expect(page.frameLocator('#siteFrame').locator('h1').first()).toBeVisible();
  });
});

test.describe('one to-do line', () => {
  test('it says what’s left, and shows the way there', async ({ page }) => {
    await mount(page, '/presence.html', CHANGES(3));
    const line = page.locator('#ssTodo');
    await expect(line).toContainText('3 things to finish before you can go live');
    await line.click();
    await expect(page.locator('#todoPanel')).toBeVisible();
    await page.getByRole('button', { name: 'See what’s blocking' }).click();
    await expect(page.locator('#ritualWrap')).toHaveClass(/\bon\b/);
  });

  test('nothing to finish, no line', async ({ page }) => {
    await mount(page, '/presence.html', { ...CHANGES(0), ...ALL_SET });
    await expect(page.frameLocator('#siteFrame').locator('h1').first()).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page.locator('#ssTodo')).toBeHidden();
  });
});

test.describe('where everything else went', () => {
  test('Pages lists the pages; the old deep links land where their content moved', async ({ page }) => {
    await mount(page, '/presence.html#pages');
    await expect(page.locator('#view-pages')).toBeVisible();
    await expect(page.locator('#pagesList .hb-row').first()).toContainText('Home');
    await page.goto('/presence.html#health');
    await expect(page.locator('#view-search')).toBeVisible();
    await settled(page);   // and it stays there: it used to jump to the Overview after 0.2 s
    await expect(page.locator('#view-search')).toBeVisible();
    await page.goto('/presence.html#activity');
    await expect(page.locator('#view-history')).toBeVisible();
    await settled(page);
    await expect(page.locator('#view-history')).toBeVisible();
    await expect(page.locator('#view-history h1.doc')).toHaveText('Versions');
    // the versions come first; what happened to the site follows them
    const order = await page.evaluate(() => { const k = [...document.querySelectorAll('#view-history > *')].map((n) => n.id); return [k.indexOf('verPanes'), k.indexOf('activitySec')]; });
    expect(order[0]).toBeGreaterThanOrEqual(0);
    expect(order[1]).toBeGreaterThan(order[0]);
  });
  test('Add a page opens the new-page dialog in Edit mode', async ({ page }) => {
    await mount(page, '/presence.html#pages');
    await page.locator('#btnPagesAdd').click();
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(page.getByPlaceholder(/Services, Gallery/)).toBeVisible();
  });
});

test.describe('the menu in the sidebar', () => {
  test.beforeEach(({ page }) => { test.skip(isPhone(page), 'a phone has the Menu sheet'); });

  test('it sits under Website, and nothing is listed twice', async ({ page }) => {
    await mount(page, '/presence.html');
    const sec = page.locator('.dds-nav .sec.has-site-menu');
    await expect(sec.locator('.site-menu .navitem[data-view="pages"]')).toBeVisible();
    await expect(sec.locator('.site-menu .navitem[data-view="today"]')).toBeHidden();         // Website itself is the Overview
    await expect(sec.locator('.site-menu .navitem[data-view="media"]')).toBeHidden();         // Files is already in the sidebar
    await expect(sec.locator('.site-menu .navitem[data-link="analytics"]')).toBeHidden();     // so is Analytics
    await expect(page.locator('.hb-tabs')).toHaveCount(0);                                    // no tab strip across the page
    await expect(page.locator('#dds-waffle')).toBeHidden();                                   // nor a launcher repeating the sidebar
  });

  test('Content and Site settings fold, and open on their own when you’re in them', async ({ page }) => {
    await mount(page, '/presence.html');
    const faqs = page.locator('#nav .navitem[data-view="faqs"]');
    await expect(faqs).toBeHidden();
    await page.locator('#nav .nav-fold[data-grp="Content"] > .grp').click();
    await expect(faqs).toBeVisible();
    await faqs.click();
    await expect(page.locator('#view-faqs')).toBeVisible();
    await expect(faqs).toHaveAttribute('aria-current', 'page');
    await page.goto('/presence.html#business');
    await page.reload();
    await expect(page.locator('#nav .navitem[data-view="business"]')).toBeVisible();
    await expect(faqs).toBeHidden();
  });

  test('Website goes to the Overview without reloading the page', async ({ page }) => {
    await mount(page, '/presence.html#faqs');
    await expect(page.locator('#view-faqs')).toBeVisible();
    await page.evaluate(() => { (window as any).__stillHere = true; });
    await page.locator('.dds-nav .sec.has-site-menu > a.it').click();
    await expect(page.locator('#siteStage')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__stillHere)).toBe(true);
  });

  test('every row fits on a short laptop: the list scrolls, the bottom row stays put', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await mount(page, '/presence.html#business');
    const nav = page.locator('.dds-nav');
    await expect(nav).toHaveCSS('overflow-y', 'auto');
    const bell = (await page.locator('#dds-bell').boundingBox())!;
    expect(bell.y + bell.height).toBeLessThanOrEqual(600);
  });

  test('a studio is never offered the Get started wizard', async ({ page }) => {
    const nav = [...STUDIO_NAV, { key: 'get_started', label: 'Get started', utility: true, items: [{ key: 'get_started', label: 'Get started', href: '/get-started.html' }] }];
    await mount(page, '/presence.html', { '/portal/context': { data: { ...(API['/portal/context'] as any).data, is_agency: true, nav } } });
    await expect(page.locator('.dds-nav .sec.has-site-menu')).toBeAttached();
    await expect(page.locator('.dds-nav')).not.toContainText('Get started');
  });
});

test.describe('on a phone', () => {
  test.beforeEach(({ page }) => { test.skip(!isPhone(page), 'the phone layout'); });
  test('the dock says Site and Sections, and the Sections sheet is grouped', async ({ page }) => {
    await mount(page, '/presence.html');
    await expect(page.locator('#dock button[data-tab="today"]')).toHaveText('Site');
    // item 92: the button is named for the sheet it opens; on a restaurant's phone "Menu" was also the dishes
    await expect(page.locator('#dock button[data-tab="sections"]')).toHaveText('Sections');
    await page.locator('#dock button[data-tab="sections"]').click();
    await expect(page.locator('#sectionsNav .grp[data-grp="Content"]')).toBeVisible();
    await page.locator('#sectionsNav .navitem[data-view="pages"]').click();
    await expect(page.locator('#view-pages')).toBeVisible();
  });
  // builder item 272: the Account button hung off the right edge of a 402-point iPhone
  test('the top bar fits: the Account button is fully on screen', async ({ page }) => {
    await mount(page, '/presence.html');
    const p = (await page.locator('#dds-profile').boundingBox())!;
    expect(p.x + p.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(page.locator('#dds-search kbd')).toBeHidden();
  });
  test('the site stops above the dock', async ({ page }) => {
    await mount(page, '/presence.html');
    await expect(page.frameLocator('#siteFrame').locator('h1').first()).toBeVisible();
    const stage = (await page.locator('#siteStage').boundingBox())!;
    const dock = (await page.locator('#dock').boundingBox())!;
    expect(stage.y + stage.height).toBeLessThanOrEqual(dock.y);
  });
});

// List item 31: editing by touch. A finger has no hover: a tap selects a section and
// its toolbar stays, a tap elsewhere moves or puts it away, and a second tap on the
// selected section's words edits them in place.
const TOUCH_PAGE = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main">'
  + '<section class="hero" data-dds-core="hero"><h1 data-pr="identity.business_name">Marlow’s Kitchen</h1></section>'
  + '<section class="block" data-dds-core="about"><h2>About us</h2><p data-pr="identity.description">Hello</p></section>'
  + '<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Your heading</h2></section>'
  + '<section id="b" data-dds-sid="richtext" data-dds-key="block_richtext" data-dds-src="1" class="block"><h2 data-dds-field="title">Our story</h2></section>'
  + '</main><footer id="ft" style="padding:40px">Footer</footer></body></html>';
const touchCanvas = async (page: Page) => {
  const writes = await mount(page, '/presence.html#design', { __html: TOUCH_PAGE });
  const frame = page.frameLocator('#designPreview');
  await frame.locator('section#a h2').waitFor();
  await expect(frame.locator('#dds-dc-bar')).toBeAttached();
  await page.waitForLoadState('networkidle');
  return { writes, frame };
};
const touchChecks = () => {
  test('a tap selects a section, and its toolbar stays put', async ({ page }) => {
    const { frame } = await touchCanvas(page);
    const bar = frame.locator('#dds-dc-bar');
    await expect(bar).not.toHaveClass(/\bon\b/);
    await frame.locator('section#a').tap();
    await expect(bar).toHaveClass(/\bon\b/);
    await expect(frame.locator('section#a')).toHaveClass(/dc-hot/);
    await expect(bar.getByRole('button', { name: 'Duplicate this section' })).toBeVisible();
    await settled(page);   // the pretend mouse-leave after a tap must not put it away
    await expect(bar).toHaveClass(/\bon\b/);
    await expect(frame.locator('[contenteditable]')).toHaveCount(0);   // the first tap selects, it doesn't edit
  });
  test('a tap on another section moves the toolbar there, and a tap off every section puts it away', async ({ page }) => {
    const { frame } = await touchCanvas(page);
    const bar = frame.locator('#dds-dc-bar');
    await frame.locator('section#a').tap();
    await frame.locator('section[data-dds-core="about"]').tap();
    await expect(frame.locator('section[data-dds-core="about"]')).toHaveClass(/dc-hot/);
    await expect(frame.locator('section#a')).not.toHaveClass(/dc-hot/);
    await expect(bar.getByRole('button', { name: /Remove this section from the page/ })).toBeVisible();
    await frame.locator('#ft').tap();
    await expect(bar).not.toHaveClass(/\bon\b/);
    await expect(frame.locator('.dc-hot')).toHaveCount(0);
  });
  // Safari sends no click for a tap on something that takes none, like the footer: only the
  // finger going down and up. The toolbar stayed up on an iPhone, and in the Linux browsers
  // GitHub runs the checks in.
  const fingerOn = (frame: any, sel: string, dy = 0) => frame.locator(sel).evaluate((el: Element, move: number) => {
    const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const at = (type: string, py: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true, clientX: x, clientY: py }));
    at('pointerdown', y); at('pointerup', y + move);
  }, dy);
  test('a tap that brings no click still puts the toolbar away', async ({ page }) => {
    const { frame } = await touchCanvas(page);
    const bar = frame.locator('#dds-dc-bar');
    await frame.locator('section#a').tap();
    await expect(bar).toHaveClass(/\bon\b/);
    await fingerOn(frame, '#ft');
    await expect(bar).not.toHaveClass(/\bon\b/);
  });
  test('a finger that scrolls off the sections leaves the toolbar up', async ({ page }) => {
    const { frame } = await touchCanvas(page);
    const bar = frame.locator('#dds-dc-bar');
    await frame.locator('section#a').tap();
    await expect(bar).toHaveClass(/\bon\b/);
    await fingerOn(frame, '#ft', 80);
    await page.waitForTimeout(300);
    await expect(bar).toHaveClass(/\bon\b/);
  });
  test('a second tap on the selected section’s words edits them in place', async ({ page }) => {
    const { frame } = await touchCanvas(page);
    const h = frame.locator('section#a h2[data-dds-field="title"]');
    await frame.locator('section#a').tap();
    await expect(frame.locator('#dds-dc-bar')).toHaveClass(/\bon\b/);
    await h.tap();
    await expect(h).toHaveAttribute('contenteditable', /true|plaintext-only/);
    await expect(frame.locator('#dds-dc-bar')).not.toHaveClass(/\bon\b/);   // the toolbar steps aside while you type
  });
  // builder item 272: the keyboard stayed up after Return, with nothing to type into
  test('Return saves the words and lets go of them, so an iPhone puts its keyboard away', async ({ page }) => {
    const { writes, frame } = await touchCanvas(page);
    const h = frame.locator('section#a h2[data-dds-field="title"]');
    await frame.locator('section#a').tap();
    await h.tap();
    await expect(h).toHaveAttribute('contenteditable', /true|plaintext-only/);
    await page.keyboard.press('End');
    await page.keyboard.insertText(' today');
    await page.keyboard.press('Enter');
    // straight away, before the save redraws the canvas: nothing keeps the keyboard
    expect(await h.evaluate((el) => el.ownerDocument.activeElement === el)).toBe(false);
    await expect.poll(() => writes.filter((w) => w.path === '/settings' && w.body && Array.isArray(w.body.blocks)).map((w) => w.body.blocks[0].title).at(-1)).toBe('Your heading today');
  });
  test('the editor’s tip says to tap, not double-click', async ({ page }) => {
    await showTips(page);
    await touchCanvas(page);
    await expect(page.locator('.dds-hint.dds-live')).toContainText('Tap a section to select it, then tap its words');
  });
  test('the toolbar’s buttons work by touch', async ({ page }) => {
    const { writes, frame } = await touchCanvas(page);
    await frame.locator('section#b').tap();
    await frame.locator('#dds-dc-bar').getByRole('button', { name: 'Duplicate this section' }).tap();
    await expect.poll(() => writes.filter((w) => w.path === '/settings' && w.body && Array.isArray(w.body.blocks)).map((w) => w.body.blocks.length).at(-1)).toBe(3);
  });
};
test.describe('editing by touch: Safari on a phone and a tablet', { tag: '@touch' }, () => {
  test.beforeEach(({}, testInfo) => { test.skip(!testInfo.project.use.hasTouch, 'touch devices only'); });
  touchChecks();
});
test.describe('editing by touch: Chrome on an Android phone', () => {
  const { defaultBrowserType: _d, ...PIXEL } = devices['Pixel 7'];
  test.use(PIXEL);
  test.beforeEach(({ browserName }) => { test.skip(browserName !== 'chromium', 'Chrome only'); });
  touchChecks();
});
// builder item 272: Safari scrolled the editor up for its keyboard and left it there
test.describe('after an iPhone keyboard closes', () => {
  test.beforeEach(({}, testInfo) => { test.skip(!testInfo.project.use.hasTouch, 'touch devices only'); });
  test('the editor goes back to the top, so Exit and Publish are on screen', async ({ page }) => {
    await touchCanvas(page);
    const y = await page.evaluate(async () => {
      const pad = document.createElement('div'); pad.style.height = '3000px'; document.body.appendChild(pad);   // room to be scrolled, as Safari does for its keyboard
      window.scrollTo(0, 400);
      const before = window.scrollY;
      window.visualViewport!.dispatchEvent(new Event('resize'));   // the keyboard has gone: the viewport is full height again
      await new Promise((r) => setTimeout(r, 50));
      return [before, window.scrollY];
    });
    expect(y[0]).toBeGreaterThan(0);
    expect(y[1]).toBe(0);
    await expect(page.locator('#btnEditExit')).toBeInViewport();
  });
});
test.describe('editing with a mouse is unchanged', () => {
  test.beforeEach(({}, testInfo) => { test.skip(!!testInfo.project.use.hasTouch, 'a mouse'); });
  test('hover shows the toolbar, leaving puts it away, and a click selects nothing', async ({ page }) => {
    const { frame } = await touchCanvas(page);
    const bar = frame.locator('#dds-dc-bar');
    await frame.locator('section#a').click();
    await expect(bar).toHaveClass(/\bon\b/);   // the hover that came with the click
    await expect(frame.locator('[contenteditable]')).toHaveCount(0);
    await frame.locator('#ft').hover();
    await expect(bar).not.toHaveClass(/\bon\b/);
  });
  test('the editor’s tip still says double-click', async ({ page }) => {
    await showTips(page);
    await touchCanvas(page);
    await expect(page.locator('.dds-hint.dds-live')).toContainText('Double-click the words in a section');
  });
});

// list item 175: one switch for AI assistants, in Search
test.describe('Search: the AI assistants switch', () => {
  test('on by default; off saves as a setting and says what it costs', async ({ page }) => {
    const writes = await mount(page, '/presence.html#search');
    const sw = page.locator('#aiCrawlSwitch');
    await expect(sw).toBeChecked();
    await expect(page.locator('#aiCrawlWrap')).toHaveAttribute('data-needs', 'configure');
    await expect(page.locator('#aiCrawlHint')).toContainText('can read your site, so they can mention and recommend you');
    await sw.uncheck();
    await expect.poll(() => writes.filter((w) => w.path === '/settings').length).toBe(1);
    expect(writes.find((w) => w.path === '/settings')!.body).toEqual({ ai_crawlers: false });
    await expect(page.locator('#aiCrawlHint')).toContainText('Google and Bing search are not affected');
  });

  test('a site saved with AI assistants off shows the switch off', async ({ page }) => {
    await mount(page, '/presence.html#search', { '/settings': { data: { ai_crawlers: false } } });
    await expect(page.locator('#aiCrawlSwitch')).not.toBeChecked();
    await expect(page.locator('#aiCrawlHint')).toContainText('asked not to read your site');
  });
});

test.describe('a watch-plan site', () => {
  const WATCH = { '/site': { data: { site: { id: 's1', edition: 'monitor', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Sample Bakery', description: 'Hello' }, location: {} } } };
  const open = async (page: Page) => {
    await page.route('**/functions/v1/presence/preview**', (r: Route) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'feature_not_in_plan' }) }));
    await installApp(page, { api: { ...API, ...WATCH, '/settings': { data: { blocks: [], pages: [] } } } });
    await page.route('**/functions/v1/presence/preview**', (r: Route) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'feature_not_in_plan' }) }));
    await page.goto('/presence.html');
    await expect(page.locator('html')).toHaveClass(/plan-watch/);
  };
  test('it says what this plan is, whose site it is, and where to look', async ({ page }) => {
    await open(page);
    const note = page.locator('#ssNote');
    await expect(note).toContainText('Sample Bakery’s website lives somewhere else.');
    await expect(note.getByRole('button', { name: 'Google and health' })).toBeVisible();
    await note.getByRole('button', { name: 'Google and health' }).click();
    await expect(page.locator('#view-search')).toBeVisible();
  });
  test('the menu lists only what applies', async ({ page }) => {
    await open(page);
    for (const v of ['offerings', 'faqs', 'testimonials', 'updates', 'bookings', 'reviews', 'history']) expect(await page.locator(`#sectionsNav .navitem[data-view="${v}"]`).evaluate((n) => getComputedStyle(n).display), v).toBe('none');
    expect(await page.locator('#sectionsNav .grp[data-grp="Content"]').evaluate((n) => getComputedStyle(n).display)).toBe('none');
    expect(await page.locator('#sectionsNav .navitem[data-view="styles"]').evaluate((n) => getComputedStyle(n).display)).toBe('none');
    expect(await page.locator('#sectionsNav .navitem[data-view="search"]').evaluate((n) => getComputedStyle(n).display)).not.toBe('none');
    await expect(page.locator('#ssTodo')).toBeHidden();
    await expect(page.locator('#ssBar')).toBeHidden();      // no "Not live yet", no Edit, no Publish, no Preview of a page it doesn't host
    expect(await page.locator('#sectionsNav .navitem[data-view="pages"]').evaluate((n) => getComputedStyle(n).display)).toBe('none');
  });
});

test.describe('Business details holds only the business', () => {
  test('its name and contact details, address and hours stay; everything else has a better home', async ({ page }) => {
    await mount(page, '/presence.html#business');
    await expect(page.locator('#view-business h1.doc')).toHaveText('Business details');
    for (const id of ['f-business_name', 'f-phone', 'f-booking_url', 'f-city', 'hoursGrid', 'closedSwitch']) await expect(page.locator(`#view-business #${id}`)).toBeVisible();
    await expect(page.locator('#billingCard, #deleteCard')).toHaveCount(0);
    await expect(page.locator('#view-business #annCard, #view-business #knowledgeList')).toHaveCount(0);
    await expect(page.getByText('The technical side')).toHaveCount(0);
    await expect(page.locator('#view-updates #annCard')).toHaveCount(1);
    await expect(page.locator('#view-media #knowledgeList')).toHaveCount(1);
  });
  // Item 61: the published site's visit counter, and the privacy page that describes it, follow one switch.
  test('a Privacy switch turns the visit counter off, and flips back when the save fails', async ({ page }) => {
    const writes = await mount(page, '/presence.html#business');
    const sw = page.locator('#visitSwitch');
    await expect(sw).toBeChecked();
    await expect(page.locator('#visitHint')).toContainText('no cookies and no outside company');
    await sw.click();
    await expect.poll(() => writes.filter((w) => w.path === '/settings').map((w) => w.body)).toContainEqual({ visit_counter: false });
    await expect(page.locator('#visitHint')).toContainText('Your site counts nothing');
    await page.route('**/functions/v1/presence/settings', (route: Route) => route.request().method() === 'PUT'
      ? route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'That didn’t save — nothing was changed. Please try again.' }) })
      : route.fallback());
    await sw.click();
    await expect(sw).not.toBeChecked();
    await expect(page.locator('#visitHint')).toContainText('Your site counts nothing');
  });
  // Item 78: an hours change waits 0.6s before it saves; Publish in that window used to read
  // the changes first, so the review left the hours out.
  test('Publish right after changing the hours saves them before it reads the changes', async ({ page }) => {
    await mount(page, '/presence.html#business');
    const order: string[] = [];
    page.on('request', (r) => {
      const p = new URL(r.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      if (p === '/location' && r.method() === 'PUT') order.push('hours');
      if (p === '/changes') order.push('changes');
    });
    const first = page.locator('#hoursGrid input[type=checkbox]').first();
    await expect(first).toBeVisible();
    await page.waitForLoadState('networkidle');
    order.length = 0;                                   // only what happens from the click on
    await first.click();
    await page.evaluate(() => (window as any).openRitual());
    await expect.poll(() => order.includes('changes')).toBe(true);
    expect(order[0]).toBe('hours');
  });
  test('closing the tab during an hours change is warned about', async ({ page }) => {
    await mount(page, '/presence.html#business');
    await page.locator('#hoursGrid input[type=checkbox]').first().click();
    const warned = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    expect(warned).toBe(true);
  });
  test('a watched website has no visit counter switch', async ({ page }) => {
    await mount(page, '/presence.html#business', { '/site': { data: { site: { id: 's1', edition: 'monitor', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } } });
    await expect(page.locator('#view-business h1.doc')).toHaveText('Business details');
    await expect(page.locator('#privacyWrap')).toBeHidden();
  });
});

test.describe('a tab opens on its title', () => {
  test('what the tab is for sits behind one small help button', async ({ page }) => {
    await mount(page, '/presence.html#updates');
    const sub = page.locator('#view-updates > .docsub');
    const help = page.locator('#view-updates > .tabhelp');
    await expect(page.locator('#view-updates > h1.doc')).toHaveText('Blog');
    await expect(sub).toBeHidden();
    await expect(help).toHaveAttribute('aria-expanded', 'false');
    await help.click();
    await expect(sub).toBeVisible();
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await help.click();
    await expect(sub).toBeHidden();
  });
  test('Edit mode keeps its one bar: no title and no help button', async ({ page }) => {
    await mount(page, '/presence.html#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(page.locator('#view-design > .tabhelp')).toBeHidden();
  });
});

test.describe('pictures in the pickers (item 25)', () => {
  test('every section in the rail and in the canvas’s Add section menu shows its picture', async ({ page }) => {
    await mount(page, '/presence.html#design');
    await expect(page.frameLocator('#designPreview').locator('#main > section').first()).toBeVisible();
    await page.evaluate(() => (window as any).openTrayPanel('add'));
    const items = page.locator('#designTray .tray-item.has-shot');
    await expect(items.first()).toBeVisible();
    const n = await items.count();
    expect(n).toBeGreaterThan(30);
    const loaded = await page.locator('#designTray .tray-item .ti-shot').evaluateAll(async (imgs: HTMLImageElement[]) => {
      await Promise.all(imgs.map((i) => { i.loading = 'eager'; return i.decode().catch(() => null); }));
      return imgs.filter((i) => i.naturalWidth === 440).length;
    });
    expect(loaded).toBe(n);                                                  // every picture is there and is a picture
    await expect(page.locator('#designTray .tray-item').filter({ hasText: 'Photo gallery' }).locator('.ti-shot')).toHaveAttribute('src', '/thumbs/sections/gallery.jpg');
    await page.evaluate(() => (window as any).openInsertMenu(0, null, { left: 200, top: 200, bottom: 220, right: 400 }));
    await expect(page.locator('.blk-insertmenu .tray-item.has-shot').first()).toBeVisible();
    expect(await page.locator('.blk-insertmenu .tray-item.has-shot').count()).toBe(n);
  });

  test('a picture that can’t load leaves the section’s name and icon, not a broken image', async ({ page }) => {
    await page.route('**/thumbs/sections/gallery.jpg', (route) => route.fulfill({ status: 404, body: '' }));
    await mount(page, '/presence.html#design');
    await expect(page.frameLocator('#designPreview').locator('#main > section').first()).toBeVisible();
    await page.evaluate(() => (window as any).openTrayPanel('add'));
    const gallery = page.locator('#designTray .tray-item').filter({ hasText: 'Photo gallery' });
    await gallery.scrollIntoViewIfNeeded();
    await expect(gallery.locator('.ti-shot')).toHaveCount(0);
    await expect(gallery).not.toHaveClass(/has-shot/);
    await expect(gallery.locator('.ti-ico svg')).toBeVisible();
  });
});

test.describe('Versions', () => {
  const pub = (i: number, more: Record<string, unknown> = {}) => ({ id: 'p' + i, kind: 'publish', status: 'live', summary: 'Version ' + i, label: '', at: new Date(Date.UTC(2026, 9, 30 - i, 15)).toISOString(), restorable: true, by_kind: 'client', ...more });
  const PUBS = [pub(0), pub(1, { by_kind: 'operator', label: 'Spring menu' }), pub(2, { status: 'failed', restorable: false }), ...Array.from({ length: 10 }, (_, i) => pub(i + 3))];
  const VERSIONS = {
    '/publishes': { data: PUBS }, '/publishes/checkpoints': { data: [] }, '/launches': { data: [] },
    '/preview/status': { data: { draft: { unpublished_changes: 1 }, preview: { exists: false }, live: { published: true, last_published_at: '2026-10-30T15:00:00Z' } } },
    '/publishes/compare': { data: { count: 1, from: { at: '2026-10-30' }, to: { ref: 'draft' }, changes: [{ section: 'business', sentence: 'Your hours changed.' }] } },
  };
  // builder item 321: one list of moments; the one pressed opens beside it (over it on a phone)
  const rows = (page: Page) => page.locator('#pubList .ver-moment');
  const pick = async (page: Page, i: number) => { if (await page.locator('#verPic.sheet').count()) await page.locator('#verPicBack').click(); await rows(page).nth(i).click(); };
  test('the list leads: when, who, what changed; the moment pressed has Look, Compare and Bring back', async ({ page }) => {
    await mount(page, '/presence.html#history', VERSIONS);
    await expect(rows(page).first()).toContainText('Version 0');
    await expect(rows(page).first()).toContainText('Live now');
    await expect(rows(page).first()).toContainText('by you');
    await expect(rows(page).nth(1)).toContainText('“Spring menu”');
    await expect(rows(page).nth(1)).toContainText('by your studio');
    await expect(rows(page).nth(1)).not.toContainText('Live now');
    await pick(page, 0);
    for (const id of ['#verLook', '#verCompare', '#verBring']) await expect(page.locator(id)).toBeEnabled();
    // a failed publish says so and offers nothing to do
    await expect(rows(page).nth(2)).toContainText('didn’t go through');
    await pick(page, 2);
    for (const id of ['#verLook', '#verCompare', '#verBring', '#verAgain']) await expect(page.locator(id)).toBeDisabled();
    // the extra tools are out of the way for a client
    await expect(page.locator('#versionMore')).not.toHaveAttribute('open', '');
    await expect(page.getByRole('button', { name: 'Save a checkpoint' })).toBeHidden();
  });
  test('Compare opens in place, against the draft', async ({ page }) => {
    await mount(page, '/presence.html#history', VERSIONS);
    await pick(page, 0);
    const asked = page.waitForRequest((r) => /\/publishes\/compare\?/.test(r.url()));
    await page.locator('#verCompare').click();
    const q = new URL((await asked).url()).searchParams;
    expect([q.get('a'), q.get('b')]).toEqual(['p0', 'draft']);
    await expect(page.locator('#verCmp')).toContainText('Your hours changed.');
    await expect(page.locator('#verCmp')).toContainText('your working draft');
    await expect(page.locator('#verCmp .jsec').first()).toHaveText('Business');   // builder item 771: capitalized, as the publish sheet has it
    await page.locator('#verCompare').click();
    await expect(page.locator('#verCmp')).toBeHidden();
  });
  test('Bring back asks first, and says where it goes', async ({ page }) => {
    await mount(page, '/presence.html#history', VERSIONS);
    await pick(page, 0);
    await page.locator('#verBring').click();
    await expect(page.locator('#resSheetTitle')).toHaveText('Bring this back to your draft?');
    await expect(page.locator('#btnRestoreGo')).toHaveText('Bring back to my draft');
  });
  test('every kept version shows; Show older waits until the server says older ones are kept', async ({ page }) => {
    await mount(page, '/presence.html#history', VERSIONS);
    await expect(rows(page)).toHaveCount(13);
    await expect(page.getByRole('button', { name: 'Show older moments' })).toHaveCount(0);
    await expect(page.locator('#pubList .ver-end')).toHaveText('That’s every version we keep.');
  });
  test('the studio sees every tool, and reads the row from its own side', async ({ page }) => {
    const ctx = (API['/portal/context'] as any).data;
    await mount(page, '/presence.html?client=s1#history', { ...VERSIONS, '/portal/context': { data: { ...ctx, is_agency: true } } });
    await expect(page.getByRole('button', { name: 'Save a checkpoint' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Stage a launch' })).toBeVisible();
    await expect(rows(page).first()).toContainText('by the client');
    await expect(rows(page).nth(1)).toContainText('by your team');
  });
});

test.describe('Pages: every page and the menu in one place', () => {
  const OWN = [
    { slug: 'gallery', title: 'Gallery', blocks: [] },
    { slug: 'landing', title: 'Landing', blocks: [], hideNav: true },
  ];
  const withPages = (extra: Record<string, unknown> = {}) => ({ '/settings': { data: { pages: OWN, ...extra } } });
  const names = (page: Page, list: string) => page.locator(`#${list} .pg-row .t b`).allTextContents();
  const navWrite = (writes: Write[]) => writes.filter((w) => w.path === '/settings' && w.body.nav).at(-1)?.body;
  const hrefs = (nav: Array<{ href: string }>) => nav.map((n) => n.href);
  const AUTO = ['/', '/services/', '/about/', '/faq/', '/updates/', '/contact/', '/gallery/'];
  const row = (page: Page, name: string) => page.locator('.pg-row').filter({ has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) });
  async function drag(page: Page, name: string, y: (box: { y: number; height: number }) => number, target: ReturnType<Page['locator']>) {
    await page.waitForLoadState('networkidle');
    await expect(row(page, name).locator('.pg-grab')).toBeVisible();
    await row(page, name).evaluate((n) => n.scrollIntoView({ block: 'center' }));   // clear of the phone and tablet dock
    const h = (await row(page, name).locator('.pg-grab').boundingBox())!;
    const box = (await target.boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + 6);
    await page.mouse.move(h.x + h.width / 2, y(box), { steps: 6 });
    await expect(page.locator('.pg-dropline')).toHaveCount(1);
    await page.mouse.up();
  }

  test('the menu is listed in the site’s own order, and a hidden page sits under Not linked', async ({ page }) => {
    const writes = await mount(page, '/presence.html#pages', withPages());
    await expect(page.getByRole('heading', { name: 'Main navigation' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Not linked' })).toBeVisible();
    await expect.poll(() => page.locator('#pagesList .pg-row').evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.href))).toEqual(AUTO);
    expect(await names(page, 'pagesUnlinked')).toEqual(['Landing']);
    await expect(page.locator('#btnNavAuto')).toBeHidden();
    expect(writes.filter((w) => w.path === '/settings')).toHaveLength(0);   // just looking changes nothing
  });

  // Builder item 1245: the first change by hand kept twelve and moved the rest to Not linked, and the automatic menu
  // left those out after. The limits themselves: tests/presence/menu_keeps_pages_1245_test.mjs.
  test('a new label in a menu of 28 changes that label and nothing else; a folder still fits; the automatic menu has every page', async ({ page }) => {
    const many = Array.from({ length: 22 }, (_, i) => ({ slug: `page-${i + 1}`, title: `Page ${i + 1}`, blocks: [], ...(i === 21 ? { hideNav: true } : {}) }));
    const writes = await mount(page, '/presence.html#pages', withPages({ pages: many }));
    await expect.poll(() => names(page, 'pagesList')).toHaveLength(27);
    const before = await names(page, 'pagesList');
    await page.getByRole('button', { name: 'Settings for FAQ' }).click();
    const panel = page.locator('#pageSettings');
    await panel.getByLabel('Label in the menu').fill('Q & A');
    await panel.getByLabel('Label in the menu').blur();
    await expect.poll(() => navWrite(writes)?.nav?.length).toBe(27);
    expect(navWrite(writes).nav.map((n: { label: string }) => n.label)).toEqual(before.map((n) => (n === 'FAQ' ? 'Q & A' : n)));
    await expect(page.getByText('Saved. Publish to apply.').first()).toBeVisible();
    await panel.getByRole('button', { name: 'Done' }).click();
    await expect.poll(() => names(page, 'pagesUnlinked')).toEqual(['Page 22']);
    await page.locator('#btnPagesAddFolder').click();
    await page.locator('#folderSettings').getByLabel('Name in the menu').fill('More');
    await page.locator('#folderSettings').getByRole('button', { name: 'Add to the menu' }).click();
    await expect.poll(() => navWrite(writes).nav.length).toBe(28);
    expect(navWrite(writes).nav.at(-1)).toMatchObject({ label: 'More', folder: true });
    // back to the automatic menu: the question names the page that was off it
    await page.locator('#btnNavAuto').click();
    await expect(page.getByText('The page that is off the menu now will be in it too.')).toBeVisible();
    await page.getByRole('button', { name: 'Use the automatic menu', exact: true }).click();
    await expect.poll(() => writes.at(-1)?.body?.nav).toEqual([]);
    await expect.poll(() => names(page, 'pagesList')).toHaveLength(28);
    await expect(row(page, 'Page 22')).toBeVisible();
    await expect.poll(() => names(page, 'pagesUnlinked')).toEqual([]);
  });

  test('drag a page up the menu: one write, the menu in its new order', async ({ page }) => {
    test.skip(isPhone(page), 'the same pointer events; the finger test covers the phone');
    const writes = await mount(page, '/presence.html#pages', withPages());
    await drag(page, 'Contact', (b) => b.y + 2, row(page, 'About'));
    await expect.poll(() => navWrite(writes)).toBeTruthy();
    expect(hrefs(navWrite(writes).nav)).toEqual(['/', '/services/', '/contact/', '/about/', '/faq/', '/updates/', '/gallery/']);
    await expect.poll(async () => (await names(page, 'pagesList')).slice(2, 4)).toEqual(['Contact', 'About']);
    await expect(page.locator('.pg-dropline')).toHaveCount(0);
    await expect(page.locator('#btnNavAuto')).toBeVisible();
  });

  test('drag a page to Not linked: it leaves the menu and stays live; drag another in and it joins', async ({ page }) => {
    test.skip(isPhone(page), 'the same pointer events; the finger test covers the phone');
    const writes = await mount(page, '/presence.html#pages', withPages());
    await drag(page, 'Gallery', (b) => b.y + b.height - 2, page.locator('#pagesUnlinked'));
    await expect.poll(() => navWrite(writes)).toBeTruthy();
    expect(hrefs(navWrite(writes).nav)).not.toContain('/gallery/');
    expect(navWrite(writes).pages.find((p: any) => p.slug === 'gallery').hideNav).toBe(true);
    await expect.poll(async () => (await names(page, 'pagesUnlinked')).sort()).toEqual(['Gallery', 'Landing']);
    await drag(page, 'Landing', (b) => b.y + 2, row(page, 'About'));
    await expect.poll(() => hrefs(navWrite(writes).nav).indexOf('/landing/')).toBe(2);
    expect(navWrite(writes).pages.find((p: any) => p.slug === 'landing').hideNav).toBeUndefined();
  });

  // A phone has no arrow keys, so the handle is the only way it has to move a page.
  test.describe('with a finger', () => {
    const { defaultBrowserType: _, ...PHONE } = devices['Pixel 7'];
    test.use(PHONE);
    test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium takes a real touch drag from a test');

    test('drag a page up the menu: the row moves and the page stays still', async ({ page, context }) => {
      const writes = await mount(page, '/presence.html#pages', withPages());
      await page.waitForLoadState('networkidle');
      await expect(row(page, 'Contact').locator('.pg-grab')).toBeVisible();
      await row(page, 'Contact').evaluate((n) => n.scrollIntoView({ block: 'center' }));
      // The drag scrolls the page itself, 12px a move, once the finger is within 60px of the screen's
      // top or foot (pgDragMove). How tall the rows are depends on the fonts a machine draws them in:
      // on CI's, About sat inside that band and the page moved (Nov 29, PR 524). Keep it clear.
      await row(page, 'About').evaluate((n) => { const top = n.getBoundingClientRect().top; if (top < 120) window.scrollBy(0, top - 120); });
      const h = (await row(page, 'Contact').locator('.pg-grab').boundingBox())!;
      expect(h.height).toBeGreaterThanOrEqual(44);
      const to = (await row(page, 'About').boundingBox())!.y + 2, from = h.y + h.height / 2, x = h.x + h.width / 2;
      const scrolled = await page.evaluate(() => scrollY);
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] });
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from + (to - from) * i / 8 }] });
      await expect(page.locator('.pg-dropline')).toHaveCount(1);
      expect(await page.evaluate(() => scrollY)).toBe(scrolled);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => navWrite(writes)).toBeTruthy();
      expect(hrefs(navWrite(writes).nav)).toEqual(['/', '/services/', '/contact/', '/about/', '/faq/', '/updates/', '/gallery/']);
      await expect.poll(async () => (await names(page, 'pagesList')).slice(2, 4)).toEqual(['Contact', 'About']);
    });
  });

  test('Escape drops a drag where it started, and writes nothing', async ({ page }) => {
    test.skip(isPhone(page), 'needs a keyboard');
    const writes = await mount(page, '/presence.html#pages', withPages());
    await page.waitForLoadState('networkidle');
    await expect(row(page, 'Contact').locator('.pg-grab')).toBeVisible();
    const h = (await row(page, 'Contact').locator('.pg-grab').boundingBox())!;
    await page.mouse.move(h.x + 8, h.y + 8); await page.mouse.down(); await page.mouse.move(h.x + 8, h.y - 60, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.locator('.pg-dragging')).toHaveCount(0);
    expect(writes.filter((w) => w.path === '/settings')).toHaveLength(0);
  });

  test('the arrow keys move a row, across the two lists, and the handle keeps focus', async ({ page }) => {
    const writes = await mount(page, '/presence.html#pages', withPages());
    await page.waitForLoadState('networkidle');
    await row(page, 'Gallery').locator('.pg-grab').focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => hrefs(navWrite(writes)?.nav || []).indexOf('/gallery/')).toBe(5);
    await expect(row(page, 'Gallery').locator('.pg-grab')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => hrefs(navWrite(writes).nav).indexOf('/gallery/')).toBe(6);
    await page.keyboard.press('ArrowDown');   // off the end of the menu: Not linked
    await expect.poll(() => hrefs(navWrite(writes).nav)).not.toContain('/gallery/');
    await expect(row(page, 'Gallery').locator('.pg-grab')).toBeFocused();
    await expect.poll(() => names(page, 'pagesUnlinked')).toContain('Gallery');
  });

  test('two quick presses both count, each from where the last one left it', async ({ page }) => {
    const writes = await mount(page, '/presence.html#pages', withPages());
    await page.waitForLoadState('networkidle');
    await row(page, 'Gallery').locator('.pg-grab').focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => writes.filter((w) => w.path === '/settings' && w.body.nav).length).toBe(2);
    expect(hrefs(navWrite(writes).nav).indexOf('/gallery/')).toBe(4);
  });

  test('the menu can’t be emptied: that would quietly bring the automatic one back', async ({ page }) => {
    const writes = await mount(page, '/presence.html#pages', withPages({ nav: [{ label: 'Home', href: '/' }] }));
    await page.waitForLoadState('networkidle');
    await row(page, 'Home').locator('.pg-grab').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByText('Keep at least one page in the menu.')).toBeVisible();
    expect(writes.filter((w) => w.path === '/settings')).toHaveLength(0);
    expect(await names(page, 'pagesList')).toEqual(['Home']);
  });

  test('one settings button: name, address, label, dropdown and Google, each saved as it changes', async ({ page }) => {
    const writes = await mount(page, '/presence.html#pages', withPages());
    await page.getByRole('button', { name: 'Settings for Gallery' }).click();
    const panel = page.locator('#pageSettings');
    await expect(panel.getByRole('heading', { name: 'Gallery settings' })).toBeVisible();
    await expect(panel.getByRole('checkbox', { name: 'Show this page on Google' })).toBeChecked();
    await expect(panel.getByLabel('Search headline for Gallery')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Delete page' })).toBeVisible();
    // the name
    await panel.getByLabel('Page name').fill('Our work');
    await panel.getByLabel('Page name').blur();
    await expect.poll(() => writes.at(-1)?.body?.pages?.find((p: any) => p.slug === 'gallery')?.title).toBe('Our work');
    // the address: the server forwards the old link from prev_slug
    await panel.getByLabel('Page address').fill('Our Work');
    await panel.getByLabel('Page address').blur();
    await expect.poll(() => writes.at(-1)?.body?.pages?.find((p: any) => p.slug === 'our-work')?.prev_slug).toBe('gallery');
    // the label in the menu makes the menu custom
    await panel.getByLabel('Label in the menu').fill('Work');
    await panel.getByLabel('Label in the menu').blur();
    await expect.poll(() => navWrite(writes)?.nav?.find((n: any) => n.href === '/our-work/')?.label).toBe('Work');
    // a dropdown under About
    await panel.getByLabel('Show under').selectOption('/about/');
    await expect.poll(() => navWrite(writes).nav.find((n: any) => n.href === '/about/')?.children?.[0]?.href).toBe('/our-work/');
    await panel.getByRole('button', { name: 'Done' }).click();
    await expect(panel).toHaveCount(0);
    await expect(row(page, 'Work')).toHaveClass(/child/);
  });

  test('a built-in page can leave the menu; Home has no address to change', async ({ page }) => {
    const writes = await mount(page, '/presence.html#pages', withPages());
    await page.getByRole('button', { name: 'Settings for About' }).click();
    const panel = page.locator('#pageSettings');
    await expect(panel.getByLabel('Page address')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Delete page' })).toHaveCount(0);
    await panel.getByLabel('Show in the menu').uncheck();
    await expect.poll(() => navWrite(writes)).toBeTruthy();
    expect(hrefs(navWrite(writes).nav)).not.toContain('/about/');
    await panel.getByRole('button', { name: 'Done' }).click();
    await expect.poll(() => names(page, 'pagesUnlinked')).toContain('About');
    await page.getByRole('button', { name: 'Settings for Home' }).click();
    await expect(panel).toContainText('search headline and description on the Google tab');
    await expect(panel.getByLabel('Page address')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Duplicate page' })).toBeVisible();
  });

  test('a custom page’s Show in the menu keeps an automatic menu automatic', async ({ page }) => {
    const writes = await mount(page, '/presence.html#pages', withPages());
    await page.getByRole('button', { name: 'Settings for Landing' }).click();
    await page.locator('#pageSettings').getByLabel('Show in the menu').check();
    await expect.poll(() => writes.at(-1)?.body?.pages?.find((p: any) => p.slug === 'landing')).toBeTruthy();
    expect(writes.at(-1)?.body?.pages?.find((p: any) => p.slug === 'landing').hideNav).toBeUndefined();
    expect(navWrite(writes)).toBeUndefined();
    await expect(page.locator('#btnNavAuto')).toBeHidden();
  });

  test('Add a link: a bad link is refused in place, a bare domain is completed', async ({ page }) => {
    const writes = await mount(page, '/presence.html#pages', withPages());
    await page.locator('#btnPagesAddLink').click();
    const panel = page.locator('#linkSettings');
    // the panel puts the cursor in its first field 30 ms after opening; typing before then
    // lands there (seen on a tablet under load: the link went into the label)
    await expect(panel.getByLabel('Label in the menu')).toBeFocused();
    await panel.getByLabel('Label in the menu').fill('Order');
    await panel.getByLabel('Links to').fill('not a link');
    await panel.getByRole('button', { name: 'Add to the menu' }).click();
    await expect(panel.getByRole('alert')).toContainText('won’t work');
    expect(navWrite(writes)).toBeUndefined();
    await panel.getByLabel('Links to').fill('order.example.com/now');
    await panel.getByRole('button', { name: 'Add to the menu' }).click();
    await expect(panel).toHaveCount(0);
    expect(navWrite(writes).nav.at(-1)).toEqual({ label: 'Order', href: 'https://order.example.com/now' });
    await expect(row(page, 'Order').locator('.t span')).toHaveText('https://order.example.com/now');
    await expect(row(page, 'Order').getByRole('button', { name: /^Edit/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Settings for Order' }).click();
    await page.locator('#linkSettings').getByRole('button', { name: 'Remove from the menu' }).click();
    await expect.poll(() => hrefs(navWrite(writes).nav)).not.toContain('https://order.example.com/now');
    await expect(row(page, 'Order')).toHaveCount(0);
  });

  test('a saved custom menu is what shows, dropdowns included', async ({ page }) => {
    const nav = [{ label: 'Start', href: '/' }, { label: 'Our work', href: '/gallery/', children: [{ label: 'Say hello', href: '/contact/' }, { label: 'Booking', href: 'https://book.example.com' }] }];
    const writes = await mount(page, '/presence.html#pages', withPages({ nav }));
    await expect.poll(() => names(page, 'pagesList')).toEqual(['Start', 'Our work', 'Say hello', 'Booking']);
    await expect(row(page, 'Say hello')).toHaveClass(/child/);
    expect(await names(page, 'pagesUnlinked')).toEqual(expect.arrayContaining(['About', 'FAQ', 'Landing']));
    // a child row's arrow keys stay among its siblings
    await page.waitForLoadState('networkidle');
    await row(page, 'Say hello').locator('.pg-grab').focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => navWrite(writes)?.nav?.[1]?.children?.map((k: any) => k.label)).toEqual(['Booking', 'Say hello']);
    // Reset to automatic asks, then clears it
    await answerAsks(page);
    await page.locator('#btnNavAuto').click();
    await expect.poll(() => writes.at(-1)?.body?.nav).toEqual([]);
    await expect(page.locator('#btnNavAuto')).toBeHidden();
  });

  test('renaming a page keeps a custom menu pointing at it, and its label if that was the name', async ({ page }) => {
    const nav = [{ label: 'Home', href: '/' }, { label: 'Gallery', href: '/gallery/' }];
    const writes = await mount(page, '/presence.html#pages', withPages({ nav }));
    await page.getByRole('button', { name: 'Settings for Gallery' }).click();
    const panel = page.locator('#pageSettings');
    await panel.getByLabel('Page name').fill('Portfolio');
    await panel.getByLabel('Page name').blur();
    await expect.poll(() => navWrite(writes)?.nav?.[1]?.label).toBe('Portfolio');
    await panel.getByLabel('Page address').fill('portfolio');
    await panel.getByLabel('Page address').blur();
    await expect.poll(() => navWrite(writes)?.nav?.[1]?.href).toBe('/portfolio/');
  });

  test('deleting a page takes it off a custom menu, its dropdown staying; Undo puts both back', async ({ page }) => {
    const nav = [{ label: 'Home', href: '/' }, { label: 'Gallery', href: '/gallery/', children: [{ label: 'About', href: '/about/' }] }];
    const writes = await mount(page, '/presence.html#pages', withPages({ nav }));
    await answerAsks(page);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Settings for Gallery' }).click();
    await page.locator('#pageSettings').getByRole('button', { name: 'Delete page' }).click();
    await expect.poll(() => navWrite(writes)?.nav?.map((n: any) => n.href)).toEqual(['/', '/about/']);
    expect(navWrite(writes).pages.map((p: any) => p.slug)).toEqual(['landing']);
    await expect(row(page, 'Gallery')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).last().click();
    await expect.poll(() => navWrite(writes)?.nav?.map((n: any) => n.href)).toEqual(['/', '/gallery/']);
    await expect(row(page, 'Gallery')).toHaveCount(1);
  });

  test('changing the kind of business keeps a custom menu’s link to the offerings page alive', async ({ page }) => {
    const nav = [{ label: 'Home', href: '/' }, { label: 'Services', href: '/services/' }, { label: 'Book', href: 'https://book.example.com' }];
    const writes = await mount(page, '/presence.html#business', withPages({ nav, industry_key: 'generic' }));
    await page.waitForLoadState('networkidle');
    await page.locator('#f-industry').selectOption('restaurant');
    await expect.poll(() => navWrite(writes)?.nav).toEqual([{ label: 'Home', href: '/' }, { label: 'Menu', href: '/menu/' }, { label: 'Book', href: 'https://book.example.com' }]);
  });

  test('Search no longer repeats each page’s settings, so the two can’t disagree', async ({ page }) => {
    await mount(page, '/presence.html#search', withPages());
    await expect(page.locator('#searchCard')).toContainText('use its settings button on the Pages tab');
    await expect(page.locator('#searchCard details', { hasText: 'Fine-tune' })).toHaveCount(0);
    await page.locator('#searchCard a', { hasText: 'Pages tab' }).click();
    await expect(page.locator('#view-pages')).toBeVisible();
  });

  test('from Edit mode, a page’s gear and its ⋯ open its settings in the Pages card, and Edit mode stays', async ({ page }) => {
    await mount(page, '/presence.html#design', withPages());
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await page.locator('#dcPageSwitch').click();   // the floating studio, part three: the Pages card
    const card = page.locator('#pagesCard');
    await card.getByRole('button', { name: 'Settings for Gallery' }).click();
    await expect(card.locator('#pageSettings').getByRole('heading', { name: 'Gallery settings' })).toBeVisible();
    await card.getByRole('button', { name: 'All pages' }).click();
    await expect(card.locator('#pageSettings')).toHaveCount(0);
    await card.locator('.page-pill', { hasText: 'Gallery' }).locator('.pp-menu').click();
    await page.getByRole('button', { name: 'Page settings…' }).click();
    await expect(card.locator('#pageSettings').getByRole('heading', { name: 'Gallery settings' })).toBeVisible();
    await page.keyboard.press('Escape');   // back to the list first, then the card goes
    await expect(card.locator('#pcFind')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(page.locator('#view-pages')).toBeHidden();
  });
});

test.describe('the Search tab and its neighbours say what is true (item 95)', () => {
  test('the Search card names the Connect button and prints no schema word', async ({ page }) => {
    await mount(page, '/presence.html#search', { '/search/health': { data: { verification: { google: false }, schema: { type: 'LocalBusiness' }, seo_fields: { title: 'Set', description: 'Set' }, links: [] } } });
    const card = page.locator('#searchCard');
    await expect(card).toContainText('Google can read your site: the sitemap, each page’s details and your business listing are built in.');
    await expect(card).toContainText('To see how people find you on Google, connect Google Search Console with the button above.');
    await expect(card).not.toContainText('LocalBusiness');
    await expect(card).not.toContainText('code above');
  });
  test('a paused plan’s message reaches the owner without the page’s own tag', async ({ page }) => {
    await mount(page, '/presence.html');
    await page.route(/\/functions\/v1\/presence\/site(\?|$)/, (route) => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'paused', message: 'Your plan is paused. Your live site stays up.' }) }));
    await page.reload();
    await expect(page.locator('#gate')).toContainText('Paused for now');
    await expect(page.locator('#gate')).toContainText('Your plan is paused. Your live site stays up.');
    await expect(page.locator('#gate')).not.toContainText('[site]');
  });
  test('Draft with help names each field as the form does', async ({ page }) => {
    await mount(page, '/presence.html#business');
    const text = await page.evaluate(() => (window as any).payloadPreview({ identity: { seo_description: 'Hand-made pasta', seo_title: 'Marlow’s', business_name: 'Marlow’s Kitchen' } }));
    expect(text).toBe('Search description: Hand-made pasta\n\nSearch headline: Marlow’s\n\nBusiness name: Marlow’s Kitchen');
  });
});

test.describe('a section edited in its panel redraws at once (item 26)', () => {
  const setup = async (page: Page) => {
    const writes = await mount(page, '/presence.html#design');
    const frame = page.frameLocator('#designPreview');
    await frame.locator('#a h2').waitFor();
    await page.waitForLoadState('networkidle');
    const log: string[] = [];
    const asked: Array<{ index: number; blocks: any[] }> = [];
    await page.route('**/functions/v1/presence/preview/section', async (route: Route) => {
      const body = route.request().postDataJSON(); asked.push(body); log.push('section drawn');
      const b = body.blocks[body.index];
      const html = `<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="${body.index}" class="block"><h2 data-dds-field="title">${b.title}</h2></section>`;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { html } }) });
    });
    await page.route('**/functions/v1/presence/settings', async (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      log.push('save asked'); await new Promise((r) => setTimeout(r, 1200)); log.push('save answered'); return route.fallback();
    });
    await page.route('**/functions/v1/presence/preview?**', (route: Route) => { log.push('page drawn'); return route.fallback(); });
    return { writes, frame, log, asked };
  };

  test('the change shows on the canvas before its save answers, drawn from the list as it stands', async ({ page }) => {
    const { frame, log, asked, writes } = await setup(page);
    await page.evaluate(() => (window as any).eeEditBlock(0));
    const title = page.locator('#blocksCard input').first();
    await title.fill('A fresh heading');
    await title.blur();
    const edited = frame.locator('#main > section[data-dds-src="0"]');
    await expect(edited.locator('h2')).toHaveText('A fresh heading');
    expect(log).not.toContain('save answered');                       // shown before the save came back
    expect(asked.at(-1)!.index).toBe(0);
    expect(asked.at(-1)!.blocks).toHaveLength(2);                      // the whole page's list, so its tags come out right
    await expect(edited).toHaveAttribute('data-dc', '1');           // the new section is wired for editing
    await expect.poll(() => writes.filter((w) => w.path === '/settings' && w.method === 'PUT').length).toBe(1);
    await expect.poll(() => log.slice(log.indexOf('save answered')).includes('page drawn')).toBe(true);   // the save's own redraw still follows
  });

  // Item 82: the draw is a read sent by POST; counted as a write, it made an overlapping
  // changes read throw itself away and repeat, and cleared the "last edit by" line.
  test('a live draw isn’t counted as a save', async ({ page }) => {
    const { frame } = await setup(page);
    await page.evaluate(() => (window as any).eeEditBlock(0));
    const before = await page.evaluate('WRITES_ANSWERED');
    await page.evaluate("S.lastChange = { actor_kind: 'operator', created_at: new Date().toISOString() }");
    await page.locator('#blocksCard input').first().fill('A fresh heading');   // still in the field: no save yet
    await expect(frame.locator('#main > section[data-dds-src="0"] h2')).toHaveText('A fresh heading');
    expect(await page.evaluate('WRITES_ANSWERED')).toBe(before);
    expect(await page.evaluate('S.lastChange && S.lastChange.actor_kind')).toBe('operator');
  });
  test('typing shows on the canvas as you type, and the save still waits for the field to be left', async ({ page }) => {
    const { frame, writes } = await setup(page);
    await page.evaluate(() => (window as any).eeEditBlock(0));
    const title = page.locator('#blocksCard input').first();
    await title.click();
    await title.press('ControlOrMeta+a');
    await title.pressSequentially('Typed live', { delay: 30 });
    const edited = frame.locator('#main > section[data-dds-src="0"]');
    await expect(edited.locator('h2')).toHaveText('Typed live');           // while the field still has focus
    await expect(title).toBeFocused();                                      // nothing rebuilt the panel under the cursor
    // a real wait: while the field holds the focus the page keeps its 700 ms save timer going,
    // so the page never settles; this is past one full turn of it
    await page.waitForTimeout(900);
    expect(writes.filter((w) => w.path === '/settings' && w.method === 'PUT')).toHaveLength(0);
    await title.blur();
    await expect.poll(() => writes.filter((w) => w.path === '/settings' && w.method === 'PUT').length).toBe(1);
    expect(writes.filter((w) => w.path === '/settings' && w.method === 'PUT')[0].body.blocks[0].title).toBe('Typed live');
  });

  // Item 85: changed sections were found against the saved list, so leaving a field the live
  // drawing already showed asked for the same drawing again.
  test('leaving a field the canvas already shows asks for no second drawing (item 85)', async ({ page }) => {
    const { frame, asked } = await setup(page);
    await page.evaluate(() => (window as any).eeEditBlock(0));
    const title = page.locator('#blocksCard input').first();
    await title.click();
    await title.press('ControlOrMeta+a');
    await title.pressSequentially('Typed live', { delay: 30 });
    await expect(frame.locator('#main > section[data-dds-src="0"] h2')).toHaveText('Typed live');
    await page.waitForTimeout(400);   // the last keystroke's drawing is in
    const drawn = asked.length;
    await title.blur();
    await settled(page);   // the drawing's 200 ms and the save at 700 are done
    expect(asked.length).toBe(drawn);
  });
  // Each live drawing used to rebuild the whole Contents list and every add-section line.
  test('a live drawing leaves the Contents list and the add-section lines standing (item 85)', async ({ page }) => {
    const { frame } = await setup(page);
    await page.evaluate(() => (window as any).eeEditBlock(0));
    const firstRow = '#designTreeList .dc-tree-row.block';
    await page.evaluate((sel) => { (document.querySelector(sel) as any).__kept = true; }, firstRow);
    await frame.locator('.dc-ins').first().evaluate((n: any) => { n.__kept = true; });
    await page.locator('#blocksCard input').first().fill('A fresh heading');
    await expect(frame.locator('#main > section[data-dds-src="0"] h2')).toHaveText('A fresh heading');
    expect(await page.evaluate((sel) => !!(document.querySelector(sel) as any).__kept, firstRow)).toBe(true);
    expect(await frame.locator('.dc-ins').first().evaluate((n: any) => !!n.__kept)).toBe(true);
    // and that row still picks out the section drawn in its place
    await page.evaluate((sel) => (document.querySelector(sel + ' .dc-tree-main') as HTMLElement).click(), firstRow);
    await expect(frame.locator('#main > section[data-dds-src="0"]')).toHaveClass(/dc-hot/);
  });

  test('a section added or removed waits for the full redraw instead', async ({ page }) => {
    const { asked } = await setup(page);
    await page.evaluate(() => (window as any).dcDuplicate(0));
    await settled(page);
    expect(asked).toHaveLength(0);
  });
});

test.describe('one preview screen', () => {
  const OWN = { '/settings': { data: { pages: [{ slug: 'gallery', title: 'Gallery', blocks: [] }] } } };
  test('Edit mode’s Preview opens it on the page being edited, and Back returns to Edit', async ({ page }) => {
    await mount(page, '/presence.html#design', OWN);
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(page.locator('#dcModeSeg [data-dcmode="preview"]')).toHaveCount(0);
    await page.evaluate(() => (window as any).dcSwitchPage('gallery'));
    await expect(page.locator('#pagesBar .page-pill.on')).toContainText('Gallery');
    const asked = page.waitForRequest((r) => /\/preview\?/.test(r.url()) && /version=draft/.test(r.url()) && /gallery/.test(decodeURIComponent(r.url())));
    await page.evaluate(() => document.getElementById('dcBtnPreview')!.click());
    await asked;
    await expect(page.locator('#stage')).toBeVisible();
    // the shell is hidden in Edit mode, so nothing of the editor shows beside the preview
    expect(await page.locator('#stage').evaluate((n) => { const b = n.getBoundingClientRect(); return [b.left, b.right, b.bottom]; })).toEqual([0, page.viewportSize()!.width, page.viewportSize()!.height]);
    await page.locator('#btnStageClose').click();
    await expect(page.locator('#stage')).toBeHidden();
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
  });
  // item 100: Preview used to grow an Edit / up / down / Hide bar on hover, with a move engine of
  // its own, and a click on a section left Preview to edit it. It is a visitor's view now.
  test('it is a visitor’s view: no toolbar, nothing marked editable, a click stays in Preview (item 100)', async ({ page }) => {
    await mount(page, '/presence.html#preview', OWN);
    await expect(page.locator('#stage')).toBeVisible();
    const frame = page.frameLocator('#previewFrame');
    const sec = frame.locator('#main > section').first();
    await expect(sec).toBeVisible();   // the draft draws into the frame after the screen opens
    await pointAt(sec, { position: { x: 4, y: 4 } });   // a plain spot, never a link
    await page.waitForTimeout(300);
    await expect(frame.locator('#dds-ee-bar')).toHaveCount(0);
    await expect(frame.locator('[data-dds-ee], .dds-ee-on')).toHaveCount(0);
    expect(await sec.getAttribute('tabindex')).toBeNull();
    await sec.click({ position: { x: 4, y: 4 } });   // a plain spot, never a link
    await page.waitForTimeout(300);
    await expect(page.locator('#stage')).toBeVisible();
  });
  // Item 100 too: the loading line could finish loading after the page was written, and the
  // browser then dropped the page. A draft that came back quickly sat on "Loading your draft…"
  // for good, in about half the runs on tablets and phones. A frame left on an older write is
  // given the newest again.
  test('a frame left on an older write is given the newest again (item 100)', async ({ page }) => {
    await mount(page, '/presence.html#preview', OWN);
    const frame = page.frameLocator('#previewFrame');
    await expect(frame.locator('#main > section').first()).toBeVisible();
    const newest = (await page.evaluate('PV_FRAME.count')) as number;
    // as the browser left it: the frame on the loading line, the write before the page
    await page.evaluate((n) => new Promise<void>((done) => {
      const f = document.getElementById('previewFrame') as HTMLIFrameElement;
      f.addEventListener('load', () => done(), { once: true });
      // item 190: Preview's frame has no origin, so a write says which it is by message (frameWriter)
      f.srcdoc = `<div>Loading your draft…</div><script>parent.postMessage({ ddsProof: ${n - 1} }, "*")<\/script>`;
    }), newest);
    await expect(frame.locator('#main > section').first()).toBeVisible();
    await expect(frame.getByText('Loading your draft…')).toHaveCount(0);
    expect(await page.evaluate('PV_FRAME.count')).toBe(newest);   // the same page again, not a new read
  });
  test('it lists every page of the site, the owner’s own included, and has no template chooser', async ({ page }) => {
    await mount(page, '/presence.html#preview', OWN);
    await expect(page.locator('#stage')).toBeVisible();
    await expect(page.locator('#lookDrawer')).toHaveCount(0);
    await expect(page.locator('#lookSeg button')).toHaveCount(0);
    const pages = await page.locator('#pageWords button').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.page));
    expect(pages).toContain('/gallery/');
    expect(pages[0]).toBe('/');
  });
  test('past dates are for the studio; a client’s Edit bar has Edit and Comments', async ({ page }) => {
    await mount(page, '/presence.html#design');
    await expect(page.locator('#dcModeSeg [data-dcmode="comments"]')).toBeAttached();
    expect(await page.locator('#dcModeSeg [data-dcmode="timewarp"]').evaluate((n) => getComputedStyle(n).display)).toBe('none');
  });
  test('the studio keeps them', async ({ page }) => {
    const ctx = (API['/portal/context'] as any).data;
    await mount(page, '/presence.html#design', { '/portal/context': { data: { ...ctx, is_agency: true } } });
    await expect.poll(() => page.locator('#dcModeSeg [data-dcmode="timewarp"]').evaluate((n) => getComputedStyle(n).display)).not.toBe('none');
  });
});

test.describe('type into the welcome section and About on the canvas', () => {
  const WELCOME = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main">'
    + '<section class="hero" data-dds-core="hero"><h1 data-pr="identity.business_name">Marlow’s Kitchen</h1><p class="tagline" data-pr="identity.tagline">A sample line: what you do, in a few words</p><a class="btn" href="/menu/">See the menu</a></section>'
    + '<section class="block" data-dds-core="about"><h2>About us</h2><p data-pr="identity.description">Hello</p></section>'
    + '<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Your heading</h2></section></main></body></html>';
  const canvas = async (page: Page) => {
    const writes = await mount(page, '/presence.html#design', { __html: WELCOME });
    const frame = page.frameLocator('#designPreview');
    await frame.locator('h1[data-pr]').waitFor();
    await page.waitForLoadState('networkidle');
    return { writes, frame };
  };
  const identityWrites = (writes: Write[]) => writes.filter((w) => w.path === '/identity');

  test('double-click the business name, type, Enter: it saves to Business details, and Undo puts it back', async ({ page }) => {
    const { writes, frame } = await canvas(page);
    const h1 = frame.locator('h1[data-pr="identity.business_name"]');
    await h1.dblclick();
    await expect(h1).toHaveAttribute('contenteditable', /true|plaintext-only/);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Rosa’s Cafe');
    await page.keyboard.press('Enter');
    await expect(h1).not.toHaveAttribute('contenteditable', /.+/);
    await expect(h1).toHaveText('Rosa’s Cafe');
    await expect.poll(() => identityWrites(writes).at(-1)?.body).toEqual({ business_name: 'Rosa’s Cafe' });
    await expect(page.locator('#f-business_name')).toHaveValue('Rosa’s Cafe');
    await page.locator('#btnUndo').click();
    await expect.poll(() => identityWrites(writes).at(-1)?.body).toEqual({ business_name: 'Marlow’s Kitchen' });
  });

  // builder item 255: Escape used to throw the words away; now it keeps them and leaves the box
  test('Escape keeps the words and leaves the box, and they save', async ({ page }) => {
    const { writes, frame } = await canvas(page);
    const p = frame.locator('p[data-pr="identity.description"]');
    await p.dblclick();
    await page.keyboard.type(' and more');
    await page.keyboard.press('Escape');
    await expect(p).toHaveText('Hello and more');
    await expect(p).not.toHaveAttribute('contenteditable', /.+/);
    await expect.poll(() => identityWrites(writes).map((w) => w.body.description), { timeout: 6000 }).toContain('Hello and more');
  });

  test('a sample line is replaced by the first keystroke, and only real words are saved', async ({ page }) => {
    const { writes, frame } = await canvas(page);
    const tag = frame.locator('p[data-pr="identity.tagline"]');
    await tag.dblclick();
    await page.keyboard.type('Fresh pasta, made daily');
    await page.keyboard.press('Enter');
    await expect(tag).toHaveText('Fresh pasta, made daily');
    await expect.poll(() => identityWrites(writes).at(-1)?.body).toEqual({ tagline: 'Fresh pasta, made daily' });
  });

  test('a business keeps its name: clearing it changes nothing', async ({ page }) => {
    const { writes, frame } = await canvas(page);
    const h1 = frame.locator('h1[data-pr="identity.business_name"]');
    await h1.dblclick();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await expect(h1).toHaveText('Marlow’s Kitchen');
    await expect(page.getByText('Your business needs a name')).toBeVisible();
    await settled(page);
    expect(identityWrites(writes)).toHaveLength(0);
  });

  // builder item 968: a name wider than a phone is drawn in a span that shrinks with its heading. The words typed go into it,
  // so they stay on its line at its size; and a heading opened and left alone is still the one that was drawn.
  test('a long name drawn to fit: typing goes on in the same line, and left alone it stays as it was drawn', async ({ page }) => {
    const NAME = 'BurbankPipePros.example', head = fitHeadline(NAME, NAME);
    const writes = await mount(page, '/presence.html#design', { __html: WELCOME.replace(/<h1 [^>]*>[^<]*<\/h1>/, `<h1 data-pr="identity.business_name"${head.on}>${head.words}</h1>`) });
    const h1 = page.frameLocator('#designPreview').locator('h1[data-pr]'), fitted = h1.locator('span');
    await fitted.waitFor();
    await page.waitForLoadState('networkidle');
    const drawn = await h1.innerHTML();
    for (const leave of ['Escape', 'Enter']) {
      await h1.focus();
      await h1.press('Enter');
      await expect(h1).toHaveAttribute('contenteditable', /true|plaintext-only/);
      await page.keyboard.press(leave);
      await expect(h1).not.toHaveAttribute('contenteditable', /.+/);
      expect(await h1.innerHTML(), `left with ${leave}`).toBe(drawn);
    }
    await h1.focus();
    await h1.press('Enter');
    await page.keyboard.press('End');
    await page.keyboard.type(' LA');
    await expect(fitted).toHaveText(`${NAME} LA`);   // inside the span: beside it they stood on a line of their own, at the full size
    await page.keyboard.press('Enter');
    await expect(h1).toHaveText(`${NAME} LA`);
    await expect.poll(() => identityWrites(writes).map((w) => w.body)).toEqual([{ business_name: `${NAME} LA` }]);
  });

  test('the keyboard way: Tab to the words, Enter to type', async ({ page }) => {
    const { writes, frame } = await canvas(page);
    const p = frame.locator('p[data-pr="identity.description"]');
    await p.focus();
    await p.press('Enter');
    await expect(p).toHaveAttribute('contenteditable', /true|plaintext-only/);
    await page.keyboard.press('End');
    await page.keyboard.type(' there');
    await page.keyboard.press('Enter');
    await expect.poll(() => identityWrites(writes).at(-1)?.body).toEqual({ description: 'Hello there' });
  });

  // A slow server: each save of Business details takes most of a second to answer, and the
  // log says when it was asked, when it answered and when the page asked for a drawing.
  const slowDetails = async (page: Page) => {
    const log: string[] = [];
    await page.route('**/functions/v1/presence/identity', async (route: Route) => {
      log.push('save asked'); await new Promise((r) => setTimeout(r, 900)); log.push('save answered'); await route.fallback();
    });
    await page.route('**/functions/v1/presence/preview**', (route: Route) => { log.push('drawing'); return route.fallback(); });
    return log;
  };
  const drawnWhileSaving = (log: string[]) => {
    const from = log.lastIndexOf('save asked'), to = log.lastIndexOf('save answered');
    return log.slice(from, to < from ? undefined : to).filter((x) => x === 'drawing').length;
  };
  const leaveWarns = (page: Page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });

  test('a redraw asked for while typing waits, so it neither cuts the words off nor paints the old ones back', async ({ page }) => {
    const { writes, frame } = await canvas(page);
    const log = await slowDetails(page);
    const tag = frame.locator('p[data-pr="identity.tagline"]');
    await tag.dblclick();
    await page.keyboard.type('Fresh');
    await page.evaluate(() => (window as any).refreshDesignPreview());   // as when a panel's save lands mid-word
    await settled(page);
    await expect(tag).toHaveAttribute('contenteditable', /true|plaintext-only/);
    await page.keyboard.type(' pasta');
    await page.keyboard.press('Enter');
    await expect.poll(() => identityWrites(writes).at(-1)?.body).toEqual({ tagline: 'Fresh pasta' });
    await expect.poll(() => log.slice(log.lastIndexOf('save answered')).includes('drawing')).toBe(true);   // the held redraw comes after the save
    expect(drawnWhileSaving(log)).toBe(0);
  });

  test('Preview right after Enter waits for the words, so it shows them', async ({ page }) => {
    test.skip(isPhone(page), 'Edit mode’s Preview button is in the desktop bar');
    const { writes, frame } = await canvas(page);
    const log = await slowDetails(page);
    const tag = frame.locator('p[data-pr="identity.tagline"]');
    await tag.dblclick();
    await page.keyboard.type('Fresh pasta');
    await page.keyboard.press('Enter');
    await page.locator('#dcBtnPreview').click();
    await expect(page.locator('#stage')).toHaveClass(/\bon\b/);
    await expect.poll(() => log.slice(log.lastIndexOf('save answered')).includes('drawing')).toBe(true);
    expect(drawnWhileSaving(log)).toBe(0);
    expect(identityWrites(writes).at(-1)?.body).toEqual({ tagline: 'Fresh pasta' });
  });

  test('a second double-click before the save answers keeps the new words', async ({ page }) => {
    const { writes, frame } = await canvas(page);
    await slowDetails(page);
    const tag = frame.locator('p[data-pr="identity.tagline"]');
    await tag.dblclick();
    await page.keyboard.type('Fresh pasta');
    await page.keyboard.press('Enter');
    await tag.dblclick();   // the saved copy still says "no tagline"; the words on screen are real now
    await page.keyboard.type('X');
    await page.keyboard.press('Enter');
    await expect.poll(() => identityWrites(writes).length).toBe(2);
    const last = identityWrites(writes).at(-1)!.body.tagline as string;
    expect(last).not.toBe('X');
    expect(last.startsWith('Fresh')).toBe(true);
  });

  test('closing the tab warns while typed words are still on their way', async ({ page }) => {
    const { writes, frame } = await canvas(page);
    await slowDetails(page);
    expect(await leaveWarns(page)).toBe(false);
    const tag = frame.locator('p[data-pr="identity.tagline"]');
    await tag.dblclick();
    await page.keyboard.type('Fresh pasta');
    expect(await leaveWarns(page)).toBe(true);    // typed, not yet handed over
    await page.keyboard.press('Enter');
    expect(await leaveWarns(page)).toBe(true);    // on its way
    await expect.poll(() => identityWrites(writes).length).toBe(1);
    await expect.poll(() => leaveWarns(page)).toBe(false);
    // the same for Business details typed in its own form, inside the form's pause
    await page.evaluate(() => { const i = document.getElementById('f-service_area') as HTMLInputElement; i.value = 'Burbank'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(await leaveWarns(page)).toBe(true);
  });

  test('the rest of a built-in section still says where its words live', async ({ page }) => {
    const { writes, frame } = await canvas(page);
    await frame.locator('section[data-dds-core="about"] h2').dblclick();
    await expect(page.getByText('These words come from your')).toBeVisible();
    expect(identityWrites(writes)).toHaveLength(0);
  });
});

test.describe('Styles show on the page at once, and save behind', () => {
  // A slow server: a style save takes most of a second to answer. The log says when the
  // page asked for a drawing of the canvas.
  const styles = async (page: Page, api: Record<string, unknown> = {}, fail = false) => {
    const writes = await mount(page, '/presence.html#design', api);
    const frame = page.frameLocator('#designPreview');
    await frame.locator('#main > section').first().waitFor();
    await page.waitForLoadState('networkidle');
    const log: string[] = [];
    await page.route('**/functions/v1/presence/dev/customization', async (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      log.push('save asked'); await new Promise((r) => setTimeout(r, 900)); log.push('save answered');
      if (fail) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Nothing was lost — that just didn’t go through. Try once more.' }) });
      return route.fallback();
    });
    await page.route('**/functions/v1/presence/preview**', (route: Route) => { log.push('drawing'); return route.fallback(); });
    await page.locator('#btnSettingsOpen').click();
    await expect(page.locator('#designCard')).toBeVisible();
    // the Styles card has tabs (part two of the floating studio): a row is clicked on its own tab
    const pick = async (name: string, tab = 'colours') => { await page.locator(`#stylesSeg [data-stab="${tab}"]`).click(); await page.locator('#designCard').getByRole('button', { name, exact: true }).click(); };
    const cssVar = (name: string) => frame.locator('html').evaluate((h, n) => getComputedStyle(h).getPropertyValue(n).trim(), name);
    const saves = () => writes.filter((w) => w.path === '/dev/customization').map((w) => w.body.theme_tokens);
    return { writes, log, pick, cssVar, saves };
  };

  test('a colour shows on the canvas before its save answers, saves once, and the page isn’t redrawn', async ({ page }) => {
    const { log, pick, cssVar, saves } = await styles(page);
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/dev/customization', async (route: Route) => { if (route.request().method() === 'PUT') await held; return route.fallback(); });
    await pick('Evergreen');
    await expect.poll(() => cssVar('--accent')).toBe('#23635a');
    expect(log).not.toContain('save answered');                  // shown before the save came back: it waits at the door until now
    release();
    await expect.poll(saves).toEqual([{ accent: '#23635a', accent_dark: '#17453f', ink: '#1c2430', soft: '#5b6572' }]);
    await settled(page);                               // the redraw's own pause is over
    expect(log.filter((x) => x === 'drawing')).toHaveLength(0);
    expect(await cssVar('--accent-dark')).toBe('#17453f');        // the dashed name the templates read, as the server writes it
    await expect(page.locator('#designCard').getByRole('button', { name: 'Evergreen ✓' })).toBeVisible();
  });

  test('two quick picks keep both', async ({ page }) => {
    const { pick, cssVar, saves } = await styles(page);
    await pick('Evergreen');
    await pick('Understated mono', 'fonts');
    await expect.poll(() => cssVar('--font-display')).toContain('Courier New');
    expect(await cssVar('--accent')).toBe('#23635a');
    await expect.poll(() => saves().length).toBe(2);
    expect(saves()[1]).toMatchObject({ accent: '#23635a', font_display: "'Courier New', ui-monospace, monospace" });
  });

  test('a save that fails puts the page back as it was', async ({ page }) => {
    const { pick, cssVar } = await styles(page, {}, true);
    // the save fails only once the new colour has been seen: it stood for 0.9 s, which on a busy machine passed between two looks
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/dev/customization', async (route: Route) => { if (route.request().method() === 'PUT') await held; return route.fallback(); });
    await pick('Evergreen');
    await expect.poll(() => cssVar('--accent')).toBe('#23635a');
    release();
    await expect.poll(() => cssVar('--accent'), { timeout: 6000 }).toBe('#111111');   // the colour the site had
    await expect(page.locator('#designCard').getByRole('button', { name: 'Evergreen', exact: true })).toBeVisible();
  });

  test('Original clears the choice, so the template’s own colour shows again', async ({ page }) => {
    const { pick, cssVar, saves } = await styles(page);
    await pick('Evergreen');
    await expect.poll(saves).toHaveLength(1);
    await page.locator('#designCard .ins-swatches').getByRole('button', { name: 'Original', exact: true }).click();   // the Colors row's Original
    await expect.poll(() => cssVar('--accent')).toBe('');
    await expect.poll(() => saves().length).toBe(2);
    expect(saves()[1]).toEqual({});
  });

  test('More fonts: a family picked for headings loads on the canvas at once and saves as a style token', async ({ page }) => {
    const LIB = [
      { id: 'playfair-display', family: 'Playfair Display', css: 'Playfair Display', kind: 'serif', weights: [400, 700], fallback: 'Georgia, serif' },
      { id: 'inter', family: 'Inter', css: 'Inter', kind: 'sans', weights: [400, 700], fallback: 'system-ui, sans-serif' },
    ];
    const { pick, saves } = await styles(page, { '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false, font_library: LIB } } });
    await page.locator('#stylesSeg [data-stab="fonts"]').click();
    await page.locator('#designCard summary', { hasText: 'More fonts' }).click();
    const headings = page.locator('#designCard [aria-label="Headings font"]');
    const pf = headings.getByRole('button', { name: 'Playfair Display' });
    await expect(pf).toBeVisible();
    expect(await pf.evaluate((b) => getComputedStyle(b).fontFamily)).toContain('Playfair Display');   // each name in its own face
    await pf.click();
    const frame = page.frameLocator('#designPreview');
    await expect.poll(() => frame.locator('#presence-dev').evaluate((st) => st.textContent || '')).toContain("@font-face{font-family:'Playfair Display';src:url(/fonts/library/playfair-display-400.woff2)");
    const loaded = await frame.locator('html').evaluate(async () => (await document.fonts.load("700 32px 'Playfair Display'")).length);
    expect(loaded).toBeGreaterThan(0);                                   // the file is really there, and really a font
    await expect.poll(saves).toEqual([{ accent: '#111111', font_display: 'Playfair Display, Georgia, serif' }]);
    await expect(page.locator('#designCard [aria-label="Headings font"]').getByRole('button', { name: 'Playfair Display ✓' })).toBeVisible();   // still open after the card redraws
    await expect(page.locator('#designCard [aria-label="Body text font"]').getByRole('button', { name: 'Inter', exact: true })).toHaveAttribute('aria-pressed', 'false');
    void pick;
  });

  test('on Slate the colour choices are left out, and the panel says why', async ({ page }) => {
    await styles(page, { '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'slate', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen', description: 'Hello' }, location: { city: 'Burbank' } } } });
    await expect(page.locator('#designCard')).toContainText('keeps its own dark colours');
    await expect(page.locator('#designCard').getByRole('button', { name: 'Evergreen', exact: true })).toHaveCount(0);
    await page.locator('#stylesSeg [data-stab="fonts"]').click();
    await expect(page.locator('#designCard').getByRole('button', { name: 'Understated mono', exact: true })).toBeVisible();
  });
});

test.describe('the Styles panel sets type and corners in one place (item 94)', () => {
  // The brand kit offered "Headings & text" and "Corners" again, beside Colors and fonts' own
  // Type and Corners, and the two could disagree on which was ticked.
  const openStyles = async (page: Page, kit: unknown) => {
    const writes = await mount(page, '/presence.html#design', { '/dev/brand-kit': { data: { brand_kit: kit } } });
    await page.frameLocator('#designPreview').locator('#a h2').waitFor();
    await page.evaluate(() => (window as any).openSettingsPanel('styles'));
    await page.locator('#stylesSeg [data-stab="colours"]').click();   // the brand kit lives on the Colours tab
    await expect(page.locator('#brandKitCard')).toBeVisible();
    return writes;
  };
  const tab = (page: Page, name: string) => page.locator(`#stylesSeg [data-stab="${name}"]`).click();
  const kitPuts = (writes: Write[]) => writes.filter((w) => w.path === '/dev/brand-kit' && w.method === 'PUT').map((w) => w.body.brand_kit);
  test('the brand kit has no second Type or Corners, and builds with the ones set below', async ({ page }) => {
    const writes = await openStyles(page, null);
    const kit = page.locator('#brandKitCard'), colors = page.locator('#designCard');
    await expect(kit).not.toContainText('Headings & text');
    await expect(kit).not.toContainText('Corners');
    await expect(colors).toContainText('Type');
    await expect(colors).toContainText('Corners');
    await tab(page, 'looks');
    await colors.getByRole('button', { name: /^Round/ }).click();
    await expect(colors.getByRole('button', { name: /^Round/ })).toHaveText(/✓/);
    await tab(page, 'colours');
    await kit.getByRole('button', { name: 'Build & apply brand kit' }).click();
    await expect.poll(() => kitPuts(writes).map((k) => k.corner)).toEqual(['18px']);
  });
  test('re-applying a saved kit keeps the corners chosen since, instead of bringing back its own', async ({ page }) => {
    const writes = await openStyles(page, { primary: '#2f5d8a', corner: '2px' });
    await tab(page, 'looks');
    await page.locator('#designCard').getByRole('button', { name: /^Round/ }).click();
    await tab(page, 'colours');
    await page.locator('#brandKitCard').getByRole('button', { name: 'Apply my brand' }).click();
    await expect.poll(() => kitPuts(writes).map((k) => k.corner)).toEqual(['18px']);
    await expect.poll(() => writes.filter((w) => w.path === '/dev/brand-kit/apply').length).toBe(1);
  });
});

test.describe('Publish waits for what was just typed', () => {
  test('a section edit still saving when Publish is pressed lands before the review reads', async ({ page }) => {
    const writes = await mount(page, '/presence.html#design');
    const frame = page.frameLocator('#designPreview');
    await frame.locator('#a h2[data-dds-field="title"]').waitFor();
    await page.waitForLoadState('networkidle');
    const log: string[] = [];
    await page.route('**/functions/v1/presence/settings**', async (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      log.push('save asked'); await new Promise((r) => setTimeout(r, 900)); log.push('save answered'); await route.fallback();
    });
    await page.route('**/functions/v1/presence/changes**', (route: Route) => { log.push('review read'); return route.fallback(); });
    const h2 = frame.locator('#a h2[data-dds-field="title"]');
    await h2.dblclick();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Fresh heading');
    await page.keyboard.press('Enter');
    log.push('publish opened');
    await page.evaluate(() => { (window as any).openRitual(); });   // at once, inside the save's pause
    await expect(page.locator('#ritTitle')).not.toHaveText('One moment.');
    await expect.poll(() => log.includes('save answered')).toBe(true);
    const firstRead = log.indexOf('review read', log.indexOf('publish opened'));
    expect(firstRead).toBeGreaterThan(log.indexOf('save answered'));
    const saved = writes.filter((w) => w.path === '/settings' && w.body && Array.isArray(w.body.blocks));
    expect(saved.at(-1)!.body.blocks[0].title).toBe('Fresh heading');
  });
});

test.describe('Undo takes back a menu-category move', () => {
  test('move a category earlier, then Undo: the order goes back', async ({ page }) => {
    const writes = await mount(page, '/presence.html#offerings', { '/offerings': { data: [
      { id: 'o1', name: 'Soup', category: 'Starters', price_text: '$5', description: '', is_visible: true, sort_order: 0 },
      { id: 'o2', name: 'Steak', category: 'Mains', price_text: '$25', description: '', is_visible: true, sort_order: 1 },
    ] } });
    const orders = () => writes.filter((w) => w.path === '/settings' && w.body && 'category_order' in w.body).map((w) => w.body.category_order);
    await page.getByRole('button', { name: 'Move Mains earlier' }).click();
    await expect.poll(orders).toEqual([['Mains', 'Starters']]);
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(orders).toEqual([['Mains', 'Starters'], []]);   // the usual order, as before any move
  });
});

test.describe('a save that fails says so', () => {
  // Item 81: a failed Business-details save left "Saving…" in the top bar for good, other
  // failures said "Everything saved", and the closed switch stayed flipped after a failure.
  const failing = (page: Page, path: string) => page.route(`**/functions/v1/presence${path}`, (route: Route) => route.request().method() === 'PUT'
    ? route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'That didn’t save — nothing was changed. Please try again.' }) })
    : route.fallback());
  test('a business detail that fails to save says “Not saved · Try again”', async ({ page }) => {   // item 250: a button now
    await mount(page, '/presence.html#business');
    await failing(page, '/identity');
    await page.locator('#f-phone').fill('555-0199');
    await expect(page.locator('#topWhisper')).toHaveText('Not saved · Try again');
    await expect(page.locator('#topWhisper')).toHaveAttribute('role', 'button');
    await expect(page.locator('#topWhisper')).toHaveClass(/\bbad\b/);
  });
  test('the closed switch goes back to what’s saved when its save fails', async ({ page }) => {
    await mount(page, '/presence.html#business');
    await failing(page, '/location');
    const sw = page.locator('#closedSwitch');
    await expect(sw).not.toBeChecked();
    await sw.click();
    await expect(page.locator('#topWhisper')).toHaveText('Not saved · Try again');
    await expect(sw).not.toBeChecked();
    await expect(page.locator('#f-closednote')).toBeHidden();
  });
  test('a section field still being typed in says “Unsaved changes”, and the save says it saved', async ({ page }) => {
    await mount(page, '/presence.html#design');
    const frame = page.frameLocator('#designPreview');
    await pointAt(frame.locator('#a'));
    await pressButton(frame.locator('#dds-dc-bar button[aria-label="Edit this section"]'));
    const field = page.locator('#blocksCard input[type=text]').first();
    await field.click();
    await field.pressSequentially(' more');
    await expect(page.locator('#topWhisper')).toHaveText('Unsaved changes');
    await field.blur();
    await expect(page.locator('#topWhisper')).toHaveText(/Saved just now|Everything saved/);
  });
});

test.describe('Load the latest shows what was loaded', () => {
  // Item 80: the announcement bar and the Styles cards mount once and returned early on a
  // reload, so a restored or newer announcement and section order stayed hidden until a refresh.
  const LOADED = { blocks: BLOCKS, section_meta: META, pages: [], announcement_text: 'Open late Fridays', sections_order: ['hero', 'faqs', 'about', 'offerings', 'testimonials'] };
  const serveLoaded = (page: Page) => page.route('**/functions/v1/presence/settings', (route: Route) => route.request().method() === 'GET'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: LOADED }) })
    : route.fallback());
  test('the announcement and the home page’s section order show the loaded values, in their places', async ({ page }) => {
    // Edit mode, where the home page's section list lives (item 84 mounts it when Edit mode opens)
    await mount(page, '/presence.html#design', { '/settings': { data: { announcement_text: 'Closed July 4th' } } });
    await expect(page.locator('#ann-text')).toHaveValue('Closed July 4th');
    await expect.poll(() => page.locator('#sectionsCard > div > label').allTextContents()).toEqual(['Welcome', 'About', 'What you offer', 'Testimonials', 'Questions']);
    const placeBefore = await page.evaluate(() => [...document.getElementById('annCard')!.parentNode!.children].indexOf(document.getElementById('annCard')!));
    await serveLoaded(page);
    await page.evaluate(() => (window as any).loadLatest());
    await expect(page.locator('#ann-text')).toHaveValue('Open late Fridays');
    await expect.poll(() => page.locator('#sectionsCard > div > label').allTextContents()).toEqual(['Welcome', 'Questions', 'About', 'What you offer', 'Testimonials']);
    expect(await page.evaluate(() => [...document.getElementById('annCard')!.parentNode!.children].indexOf(document.getElementById('annCard')!))).toBe(placeBefore);
  });
  test('words being typed in the announcement aren’t replaced by a reload', async ({ page }) => {
    await mount(page, '/presence.html#updates', { '/settings': { data: { announcement_text: 'Closed July 4th' } } });
    await page.locator('#ann-text').fill('Closed July 4th and 5th');
    await serveLoaded(page);
    await page.evaluate(() => (window as any).loadLatest());
    await expect(page.locator('#ann-text')).toHaveValue('Closed July 4th and 5th');
    await expect(page.locator('#ann-text')).toBeFocused();
  });
});

test.describe('no drawing nobody asked for (item 85)', () => {
  const drawsAfter = async (page: Page, act: () => Promise<unknown>) => {
    await page.waitForLoadState('networkidle');
    const seen: string[] = [];
    const on = (r: any) => { const u = new URL(r.url()); if (/\/functions\/v1\/presence\/preview$/.test(u.pathname)) seen.push(u.search); };
    page.on('request', on);
    await act();
    await settled(page);                                   // the 350 ms the old redraw waited is over
    page.off('request', on);
    return seen;
  };
  test('Edit on a section opens its panel without drawing the whole page again', async ({ page }) => {
    await mount(page, '/presence.html#design');
    const frame = page.frameLocator('#designPreview');
    await frame.locator('#a h2').waitFor();
    const draws = await drawsAfter(page, async () => {
      await pointAt(frame.locator('#a'));
      await pressButton(frame.locator('#dds-dc-bar button[aria-label="Edit this section"]'));
    });
    expect(draws).toEqual([]);
    expect(await page.evaluate('BLOCKS_WORK[BLOCK_SOLO].type')).toBe('title');
  });
  test('Hide from the canvas draws the canvas once, and not the hidden Preview', async ({ page }) => {
    await mount(page, '/presence.html#design');
    const frame = page.frameLocator('#designPreview');
    await frame.locator('#a h2').waitFor();
    const previewBefore = await page.evaluate(() => (document.getElementById('previewFrame') as HTMLIFrameElement).srcdoc);
    const draws = await drawsAfter(page, async () => {
      await pointAt(frame.locator('#a'));
      await pressButton(frame.locator('#dds-dc-bar button[aria-label="More"]'));   // Hide waits behind the pill's More
      await pressButton(frame.locator('#dds-dc-more button[aria-label="Hide this section"]'));
    });
    expect(draws.length).toBeLessThanOrEqual(1);                        // the canvas's own redraw, no second one
    expect(await page.evaluate(() => (document.getElementById('previewFrame') as HTMLIFrameElement).srcdoc)).toBe(previewBefore);
  });
  test('Undo of a section move keeps the Styles cards where they were, without reading the colors again', async ({ page }) => {
    await mount(page, '/presence.html#design');
    const frame = page.frameLocator('#designPreview');
    await frame.locator('#a h2').waitFor();
    await page.evaluate(() => (window as any).openSettingsPanel('styles'));
    const place = () => page.evaluate(() => { const c = document.getElementById('sectionsCard')!; return [...c.parentNode!.children].indexOf(c); });
    const before = await place();
    const down = page.locator('#sectionsCard > div').filter({ hasText: 'About' }).locator('button').last();
    await down.click();
    await page.waitForLoadState('networkidle');
    const reads: string[] = [];
    page.on('request', (r) => { if (/\/dev\/customization$/.test(new URL(r.url()).pathname) && r.method() === 'GET') reads.push(r.url()); });
    await page.locator('#btnUndo').click();
    await page.waitForLoadState('networkidle');
    expect(await place()).toBe(before);
    expect(reads).toEqual([]);
  });
});

test.describe('the website editor reads what it shows, when it shows it (item 84)', () => {
  // Every GET to the server, by path, in the order asked.
  const readsOf = (page: Page) => {
    const reads: string[] = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (r.method() === 'GET' && u.pathname.includes('/functions/v1/presence')) reads.push(u.pathname.replace(/^.*\/functions\/v1\/presence/, ''));
    });
    return reads;
  };
  // What each tab reads for itself, which the Overview shows none of.
  const EXTRAS: Record<string, string[]> = {
    '#pages': ['/content-tree'],
    '#search': ['/website-health', '/foundations/domain', '/search/health'],
    '#versions': ['/website-timeline'],
    '#media': ['/knowledge/docs'],
    '#business': ['/monitor/connection'],
    '#design': ['/dev/customization', '/dev/brand-kit', '/site/templates', '/blocks/suggested'],
  };
  const go = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h; }, hash);

  test('the site’s picture, health and the changes count go out before the slow reads answer, and no tab’s extras are read', async ({ page }) => {
    await mount(page, '/presence.html');
    await page.waitForLoadState('networkidle');
    // Load again with the site's own record slow: nothing the Overview shows waits for it.
    let siteAnswered = false;
    const asked: string[] = [];
    await page.route(/\/functions\/v1\/presence\/site(\?|$)/, async (route: Route) => { await new Promise((r) => setTimeout(r, 800)); siteAnswered = true; return route.fallback(); });
    page.on('request', (r) => { if (!siteAnswered && r.url().includes('/functions/v1/presence')) asked.push(new URL(r.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '')); });
    const reads = readsOf(page);
    await page.reload();
    await expect(page.frameLocator('#siteFrame').locator('h1').first()).toHaveText('Marlow’s Kitchen');
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual(expect.arrayContaining(['/preview', '/health', '/changes']));
    for (const p of Object.values(EXTRAS).flat()) expect(reads, p).not.toContain(p);
    expect(reads.filter((p) => p === '/preview')).toHaveLength(1);
    // The shell read the account context on the first load and kept it for the visit:
    // this second load asks for it not at all, and the page takes the shell's copy.
    expect(reads.filter((p) => p === '/portal/context')).toHaveLength(0);
  });

  test('each tab reads its own extras the first time it opens, and not again', async ({ page }) => {
    const reads = readsOf(page);
    await mount(page, '/presence.html');
    await page.waitForLoadState('networkidle');
    for (const [hash, own] of Object.entries(EXTRAS)) {
      const before = reads.length;
      await go(page, hash);
      await expect.poll(() => own.filter((p) => !reads.slice(before).includes(p)), { message: hash }).toEqual([]);
    }
    // A second round of every tab. Not a wait for a quiet network: the tablet keeps a font
    // request open in Edit mode, so the network never goes quiet there. settled() counts only
    // the page's own timers and fetches.
    await settled(page);
    const before = reads.length;
    for (const hash of Object.keys(EXTRAS)) { await go(page, hash); await page.waitForTimeout(150); }
    await settled(page);
    for (const p of Object.values(EXTRAS).flat()) expect(reads.slice(before), p).not.toContain(p);
  });

  test('coming back to the Overview reads health again only after a save', async ({ page }) => {
    const reads = readsOf(page);
    const writes = await mount(page, '/presence.html');
    await page.waitForLoadState('networkidle');
    const healthReads = () => reads.filter((p) => p === '/health').length;
    expect(healthReads()).toBe(1);
    // A wait for a quiet network returns at once after the first load, so these wait for any
    // timer that would send a read, and the read itself (settled).
    await go(page, '#pages');
    await settled(page);
    await go(page, '#today');
    await settled(page);
    expect(healthReads()).toBe(1);   // nothing saved since, so nothing new to read
    await go(page, '#business');
    await page.locator('#f-business_name').fill('Marlow’s Bistro');
    await expect.poll(() => writes.filter((w) => w.path === '/identity').length).toBe(1);
    await go(page, '#today');
    await expect.poll(healthReads).toBe(2);
  });

  test('the template list and the style settings are each read once when Edit mode opens', async ({ page }) => {
    const reads = readsOf(page);
    await mount(page, '/presence.html#design');
    await page.frameLocator('#designPreview').locator('#a h2').waitFor();
    await page.waitForLoadState('networkidle');
    expect(reads.filter((p) => p === '/dev/customization')).toHaveLength(1);
    expect(reads.filter((p) => p === '/site/templates')).toHaveLength(1);
  });
});

test.describe('words typed in a section’s panel while its save lands are kept (item 77)', () => {
  // A list section's panel: one item field is finished (its save leaves 0.7 s later), the
  // next field is focused before that save comes back, and typed in after. The save's answer
  // used to replace the page's list with fresh copies while the panel, left alone because
  // someone was typing, kept writing into the old ones: nothing saved, the words were gone.
  const putsOf = (writes: Write[]) => writes.filter((w) => w.path === '/settings' && w.method === 'PUT' && w.body && Array.isArray(w.body.blocks));
  type Editor = { name: string; block: Record<string, unknown>; first: [string, number, string]; next: [string, number, string]; saved: (b: any) => unknown };
  const EDITORS: Editor[] = [
    { name: 'Team', block: { type: 'team', title: 'Our team', members: [{ name: 'Ana', role: 'Chef' }, { name: 'Ben' }] },
      first: ['Name', 0, 'Rosa'], next: ['Role (optional)', 0, 'Head chef'], saved: (b) => b.members[0] },
    { name: 'Accordion', block: { type: 'accordion', title: 'Questions', items: [{ summary: 'Parking?', body: 'Out back.' }, { summary: 'Dogs?', body: 'On the patio.' }] },
      first: ['Label (what people click to expand)', 0, 'Is there parking?'], next: ['The details inside…', 0, 'Free, behind the building.'], saved: (b) => b.items[0] },
    { name: 'Tabs', block: { type: 'tabs', title: 'Services', tabs: [{ label: 'Lunch', body: 'Noon to three.' }, { label: 'Dinner', body: 'Five to ten.' }] },
      first: ['Tab label (what people click)', 0, 'Brunch'], next: ['What’s inside this tab…', 0, 'Weekends, nine to two.'], saved: (b) => b.tabs[0] },
    { name: 'Carousel', block: { type: 'carousel', title: 'Slides', slides: [{ image_id: 'm1', caption: 'One' }, { image_id: 'm2', caption: 'Two' }] },
      first: ['Caption (optional)', 0, 'The front room'], next: ['Caption (optional)', 1, 'The patio'], saved: (b) => b.slides.map((x: any) => x.caption) },
    { name: 'Progress bars', block: { type: 'progress', title: 'How it’s going', items: [{ label: 'Design', percent: 50 }, { label: 'Build', percent: 20 }] },
      first: ['Label (e.g. Design, Capacity)', 0, 'Planning'], next: ['Label (e.g. Design, Capacity)', 1, 'Building'], saved: (b) => b.items.map((x: any) => x.label) },
    { name: 'Buttons', block: { type: 'buttons', title: 'Get in touch', buttons: [{ label: 'Call', url: 'tel:5550100', style: 'primary' }] },
      first: ['Button label (e.g. Get a quote)', 0, 'Book a table'], next: ['Where it goes (link)', 0, 'https://example.com/book'], saved: (b) => b.buttons[0] },
    { name: 'Columns', block: { type: 'columns', title: 'Why us', columns: [{ body: 'Fresh.' }, { body: 'Local.' }] },
      first: ['This column’s text…', 0, 'Fresh every morning.'], next: ['This column’s text…', 1, 'From farms nearby.'], saved: (b) => b.columns.map((x: any) => x.body) },
    { name: 'Feature cards', block: { type: 'cards', title: 'What we do', cards: [{ heading: 'Catering' }, { heading: 'Events' }] },
      first: ['Card title', 0, 'Private dining'], next: ['A line of text (optional)', 0, 'Up to twenty guests.'], saved: (b) => b.cards[0] },
    { name: 'Photo gallery', block: { type: 'gallery', title: 'Photos', image_ids: ['m1', 'm2'] },
      first: ['Caption (optional)', 0, 'The bar'], next: ['Caption (optional)', 1, 'The kitchen'], saved: (b) => b.captions },
    { name: 'Before & after', block: { type: 'before_after', title: 'Our work', items: [{ before_id: 'm1', after_id: 'm2' }, { before_id: 'm3', after_id: 'm4' }] },
      first: ['Caption (optional)', 0, 'The old counter'], next: ['Caption (optional)', 1, 'The new floor'], saved: (b) => b.items.map((x: any) => x.caption) },
  ];
  const EXPECT: Record<string, unknown> = {
    'Team': { name: 'Rosa', role: 'Head chef' },
    'Accordion': { summary: 'Is there parking?', body: 'Free, behind the building.' },
    'Tabs': { label: 'Brunch', body: 'Weekends, nine to two.' },
    'Carousel': ['The front room', 'The patio'],
    'Progress bars': ['Planning', 'Building'],
    'Buttons': { label: 'Book a table', url: 'https://example.com/book' },
    'Columns': ['Fresh every morning.', 'From farms nearby.'],
    'Feature cards': { heading: 'Private dining', text: 'Up to twenty guests.' },
    'Photo gallery': ['The bar', 'The kitchen'],
    'Before & after': ['The old counter', 'The new floor'],
  };
  for (const e of EDITORS) {
    test(`${e.name}: the next field’s words save after the first field’s save comes back`, async ({ page }) => {
      const type = String(e.block.type);
      const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section id="a" data-dds-sid="${type}" data-dds-key="block_${type}" data-dds-src="0" class="block"><h2 data-dds-field="title">${e.block.title}</h2></section></main></body></html>`;
      const writes = await mount(page, '/presence.html#design', { __html: html, '/settings': { data: { blocks: [e.block], section_meta: { blocks: [{ sid: type, key: `block_${type}`, src_index: 0 }], pages: {} } } } });
      await page.frameLocator('#designPreview').locator('#a h2').waitFor();
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => (window as any).eeEditBlock(0));
      // the panel opens with the caret in the section's heading
      await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value)).toBe(e.block.title);
      const card = page.locator('#blocksCard');
      const first = card.getByPlaceholder(e.first[0], { exact: true }).nth(e.first[1]);
      const next = card.getByPlaceholder(e.next[0], { exact: true }).nth(e.next[1]);
      await first.fill(e.first[2]);
      await next.focus();   // the first field is finished: its save leaves 0.7 s later
      await expect.poll(() => putsOf(writes).length).toBe(1);
      await page.waitForTimeout(300);   // and its answer lands while the next field has the caret
      await expect(next).toBeFocused();
      await next.fill(e.next[2]);
      await next.blur();
      await expect.poll(() => putsOf(writes).length, { timeout: 5000 }).toBe(2);
      expect(e.saved(putsOf(writes)[1].body.blocks[0])).toMatchObject(EXPECT[e.name] as object);
      await expect(page.locator('#dcWhisper')).not.toHaveText(/Unsaved|Not saved/);
    });
  }
  // The gallery's captions already wrote to the section as it stands; its remove button didn't.
  test('Photo gallery: a photo removed after a save comes back is removed', async ({ page }) => {
    const block = { type: 'gallery', title: 'Photos', image_ids: ['m1', 'm2'] };
    const html = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section id="a" data-dds-sid="gallery" data-dds-key="block_gallery" data-dds-src="0" class="block"><h2 data-dds-field="title">Photos</h2></section></main></body></html>';
    const writes = await mount(page, '/presence.html#design', { __html: html, '/settings': { data: { blocks: [block], section_meta: { blocks: [{ sid: 'gallery', key: 'block_gallery', src_index: 0 }], pages: {} } } } });
    await page.frameLocator('#designPreview').locator('#a h2').waitFor();
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => (window as any).eeEditBlock(0));
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value)).toBe('Photos');
    const caption = page.locator('#blocksCard').getByPlaceholder('Caption (optional)', { exact: true });
    await caption.nth(0).fill('The bar');
    await caption.nth(1).focus();
    await expect.poll(() => putsOf(writes).length).toBe(1);
    await page.waitForTimeout(300);
    await page.locator('#blocksCard').getByRole('button', { name: 'Remove this photo' }).nth(1).click();   // item 34: an icon, by its name
    await expect.poll(() => putsOf(writes).length, { timeout: 5000 }).toBe(2);
    expect(putsOf(writes)[1].body.blocks[0]).toMatchObject({ image_ids: ['m1'], captions: ['The bar'] });
  });
});

test.describe('the Add section menu can always be closed', () => {
  // Item 82: on a phone there is no Escape and no hover, and a tap on the canvas never
  // reached the page's own listener, so the menu stayed open over the canvas.
  test('it has a close button, and a tap on the canvas closes it', async ({ page }) => {
    await mount(page, '/presence.html#design');
    const frame = page.frameLocator('#designPreview');
    await frame.locator('#a h2').waitFor();
    const open = () => page.evaluate(() => (window as any).openInsertMenu(0, null, { left: 20, top: 200, bottom: 220, right: 300 }));
    const menu = page.locator('.blk-insertmenu');
    await open();
    await expect(menu).toBeVisible();
    await menu.getByRole('button', { name: 'Close' }).click();
    await expect(menu).toHaveCount(0);
    await open();
    await expect(menu).toBeVisible();
    await page.waitForTimeout(50);                                     // its outside-tap listeners go on after the opening tap
    await frame.locator('#b h2').dispatchEvent('pointerdown');
    await expect(menu).toHaveCount(0);
  });
});

test.describe('the section panel’s arrows keep the canvas pointing at the right section', () => {
  // Item 79: the panel's own up, down and Remove changed the list without shifting the
  // canvas's stamps, so until the redraw a canvas Edit opened the neighbour now at that index.
  test('after the panel moves a section down, Edit on the canvas opens the section it shows', async ({ page }) => {
    test.skip(isPhone(page), 'on a phone the section panel covers the canvas');
    await mount(page, '/presence.html#design');
    await page.route('**/functions/v1/presence/settings', async (route: Route) => {
      if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 2500));   // the canvas keeps the old order meanwhile
      return route.fallback();
    });
    const frame = page.frameLocator('#designPreview');
    const editOn = async (id: string) => {
      await pointAt(frame.locator('#b' === id ? '#a' : '#b'));
      await pointAt(frame.locator(id));
      await pressButton(frame.locator('#dds-dc-bar button[aria-label="Edit this section"]'));
    };
    await editOn('#a');
    expect(await page.evaluate('BLOCKS_WORK[BLOCK_SOLO].type')).toBe('title');
    await settled(page);                                  // Edit's own redraw (item 85) has landed
    await page.locator('#inspectorSeg [data-itab="layout"]').click();   // the inspector keeps the arrows on its Layout tab (part two)
    await page.locator('#blkSub-0').getByRole('button', { name: /^Move (this section )?down$/ }).click();   // item 34: an icon, by its name
    expect(await page.evaluate('BLOCKS_WORK.map((b) => b.type).join()')).toBe('richtext,title');
    await editOn('#a');                                   // the canvas still draws the title first
    expect(await page.evaluate('BLOCKS_WORK[BLOCK_SOLO].type')).toBe('title');
  });
});

test.describe('move the welcome section among the others', () => {
  const page_ = (movable: boolean) => '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main">'
    + '<section class="hero" data-dds-core="hero"' + (movable ? ' data-dds-movable' : '') + '><h1 data-pr="identity.business_name">Marlow’s Kitchen</h1></section>'
    + '<section class="block" data-dds-core="about"><h2>About us</h2><p data-pr="identity.description">Hello</p></section>'
    + '<section class="block alt" data-dds-core="offerings"><h2>Menu</h2></section>'
    + '<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Your heading</h2></section></main></body></html>';
  const canvas = async (page: Page, movable: boolean) => {
    const writes = await mount(page, '/presence.html#design', { __html: page_(movable) });
    const frame = page.frameLocator('#designPreview');
    await frame.locator('h1[data-pr]').waitFor();
    await expect(frame.locator('#dds-dc-bar')).toBeAttached();
    await page.waitForLoadState('networkidle');
    return { writes, frame };
  };
  const orders = (writes: Write[]) => writes.filter((w) => w.path === '/settings' && w.body && 'sections_order' in w.body).map((w) => w.body.sections_order);
  const barButton = (frame: ReturnType<Page['frameLocator']>, label: string) => frame.locator(`#dds-dc-bar button[aria-label="${label}"]`);

  test('the welcome section’s own toolbar moves it below About: one write, in the order the site reads', async ({ page }) => {
    const { writes, frame } = await canvas(page, true);
    await pointAt(frame.locator('section[data-dds-core="hero"]'));
    await expect(barButton(frame, 'Move this section up')).toHaveClass(/dc-off/);   // already at the top
    await pressButton(barButton(frame, 'Move this section down'));
    await expect.poll(() => orders(writes)).toEqual([['about', 'hero', 'offerings', 'testimonials', 'faqs']]);
    await page.locator('#btnUndo').click();
    await expect.poll(() => orders(writes).at(-1)).toEqual([]);   // back to the usual order on a site that had none saved
  });

  test('a built-in section moves past its visible neighbour, and the last one can’t go further down', async ({ page }) => {
    const { writes, frame } = await canvas(page, true);
    await pointAt(frame.locator('section[data-dds-core="about"]'));
    await frame.locator('body').evaluate((b) => b.setAttribute('data-e2e-old', ''));
    await pressButton(barButton(frame, 'Move this section down'));
    await expect.poll(() => orders(writes)).toEqual([['hero', 'offerings', 'about', 'testimonials', 'faqs']]);
    // the move draws the page again; a hover on the page about to go leaves no bar on the new one
    await expect(frame.locator('body[data-e2e-old]')).toHaveCount(0);
    await expect(frame.locator('#dds-dc-bar')).toBeAttached();
    await pointAt(frame.locator('section[data-dds-core="offerings"]'));
    await expect(barButton(frame, 'Move this section down')).toHaveClass(/dc-off/);   // added sections follow the built-in ones
  });

  test('on a template that keeps the welcome section on top, it has no arrows and nothing goes above it', async ({ page }) => {
    const { writes, frame } = await canvas(page, false);
    await pointAt(frame.locator('section[data-dds-core="hero"]'));
    await expect(frame.locator('#dds-dc-bar')).toHaveClass(/\bon\b/);
    await expect(barButton(frame, 'Move this section down')).toHaveCount(0);
    await pointAt(frame.locator('section[data-dds-core="about"]'));
    await expect(barButton(frame, 'Move this section up')).toHaveClass(/dc-off/);
    // the Styles list says the same
    const row = (name: string) => page.locator('#sectionsCard > div').filter({ hasText: name });
    await expect(row('Welcome').locator('button')).toHaveCount(2);
    await expect(row('Welcome').locator('button').first()).toBeDisabled();
    await expect(row('Welcome').locator('button').last()).toBeDisabled();
    await expect(row('About').locator('button').first()).toBeDisabled();
    await expect(row('About').locator('button').last()).toBeEnabled();
    expect(orders(writes)).toHaveLength(0);
  });

  test('the left list moves built-in sections too, and keeps the button in focus after the redraw', async ({ page }) => {
    const { writes } = await canvas(page, true);
    await page.evaluate(() => (window as any).openTrayPanel('contents'));   // the list's panel starts closed
    const row = page.locator('#designTreeList .dc-tree-row[data-core="about"]');
    if (!touchScreen()) await row.hover();   // a mouse brings the row's arrows; a finger sees them already
    await pressButton(row.locator('button[aria-label="Move down"]'));
    await expect.poll(() => orders(writes)).toEqual([['hero', 'offerings', 'about', 'testimonials', 'faqs']]);
    await expect(page.locator('#designTreeList .dc-tree-row[data-core="about"] button[aria-label="Move down"]')).toBeFocused();
  });

  // Item 79: each move is worked out when its save's turn comes, from the order the last one
  // left; worked out at the press, the second press wrote the first move again.
  // both presses land while the first save is still out
  const slowSaves = (page: Page) => page.route('**/functions/v1/presence/settings', async (route: Route) => {
    if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 500));
    return route.fallback();
  });
  test('two quick presses on a built-in section’s arrow make two moves', async ({ page }) => {
    const { writes, frame } = await canvas(page, true);
    await slowSaves(page);
    await pointAt(frame.locator('section[data-dds-core="hero"]'));
    const down = barButton(frame, 'Move this section down');
    await pressButton(down);
    await pressButton(down);
    await expect.poll(() => orders(writes)).toEqual([['about', 'hero', 'offerings', 'testimonials', 'faqs'], ['about', 'offerings', 'hero', 'testimonials', 'faqs']]);
  });
  test('two quick presses on the Styles list’s arrow make two moves too', async ({ page }) => {
    const { writes } = await canvas(page, true);
    await slowSaves(page);
    await page.evaluate(() => (window as any).openSettingsPanel('styles'));
    const down = page.locator('#sectionsCard > div').filter({ hasText: 'About' }).locator('button').last();
    await down.click();
    await down.click();
    await expect.poll(() => orders(writes)).toEqual([['hero', 'offerings', 'about', 'testimonials', 'faqs'], ['hero', 'offerings', 'testimonials', 'about', 'faqs']]);
  });
});

test.describe('the welcome list', () => {
  const SHOWN = { '/commerce/first-run': { data: { dismissed: false } } };   // the owner hasn't hidden it
  const status = (offline: string | null) => ({ draft: { unpublished_changes: 0 }, preview: { exists: false }, live: { published: true, last_published_at: '2026-10-30T15:00:00Z', offline_since: offline } });
  const PUBLISHED = { '/site': { data: { site: { ...ALL_SET['/site'].data.site }, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } } };

  test('it counts what the site already has, goes straight to each step, and a step ticks itself once done', async ({ page }) => {
    const writes = await mount(page, '/presence.html', { ...CHANGES(0), ...SHOWN });
    const line = page.locator('#ssTodo');
    await expect(line).toContainText('Set up your site · 2 of 8');   // the fixture's city and its one offering
    await line.click();
    const card = page.locator('#setupCard');
    await expect(card.locator('h2')).toHaveText('Set up your site');
    await expect(card.locator('.meta')).toHaveText('2 of 8 done');
    await expect(card.locator('.hb-progress')).toHaveAttribute('aria-valuenow', '2');
    await expect(card.locator('.hb-task.done')).toHaveCount(2);
    await expect(card.locator('[data-step="address"]')).toHaveClass(/\bdone\b/);
    await expect(card.locator('[data-step="offerings"]')).toContainText('Add your services');   // the business's own word
    await expect(card.locator('.hb-task.just')).toHaveCount(0);   // done before you looked: nothing to tick
    await card.locator('[data-step="details"]').click();
    await expect(page.locator('#todoPanel')).toBeHidden();
    await expect(page.locator('#view-business')).toBeVisible();
    await expect(page.locator('#f-phone')).toBeFocused();   // the name is there, so the way to reach you is what's missing
    await page.locator('#f-phone').fill('555-0100');
    await expect.poll(() => writes.some((w) => w.path === '/identity' && w.body && w.body.phone === '555-0100')).toBe(true);
    await expect(line).toContainText('3 of 8');
    await page.evaluate(() => (window as any).go('today'));
    await line.click();
    await expect(card.locator('.meta')).toHaveText('3 of 8 done');
    await expect(card.locator('[data-step="details"]')).toHaveClass(/\bdone\b/);
    await expect(card.locator('[data-step="details"]')).toHaveClass(/\bjust\b/);   // done since you last looked: it ticks in front of you
  });

  test('a site never published is Private, with one Publish button', async ({ page }) => {
    await mount(page, '/presence.html', { ...CHANGES(0), ...SHOWN });
    await page.locator('#ssTodo').click();
    await expect(page.locator('#todoPanel .dc-panel-t')).toHaveText('Your site');
    await expect(page.locator('#siteStatusBadge')).toHaveText('Private');
    await expect(page.locator('#siteStatusCard')).toContainText('Only you can see it');
    await expect(page.locator('#siteStatusBtn')).toHaveText('Publish');
    await page.locator('#siteStatusBtn').click();
    await expect(page.locator('#ritualWrap')).toHaveClass(/\bon\b/);
  });

  test('a live site is Public, shows its address, and can be taken offline', async ({ page }) => {
    const writes = await mount(page, '/presence.html', { ...CHANGES(0), ...SHOWN, ...PUBLISHED });
    await page.route('**/functions/v1/presence/preview/status', (r) => r.fulfill({ json: { data: status(null) } }));
    await page.locator('#ssTodo').click();
    await expect(page.locator('#siteStatusBadge')).toHaveText('Public');
    await expect(page.locator('#siteStatusCard a')).toHaveText('marlows.example');
    await expect(page.locator('#siteStatusCard a')).toHaveAttribute('href', 'https://marlows.example');
    await expect(page.locator('#setupCard [data-step="publish"]')).toHaveClass(/\bdone\b/);
    await answerAsks(page);
    await page.locator('#siteStatusBtn').click();
    await expect.poll(() => writes.some((w) => w.method === 'POST' && w.path === '/site/offline')).toBe(true);
  });

  test('a site taken offline says so and brings itself back with one button', async ({ page }) => {
    const writes = await mount(page, '/presence.html', { ...CHANGES(0), ...SHOWN, ...PUBLISHED });
    let off: string | null = '2026-11-01T10:00:00Z';
    await page.route('**/functions/v1/presence/preview/status', (r) => r.fulfill({ json: { data: status(off) } }));
    await page.locator('#ssTodo').click();
    await expect(page.locator('#siteStatusBadge')).toHaveText('Offline');
    await expect(page.locator('#siteStatusCard a')).toHaveCount(0);
    off = null;
    await page.getByRole('button', { name: 'Bring back online' }).click();
    await expect.poll(() => writes.some((w) => w.method === 'POST' && w.path === '/site/online')).toBe(true);
    await expect(page.locator('#siteStatusBadge')).toHaveText('Public');
  });

  test('the owner can hide it, and it stays hidden', async ({ page }) => {
    const writes = await mount(page, '/presence.html', { ...CHANGES(0), ...SHOWN });
    await page.locator('#ssTodo').click();
    await page.getByRole('button', { name: 'Hide this list' }).click();
    await expect(page.locator('#setupCard')).toBeHidden();
    await expect(page.locator('#ssTodo')).toBeHidden();
    await expect.poll(() => writes.some((w) => w.method === 'POST' && w.path === '/commerce/first-run/dismiss')).toBe(true);
  });

  // builder item 677 (F388): the list went whether or not hiding it had saved, and was back next time with no word
  test('hiding it when that couldn’t be saved: the list comes back and says so', async ({ page }) => {
    await mount(page, '/presence.html', { ...CHANGES(0), ...SHOWN });
    let refuse = true;
    await page.route('**/functions/v1/presence/commerce/first-run/dismiss', (r) => refuse
      ? r.fulfill({ status: 502, json: { error: 'write_failed', message: 'That didn’t save, so the list is still here. Try again in a moment.' } })
      : r.fulfill({ json: { data: { dismissed: true } } }));
    await page.locator('#ssTodo').click();
    await page.getByRole('button', { name: 'Hide this list' }).click();
    await expect(page.getByText('That didn’t save, so the list is still here.')).toBeVisible();
    await expect(page.locator('#setupCard')).toBeVisible();
    refuse = false;
    await page.getByRole('button', { name: 'Hide this list' }).click();
    await expect(page.locator('#setupCard')).toBeHidden();
    await settled(page);   // saved this time, so it stays away
    await expect(page.locator('#setupCard')).toBeHidden();
  });

  test('hidden before, no list', async ({ page }) => {
    await mount(page, '/presence.html', { ...CHANGES(0), '/commerce/first-run': { data: { dismissed: true } } });
    await expect(page.frameLocator('#siteFrame').locator('h1').first()).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page.locator('#ssTodo')).toBeHidden();
  });

  test('the studio’s own site is a practice site: no list', async ({ page }) => {
    await mount(page, '/presence.html', { ...CHANGES(0), ...SHOWN, '/portal/context': { data: { ...(API['/portal/context'] as any).data, is_agency: true } } });
    await expect(page.frameLocator('#siteFrame').locator('h1').first()).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page.locator('#ssTodo')).toBeHidden();
  });
});

test.describe('one name per thing (item 92)', () => {
  test('Find anything names each place as the menu does, and Edit mode as its button does', async ({ page }) => {
    test.skip(isPhone(page), 'a phone has no Find anything box');
    await mount(page, '/presence.html#business');
    const input = page.locator('#findInput');
    const titles = async (q: string) => {
      await input.fill(q);
      await expect(page.locator('#findResults')).toBeVisible();
      return (await page.locator('#findResults .findhit .ft').allTextContents()).map((s) => s.trim());
    };
    expect(await titles('business')).toContain('Business details');
    expect(await titles('edit')).toContain('Edit site');
    expect(await titles('versions')).toContain('Versions');
    expect(await titles('files')).toContain('Files');
    const seen = [...await titles('s'), ...await titles('e'), ...await titles('d')];
    expect(seen).not.toContain('Business & settings');
    expect(seen).not.toContain('Design');
    await input.fill('edit');
    await page.locator('#findResults .findhit', { hasText: 'Edit site' }).click();
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
  });
  test('Edit mode’s past-versions button says Versions', async ({ page }) => {
    await mount(page, '/presence.html#design');
    await expect(page.locator('#dcModeSeg [data-dcmode="timewarp"]')).toHaveText('Versions');
  });
});

test.describe('the offerings editor speaks the business’s own words (item 93)', () => {
  // A plumber on the Services tab saw "Burrata & Peaches …… $16", "Add the first dish" filed
  // under "Mains", "3 dishes", a "Dish" field and "On the draft menu".
  test('a plumber sees services, never dishes', async ({ page }) => {
    const writes = await mount(page, '/presence.html#offerings', { '/settings': { data: { industry_key: 'plumber' } }, '/offerings': { data: [] } });
    const view = page.locator('#view-offerings');
    await expect(view.locator('h1.doc')).toHaveText('Services');
    await expect(view.locator('.estate')).toContainText('Repair visit');
    await expect(view.locator('.estate')).toContainText('Your services are waiting for the first one.');
    await view.getByRole('button', { name: 'Add the first service' }).click();
    const ed = view.locator('.editor.adding');
    await expect(ed.locator('label').first()).toHaveText('Service');
    await expect(ed.locator('[data-k="price_text"]')).toHaveAttribute('placeholder', 'From $95');
    await ed.locator('[data-k="name"]').fill('Drain cleaning');
    await ed.getByRole('button', { name: 'Add this service' }).click();
    await expect.poll(() => writes.filter((w) => w.path === '/offerings' && w.method === 'POST').map((w) => w.body)).toEqual([{ name: 'Drain cleaning', category: 'Services', price_text: '', sort_order: 0 }]);   // builder item 740: the first in order
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Added to your draft' }).first()).toBeVisible();
    await expect(view.locator('.menuhead .mv').first()).toHaveText('1 service');
    await expect(view).not.toContainText(/dish|Burrata|Mains/);
  });
  test('a restaurant keeps its menu words', async ({ page }) => {
    await mount(page, '/presence.html#offerings', { '/settings': { data: { industry_key: 'restaurant' } }, '/offerings': { data: [] } });
    const view = page.locator('#view-offerings');
    await expect(view.locator('.estate')).toContainText('Burrata & Peaches');
    await view.getByRole('button', { name: 'Add the first dish' }).click();
    await expect(view.locator('.editor.adding label').first()).toHaveText('Dish');
  });
  // builder item 1192: the box had 30 kinds where + New site offers 54, so a bakery's stood empty
  test('the kind picked in + New site is the one shown, from the same list', async ({ page }) => {
    const writes = await mount(page, '/presence.html#business', { '/settings': { data: { industry_key: 'bakery' } }, 'PUT /settings': { data: { industry_key: 'florist' } } });
    const box = page.locator('#f-industry');
    await expect(box).toHaveValue('bakery');
    await expect(box.locator('option:checked')).toHaveText('Bakery');
    await expect(box.locator('option')).toHaveCount(galleryIndustryKeys().length);
    await expect(box.locator('optgroup')).toHaveCount(BUSINESS_KINDS.length);
    await box.selectOption({ label: 'Florist' });
    await expect.poll(() => writes.filter((w) => w.path === '/settings').map((w) => w.body)).toEqual([{ industry_key: 'florist' }]);
    await expect(box).toHaveValue('florist');
  });
  test('a kind no list has is shown by its own name, never as an empty box', async ({ page }) => {
    await mount(page, '/presence.html#business', { '/settings': { data: { industry_key: 'dog_walking' } } });
    await expect(page.locator('#f-industry option:checked')).toHaveText('Dog walking');
  });
  test('when the settings can’t be read, the box says so instead of naming a kind, and can’t be changed', async ({ page }) => {
    await mount(page, '/presence.html#business');
    await page.route((u) => /\/functions\/v1\/presence\/settings$/.test(u.pathname), (route) => (route.request().method() === 'GET' ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"read_failed"}' }) : route.fallback()));
    await page.reload();
    const box = page.locator('#f-industry');
    await expect(box).toBeDisabled();
    await expect(box.locator('option:checked')).toHaveText('Not loaded');
    await expect(page.locator('#industryHint')).toHaveText('This couldn’t be read just now, so it can’t be changed here. Reload the page to change it.');
  });
  test('a site with no kind picked yet is asked which is closest, and the words follow the answer', async ({ page }) => {
    await mount(page, '/presence.html#business', { '/settings': { data: { industry_key: 'generic' } } });
    const hint = page.locator('#industryHint');
    await expect(hint).toContainText('Which is closest?');
    await page.locator('#f-industry').selectOption('fitness');
    await expect(hint).not.toContainText('Which is closest?');
    await expect(page.locator('#view-offerings h1.doc')).toHaveText('Classes');
    await expect(page.locator('#view-offerings .menuhead .mv').first()).toHaveText('1 class');
  });
});
