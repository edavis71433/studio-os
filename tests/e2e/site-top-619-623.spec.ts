import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { mountCanvas, SETTINGS } from './helpers/editor';
import { SEARCH_CSS, SEARCH_ROW_CSS } from '../../supabase/functions/presence/lib/search_css';
import { SHELL_CSS, SHELL_CRITICAL } from '../../supabase/functions/presence/lib/site_shell';

// Builder items 619, 620, 621 and 623, gaps the studio's own site found on Studio OS (Dec 6 2026).
// The pages these draw are tests/presence/site_top_619_623_test.mjs's; here the browser's half:
// the header measured in a real browser (621), and the editor's controls for the rest.
const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

// ═══ 621: the header keeps to one row on a computer ═══
// A header built like the row templates' (their own rules are measured per template in the pure suite's notes)
const ROW_CSS = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}.wrap{max-width:1080px;margin:0 auto;padding:0 24px}header.site{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;z-index:20}.nav{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-top:15px;padding-bottom:15px;flex-wrap:wrap}.brand{font-weight:800;font-size:1.2rem;text-decoration:none;color:#123}nav.primary ul{display:flex;gap:4px;list-style:none;margin:0;padding:0;flex-wrap:wrap}nav.primary a{display:inline-block;padding:9px 14px;text-decoration:none;color:#333;font-weight:600}`;
const header = (labels: string[]) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${SHELL_CRITICAL}</style><style>${ROW_CSS}${SHELL_CSS}${SEARCH_CSS}${SEARCH_ROW_CSS}</style></head><body>
<header class="site"><div class="wrap nav"><a class="brand" href="/zz-top/"><span class="brand-name">Davis Digital Studio</span></a><div class="site-menu" id="site-menu"><nav class="primary" aria-label="Main"><ul>${labels.map((l) => `<li><a href="/zz-top/${l.toLowerCase().replace(/ /g, '-')}/">${l}</a></li>`).join('')}</ul></nav><form class="sitesearch" role="search" action="/search/" method="get"><span class="ss-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16"><circle cx="11" cy="11" r="7"/></svg></span><input type="search" name="q" aria-label="Search this site" placeholder="Search" autocomplete="off" maxlength="120"></form></div></div></header>
<main id="main"><h1 style="margin:40px 24px">Small business web design</h1></main></body></html>`;
async function drawHeader(page: Page, labels: string[], width = 1024) {
  await page.setViewportSize({ width, height: 700 });
  await page.route('**/zz-top/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: header(labels) }));
  await page.goto('/zz-top/');
}
const box = (page: Page, sel: string) => page.locator(sel).evaluate((n) => { const r = n.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) }; });
const LONG = ['Home', 'Services', 'Results', 'Pricing', 'Free Tools', 'About', 'Contact'];   // the studio's own seven

test.describe('Builder item 621: the header keeps to one row on a computer', () => {
  test('with a long menu the box gives up room before it gives up the row, keeping its word while it fits', async ({ page }) => {
    await drawHeader(page, LONG, 1024);
    const s = await box(page, 'header.site .sitesearch'), n = await box(page, 'header.site nav.primary');
    expect(s.top).toBeLessThan(n.bottom);                       // the same row as the menu, not under it
    expect(s.width).toBeLessThan(200);
    await expect(page.locator('header.site .sitesearch input')).toHaveCSS('opacity', '1');
  });

  test('with less room it is the magnifier alone, and opens over the menu to type in', async ({ page }) => {
    await drawHeader(page, LONG, 1024);
    // how much room the row has depends on the machine's fonts: narrow the window until the box
    // folds to its magnifier, checking at every width that it never leaves the menu's row
    const input = page.locator('header.site .sitesearch input');
    let folded = 0;
    for (let w = 1024; w >= 740 && !folded; w -= 8) {
      await page.setViewportSize({ width: w, height: 700 });
      const s = await box(page, 'header.site .sitesearch'), n = await box(page, 'header.site nav.primary');
      if (s.top >= n.bottom) break;                              // under the menu: no room left even for the button
      if (await input.evaluate((i) => getComputedStyle(i).opacity) === '0') folded = w;
    }
    expect(folded).toBeGreaterThan(0);                          // it folds before it ever drops to a row of its own
    expect((await box(page, 'header.site .sitesearch')).width).toBeLessThan(110);
    const before = (await box(page, 'header.site')).bottom;
    await input.focus();
    await page.keyboard.type('pricing');
    const open = await box(page, 'header.site .sitesearch input');
    expect(open.width).toBeGreaterThan(200);                    // the box opens wide enough to type in
    await expect(input).toHaveCSS('opacity', '1');
    await expect(input).toHaveValue('pricing');
    expect((await box(page, 'header.site')).bottom).toBe(before);   // over the menu: the header doesn't grow
  });

  test('a short menu keeps the search box as it was, with its word', async ({ page }) => {
    await drawHeader(page, ['Home', 'Services', 'About', 'Contact']);
    const s = await box(page, 'header.site .sitesearch'), n = await box(page, 'header.site nav.primary');
    expect(s.top).toBeLessThan(n.bottom);
    expect(s.width).toBe(200);
    await expect(page.locator('header.site .sitesearch input')).toHaveCSS('opacity', '1');
  });
});

// ═══ 620: Open now at the top of Home, or the hours kept to the footer (Styles, the Looks tab) ═══
const HOURS = [{ day: 'mon', closed: false, intervals: [{ open: '08:00', close: '20:00' }] }, { day: 'tue', closed: false, intervals: [{ open: '08:00', close: '20:00' }] }];
async function styles(page: Page, hours: unknown[], tokens: Record<string, string> = {}) {
  const writes: Array<Record<string, string>> = [];
  let saved = { ...tokens };
  await mountCanvas(page, {
    settings: { ...SETTINGS, hero_layout: 'panel' },
    beforeGoto: async (p) => {
      await p.route('**/functions/v1/presence/site**', (route: Route) => {
        if (new URL(route.request().url()).pathname !== '/functions/v1/presence/site' || route.request().method() !== 'GET') return route.fallback();
        return route.fulfill(json({ data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'harbor', template_version: 1 }, identity: { business_name: 'Copper Line' }, location: { city: 'Burbank', hours, timezone: 'America/Los_Angeles' } } }));
      });
      await p.route('**/functions/v1/presence/dev/customization', (route: Route) => {
        if (route.request().method() === 'PUT') { saved = route.request().postDataJSON().theme_tokens || {}; writes.push(saved); }
        return route.fulfill(json({ data: { theme_tokens: saved, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } }));
      });
    },
  });
  await page.evaluate(() => (window as unknown as { openSettingsPanel: (k: string) => void }).openSettingsPanel('styles'));
  await page.locator('#stylesSeg [data-stab="looks"]').click();
  return { writes, row: page.locator('#designCard #heroOpenNow') };
}

test.describe('Builder item 620: Open now at the top of Home, or the hours in the footer', () => {
  test('a site with hours chooses; the choice is saved as the style setting and said in a line', async ({ page }) => {
    const { writes, row } = await styles(page, HOURS);
    await expect(row.getByRole('button')).toHaveText(['“Open now” line ✓', 'Footer and Contact only']);
    await expect(page.locator('#designCard #heroOpenNowSays')).toContainText('Open now');
    await row.getByRole('button', { name: 'Footer and Contact only', exact: true }).click();
    await expect.poll(() => writes.at(-1)).toEqual({ open_now: 'off' });
    await expect(page.getByText('Your hours show in the footer and on Contact. Publish to see it live.')).toBeVisible();
    await page.locator('#stylesSeg [data-stab="looks"]').click();
    await expect(page.locator('#designCard #heroOpenNowSays')).toContainText('Your hours show in the footer and on your Contact page.');
    await page.locator('#designCard #heroOpenNow').getByRole('button', { name: '“Open now” line', exact: true }).click();
    await expect.poll(() => writes.at(-1)).toEqual({});
  });

  test('a site without hours has nothing to choose', async ({ page }) => {
    const { row } = await styles(page, []);
    await expect(page.locator('#designCard #heroSide')).toBeAttached();   // the card is drawn
    await expect(row).toHaveCount(0);
  });
});

// ═══ 619: a second line at the top of Home, and the booking button's own words (Business details) ═══
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'harbor', template_version: 1 };
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, scope: null, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const BASE_FIELDS = ['business_name', 'tagline', 'description', 'phone', 'email', 'story', 'service_area', 'booking_url', 'ordering_url', 'social', 'seo_title', 'seo_description', 'short_description', 'emergency_line'];
async function business(page: Page, identity: Record<string, unknown>, fields: string[]) {
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity, identity_fields: fields, location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] },
    '/health': { data: {} }, '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/settings': { data: { industry_key: 'marketing' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] },
    '/page-locks': { data: { ids: [], ready: true } }, '/brand/profile': { data: null }, '/portal/context': ctx,
  } });
  const saves: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : {};
    if (path === '/identity') saves.push(body);
    return route.fulfill(json({ data: path === '/identity' ? { ...identity, ...body } : body }));
  });
  await page.goto('/presence.html#business');
  await expect(page.locator('#f-business_name')).toHaveValue('Davis Digital Studio');
  return { saves };
}

test.describe('Builder item 619: a second line, and the button’s own words', () => {
  test('both boxes load what was saved, say where they show, and save what is typed', async ({ page }) => {
    const { saves } = await business(page, { business_name: 'Davis Digital Studio', booking_url: 'https://book.example/call', opening_more: 'Websites that load fast and bring in calls.', booking_label: '' }, [...BASE_FIELDS, 'opening_more', 'booking_label']);
    await expect(page.locator('#f-opening_more')).toHaveValue('Websites that load fast and bring in calls.');
    await expect(page.locator('[data-shows="opening_more"]')).toContainText('at the top of your home page');
    await expect(page.locator('[data-shows="booking_label"]')).toContainText('Leave it empty and the button says');
    await page.locator('#f-booking_label').fill('Book a free call');
    await expect.poll(() => saves.find((s) => 'booking_label' in s)).toEqual({ booking_label: 'Book a free call' });
  });

  test('before the database has them, both boxes can be read but not typed in', async ({ page }) => {
    await business(page, { business_name: 'Davis Digital Studio' }, BASE_FIELDS);
    for (const id of ['#f-opening_more', '#f-booking_label']) await expect(page.locator(id)).toHaveAttribute('readonly', '');
    await expect(page.locator('[data-shows="booking_label"]')).toContainText('couldn’t be read just now');
  });
});

// ═══ 623: an own page on /privacy/ and /accessibility/ (the Pages card) ═══
const BLOCKS = [{ type: 'title', title: 'Your heading', subtitle: 'A quiet sub line' }];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} };
const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><header class="site"><b>Copper Line</b></header>'
  + '<main id="main"><section class="hero" data-dds-core="hero"><h1>Copper Line</h1></section>'
  + '<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Your heading</h2></section></main></body></html>';
type Own = { slug: string; title: string; blocks: unknown[]; access?: string; serves?: string };
type Write = { path: string; body: { pages?: Own[] } };
async function pagesCard(page: Page, pages: Own[]) {
  let settings: Record<string, unknown> = { blocks: BLOCKS, section_meta: META, pages };
  await installApp(page, { api: {
    '/site': { data: { site: { ...SITE, netlify_site_id: 'abc' }, identity: { business_name: 'Copper Line' }, location: { city: 'Burbank' } } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/page-locks': { data: { ids: [], ready: true } },
    '/settings': { data: settings }, '/portal/context': ctx,
  } });
  const writes: Write[] = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : null;
    writes.push({ path, body });
    if (path === '/settings') { settings = { ...settings, ...body }; return route.fulfill(json({ data: settings })); }
    return route.fulfill(json({ data: body || {} }));
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });
  await page.goto('/presence.html#design');
  await expect(page.locator('html')).toHaveClass(/dc-edit/);
  await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
  await page.locator('#dcPageSwitch').click();
  await expect(page.locator('#pagesCard')).toHaveClass(/\bon\b/);
  await page.locator('#pcLegal').click();
  await expect(page.locator('#pcLegalPane')).toBeVisible();
  return writes;
}
const legalOf = (writes: Write[], kind: string) => (writes.filter((w) => w.path === '/settings' && w.body?.pages).at(-1)?.body.pages || []).filter((p) => p.serves === kind).map((p) => p.slug);
const OWN: Own[] = [
  { slug: 'privacy-old-site', title: 'Privacy (old site)', blocks: [] },
  { slug: 'accessibility-old-site', title: 'Accessibility (old site)', blocks: [] },
  { slug: 'members', title: 'Members', blocks: [], access: 'private' },
];

test.describe('Builder item 623: your own privacy and accessibility pages', () => {
  test('each starts as the page written for you; one of your own takes its place, and the lawyer note shows for privacy', async ({ page }) => {
    const writes = await pagesCard(page, OWN);
    const priv = page.locator('#pcLegalSeg-privacy'), acc = page.locator('#pcLegalSeg-accessibility');
    await expect(priv.getByRole('button', { name: 'Written for you' })).toHaveAttribute('aria-pressed', 'true');
    await priv.getByRole('button', { name: 'One of my pages' }).click();
    await expect.poll(() => legalOf(writes, 'privacy')).toEqual(['privacy-old-site']);
    await expect(page.locator('#pcLegalPick-privacy option')).toHaveText(['Privacy (old site)', 'Accessibility (old site)']);   // never a private page
    await expect(page.locator('#pcLegalLawyer')).toContainText('Have a lawyer read your privacy page before you publish.');
    await acc.getByRole('button', { name: 'One of my pages' }).click();   // the first page not already standing in
    await expect.poll(() => legalOf(writes, 'accessibility')).toEqual(['accessibility-old-site']);
    await expect(page.locator('#pcLegalPick-accessibility option')).toHaveText(['Accessibility (old site)']);   // the privacy page isn't offered twice
    expect(legalOf(writes, 'privacy')).toEqual(['privacy-old-site']);   // the other choice is kept
    await page.locator('#pcLegalSeg-privacy').getByRole('button', { name: 'Written for you' }).click();
    await expect.poll(() => legalOf(writes, 'privacy')).toEqual([]);
    expect(legalOf(writes, 'accessibility')).toEqual(['accessibility-old-site']);
    await expect(page.locator('#pcLegalLawyer')).toHaveCount(0);
  });

  test('with no page of your own open to everyone, One of my pages waits', async ({ page }) => {
    await pagesCard(page, [{ slug: 'members', title: 'Members', blocks: [], access: 'private' }]);
    await expect(page.locator('#pcLegalSeg-privacy').getByRole('button', { name: 'One of my pages' })).toBeDisabled();
  });
});
