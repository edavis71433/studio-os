import { test, expect, type Page, type Locator, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { installApp, ALL_FEATURES } from '../../tests/e2e/helpers/app';
import { pinClock } from '../../tests/e2e/helpers/clock';

// ── The how-tos' pictures (builder item 325) ──
// Each of the dozen how-tos in supabase/functions/presence/lib/howtos.ts has one picture of the
// place it describes, with the control to press ringed in amber. They are taken here on sample
// data, never a client's site: the same hermetic pages the browser suite draws (its helper,
// tests/e2e/helpers/app.ts). A tool beside scripts/whats-new, not part of the browser suite, and
// it only runs when asked, so nothing rewrites the pictures by accident:
//   HOWTOS_SHOOT=1 npx playwright test -c scripts/howtos/playwright.config.ts
// It writes thumbs/howtos/<id>.jpg: the part of the screen, sat on a soft 640×400 ground at 1.5×.
// Retake them when a screen they show changes. Every name here is made up.
test.skip(!process.env.HOWTOS_SHOOT, 'takes the pictures only when asked');
test.use({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1.5 });

const ROOT = join(__dirname, '..', '..');
const OUT = (id: string) => { mkdirSync(join(ROOT, 'thumbs', 'howtos'), { recursive: true }); return join(ROOT, 'thumbs', 'howtos', `${id}.jpg`); };
const SCALE = 1.5;
const NOW = '2026-11-23T18:00:00Z';   // a Monday, 10am in Burbank
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** The control to press, ringed. */
const ring = (loc: Locator) => loc.evaluate((el) => { const s = (el as HTMLElement).style; s.outline = '3px solid #f59e0b'; s.outlineOffset = '3px'; s.borderRadius = s.borderRadius || '8px'; });
/** A screenshot of part of the screen, sat on the soft ground and saved as the how-to's picture. */
async function picture(page: Page, shot: Buffer, howto: string) {
  const w = shot.readUInt32BE(16) / SCALE, h = shot.readUInt32BE(20) / SCALE;   // a PNG says its size at bytes 16 to 23
  const k = Math.min(1, 600 / w, 368 / h);
  const p = await page.context().newPage();
  await p.setViewportSize({ width: 640, height: 400 });
  await p.setContent(`<!doctype html><html><body style="margin:0;width:640px;height:400px;display:grid;place-items:center;background:linear-gradient(135deg,#f3eefc,#fbf7f2)">`
    + `<img src="data:image/png;base64,${shot.toString('base64')}" style="display:block;width:${Math.round(w * k)}px;height:${Math.round(h * k)}px;border-radius:12px;box-shadow:0 14px 34px -14px rgba(23,19,32,.38)"></body></html>`);
  await p.locator('img').evaluate((img: HTMLImageElement) => img.decode());
  await p.screenshot({ path: OUT(howto), type: 'jpeg', quality: 80 });
  await p.close();
}
/** A region of the page, in page pixels. */
const region = (page: Page, box: { x: number; y: number; width: number; height: number }) => page.screenshot({ clip: box });
/** An element with room around it. */
async function around(page: Page, loc: Locator, pad = 16) {
  const b = (await loc.boundingBox())!;
  return region(page, { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + pad * 2, height: b.height + pad * 2 });
}
/** The tools that float over the canvas's left edge, out of a picture of the canvas. */
const dockAway = (page: Page) => page.locator('#dcDock').evaluate((el) => { (el as HTMLElement).style.visibility = 'hidden'; });

const quiet = (page: Page) => page.addInitScript(() => {
  try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'search-plain': 1, 'media-inuse': 1 })); localStorage.setItem('dds-toured:business_owner', '1'); } catch { /* storage may be denied */ }
});
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) });
// a warm block for each sample photo
const PHOTO = (a: string, b: string) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 4 3"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="4" height="3" fill="url(#g)"/></svg>`);
const MEDIA = [['#c9a27e', '#8a5a3c', 'The dining room at night'], ['#9fb8a0', '#4f6f58', 'Herbs from the garden'], ['#e3c48f', '#b07a2e', 'Fresh bread on the counter'],
  ['#d7a0a0', '#8f4a4a', 'Tomatoes at the market'], ['#a8b6d6', '#4c5d8f', 'The patio in the evening'], ['#d9c7b0', '#8c7356', 'A table set for two']]
  .map(([a, b, alt], i) => ({ id: id(500 + i), alt_text: alt, mime: 'image/svg+xml', width: 400, height: 300, thumb: PHOTO(a, b), used_by: [], created_at: '2026-11-0' + (i + 1) + 'T12:00:00Z' }));

const SITE = { id: id(1), client_id: id(2), edition: 'presence', status: 'live', template_slug: 'restaurant-classic', template_version: 1, custom_domain: 'marlows.example', last_published_at: '2026-11-01T00:00:00Z', netlify_site_id: 'n1' };
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'mon',
  intervals: day === 'mon' ? [] : day === 'tue' ? [{ open: '11:30', close: '14:00' }, { open: '17:00', close: '22:00' }] : [{ open: '17:00', close: '22:00' }] }));
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all', 'design'], landing: '/presence.html', attention_count: 0, plan_key: 'presence', upsell: null } };
const BLOCKS = [
  { type: 'title', title: 'Fresh pasta, made every morning', subtitle: 'A neighborhood kitchen in Burbank' },
  { type: 'richtext', title: 'Our story', body: 'We opened in 2019 with six tables and one pasta machine.' },
];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }, { sid: 'richtext', key: 'block_richtext', src_index: 1 }], pages: {} };
const CANVAS = '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font-family:Georgia,serif;color:#2b2420;background:#fbf7f2}header{display:flex;justify-content:space-between;align-items:center;padding:18px 32px;border-bottom:1px solid #eadfd3}nav a{margin-left:18px;color:#2b2420;text-decoration:none;font-family:system-ui}section{padding:56px 32px}.hero{background:#efe4d6}h1{font-size:44px;margin:0 0 8px}h2{font-size:30px;margin:0 0 10px}p{font-size:18px;line-height:1.6;max-width:640px;margin:0}.block{min-height:260px}</style></head><body>'
  + '<header><b>Marlow’s Kitchen</b><nav class="primary"><a href="/">Home</a><a href="/menu/">Menu</a><a href="/about/">About</a></nav></header>'
  + '<main id="main"><section class="hero" data-dds-core="hero"><h1>Marlow’s Kitchen</h1><p>Fresh pasta, made every morning.</p></section>'
  + '<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Fresh pasta, made every morning</h2><p data-dds-field="subtitle">A neighborhood kitchen in Burbank</p></section>'
  + '<section id="b" data-dds-sid="richtext" data-dds-key="block_richtext" data-dds-src="1" class="block"><h2 data-dds-field="title">Our story</h2><p data-dds-field="body">We opened in 2019 with six tables and one pasta machine.</p></section></main></body></html>';
const EDITOR_API = {
  '/portal/context': CTX,
  '/site': { data: { site: SITE, identity: { business_name: 'Marlow’s Kitchen', description: 'Fresh pasta, made every morning.' }, location: { city: 'Burbank', timezone: 'America/Los_Angeles', hours: WEEK, holiday_exceptions: [] } } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: MEDIA }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 3, first_publish: false, blockers: 0, warnings: 0, draft_hash: 'h', changes: [
    { section: 'business', sentence: 'Your hours now open twice on Tuesday: 11:30am to 2pm, and 5pm to 10pm.' },
    { section: 'design', sentence: 'Your “Our story” section has new words.' },
    { section: 'pages', sentence: 'A new page, Catering, joins your menu.' },
  ] } },
  '/dev/customization': { data: { theme_tokens: { accent: '#8a3b2a' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/publishes': { data: [
    { id: 'p0', kind: 'publish', status: 'live', summary: 'New hours and the Catering page', label: '', at: '2026-11-20T23:00:00.000Z', restorable: true },
    { id: 'p1', kind: 'publish', status: 'live', summary: 'The autumn menu', label: '', at: '2026-11-12T19:00:00.000Z', restorable: true },
    { id: 'p2', kind: 'publish', status: 'live', summary: 'New photos on Home', label: '', at: '2026-11-03T17:30:00.000Z', restorable: true },
  ] },
  '/publishes/checkpoints': { data: [] },
};
const PAGES = [{ slug: 'menu', title: 'Menu', blocks: [] }, { slug: 'about', title: 'About', blocks: [] }, { slug: 'catering', title: 'Catering', blocks: [] }];

/** The editor in Edit mode on the sample page; every save is answered, nothing leaves. */
async function editor(page: Page, hash = '#design') {
  await pinClock(page, NOW);
  await quiet(page);
  let settings: Record<string, unknown> = { blocks: BLOCKS, section_meta: META, pages: PAGES };
  await installApp(page, { api: { ...EDITOR_API, '/settings': { data: settings } } as never });
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : null;
    if (path === '/settings') { settings = { ...settings, ...body }; return route.fulfill(json(settings)); }
    return route.fulfill(json(req.method() === 'POST' ? { id: 'new-1', ...body } : (body || {})));
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: CANVAS }));
  await page.goto('/presence.html' + hash);
  if (hash === '#design') {
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
  }
  await page.waitForTimeout(600);
}
const frame = (page: Page) => page.frameLocator('#designPreview');

test('add-page: the Pages card, ＋ Add page ringed', async ({ page }) => {
  await editor(page);
  await page.locator('#dkPages').click();
  await expect(page.locator('#pagesCard')).toBeVisible();
  await ring(page.locator('#btnPageAdd'));
  await page.waitForTimeout(400);
  await picture(page, await page.locator('#pagesCard').screenshot(), 'add-page');
});

test('change-photo: Choose a photograph, ＋ Upload photos ringed', async ({ page }) => {
  await editor(page);
  await page.evaluate(() => { location.hash = '#cover'; });
  const sheet = page.locator('#pickerScrim .sheetcard');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('img').first()).toBeVisible();
  await ring(sheet.getByRole('button', { name: /Upload photos/ }).first());
  await page.waitForTimeout(400);
  await picture(page, await sheet.screenshot(), 'change-photo');
});

test('schedule-post: Post settings with a day and time set', async ({ page }) => {
  await pinClock(page, NOW);
  await quiet(page);
  const posts = [
    { id: id(11), title: 'Summer patio is open', slug: 'summer-patio', body_md: 'Our patio opens Friday.', excerpt: '', hero_media_id: null, status: 'published', published_at: '2026-06-01T17:00:00Z', tags: [], noindex: false, category: '', author: '', updated_at: '2026-06-01T17:00:00Z' },
    { id: id(13), title: 'Our winter squash soup', slug: 'squash-soup', body_md: 'Roast the squash first, then simmer it with sage.', excerpt: '', hero_media_id: null, status: 'draft', published_at: null, tags: [], noindex: false, category: '', author: '', updated_at: '2026-11-20T17:00:00Z' },
  ];
  await installApp(page, { api: { ...EDITOR_API, '/settings': { data: { blocks: [], section_meta: {}, pages: [] } } } as never });
  await page.route('**/functions/v1/presence/posts**', (route: Route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (path === '/posts' && req.method() === 'GET') return route.fulfill(json(posts));
    const row = posts.find((p) => path.includes(p.id));
    return route.fulfill(json(row ? { ...row, ...(req.postData() ? req.postDataJSON() : {}) } : {}));
  });
  await page.goto('/presence.html#updates');
  await expect(page.locator('#view-updates')).toBeVisible();
  await page.locator('.bl-card').filter({ hasText: 'Our winter squash soup' }).locator('.bl-title button').click();
  const card = page.locator('.bs-card');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Pick a day and time' }).click();
  await card.locator('#bsDay').fill('2026-11-27');
  await card.locator('#bsTime').fill('09:00');
  await ring(card.locator('#bsDay').locator('xpath=..'));
  await page.waitForTimeout(400);
  await picture(page, await card.screenshot(), 'schedule-post');
});

test('edit-words: words being changed, with the text tools above them', async ({ page }) => {
  await editor(page);
  // the section in the middle of the canvas, so the picture can take room below it (a screenshot stops at the window's edge)
  await frame(page).locator('#b').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await frame(page).locator('#b p').dblclick();
  await expect(frame(page).locator('#dds-ipe-bar')).toBeVisible();
  await dockAway(page);
  await page.waitForTimeout(500);
  // a box inside the canvas is measured on the page already (Playwright's boundingBox)
  const f = (await page.locator('#designPreview').boundingBox())!;
  const bar = (await frame(page).locator('#dds-ipe-bar').boundingBox())!, p = (await frame(page).locator('#b p').boundingBox())!, h = (await frame(page).locator('#b h2').boundingBox())!;
  const top = Math.min(bar.y, h.y) - 36, bottom = Math.max(bar.y + bar.height, p.y + p.height) + 48;
  await picture(page, await region(page, { x: f.x, y: top, width: 820, height: bottom - top }), 'edit-words');
});

test('add-section: the Add a section card', async ({ page }) => {
  await editor(page);
  await page.locator('#btnTrayOpen').click();
  const tray = page.locator('#trayPanel');
  await expect(tray).toBeVisible();
  await expect(tray.locator('.tray-item').first()).toBeVisible();
  await ring(tray.locator('.tray-item').first());
  await page.waitForTimeout(500);
  await picture(page, await tray.screenshot(), 'add-section');
});

test('move-section: a section’s own tools, More open on Move up and Move down', async ({ page }) => {
  await editor(page);
  await frame(page).locator('#a').hover();
  const bar = frame(page).locator('#dds-dc-bar');
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: 'More' }).click();
  const down = frame(page).getByText('Move down', { exact: true });
  await expect(down).toBeVisible();
  await ring(down);
  await page.waitForTimeout(400);
  // boxes inside the canvas are measured on the page already (Playwright's boundingBox)
  const tb = (await bar.boundingBox())!, first = (await frame(page).getByText('Copy', { exact: true }).boundingBox())!, last = (await frame(page).getByText('Hide', { exact: true }).boundingBox())!;
  const right = Math.min(1280, tb.x + tb.width + 16), left = Math.min(tb.x, first.x) - 40;
  const top = tb.y - 24, bottom = last.y + last.height + 40;
  await picture(page, await region(page, { x: left, y: top, width: right - left, height: bottom - top }), 'move-section');
});

test('colours-fonts and logo: the Styles card on Colours', async ({ page }) => {
  await editor(page);
  await page.locator('#btnSettingsOpen').click();
  const panel = page.locator('#settingsPanel');
  await expect(panel).toBeVisible();
  const tab = panel.locator('#stylesSeg').getByRole('tab', { name: /Colou?rs/ }).or(panel.locator('#stylesSeg').getByRole('button', { name: /Colou?rs/ })).first();
  await tab.click();
  await page.waitForTimeout(500);
  await ring(tab);
  await picture(page, await panel.screenshot(), 'colours-fonts');
  await tab.evaluate((el) => { (el as HTMLElement).style.outline = ''; });
  const kit = page.locator('#brandKitCard');
  await kit.scrollIntoViewIfNeeded();
  await ring(kit.getByRole('button', { name: /(Choose|Change) logo/ }).first());
  await page.waitForTimeout(300);
  const pb = (await panel.boundingBox())!, kb = (await kit.boundingBox())!;
  await picture(page, await region(page, { x: pb.x, y: kb.y - 16, width: pb.width, height: kb.height + 32 }), 'logo');
});

test('hours and special-date: the Hours card, and a special date', async ({ page }) => {
  await editor(page, '#business');
  await expect(page.locator('#hoursGrid .hrow')).toHaveCount(7);
  const tue = page.locator('#hoursGrid .hrow[data-day="tue"]');
  await ring(tue.getByRole('button', { name: /Add another opening/ }));
  await tue.scrollIntoViewIfNeeded();
  const grid = await page.locator('#hoursGrid').boundingBox();
  const wed = await page.locator('#hoursGrid .hrow[data-day="thu"]').boundingBox();
  await page.waitForTimeout(300);
  await picture(page, await region(page, { x: grid!.x - 12, y: grid!.y - 8, width: grid!.width + 24, height: wed!.y - grid!.y + 8 }), 'hours');
  await page.locator('#btnSdAdd').click();
  await page.locator('#sdDate').fill('2026-12-24');
  await page.locator('#sdClosed').uncheck();
  await page.locator('#sdOpen').fill('09:00');
  await page.locator('#sdClose').fill('14:00');
  await page.locator('#sdNote').fill('Closing early for Christmas Eve');
  await ring(page.locator('#btnSdSave'));
  await page.waitForTimeout(300);
  await picture(page, await page.locator('#sdForm').screenshot(), 'special-date');
});

test('publish: the review, with its Publish button', async ({ page }) => {
  await editor(page);
  await page.locator('#dcBtnPublish').click();
  const rit = page.locator('#ritualWrap');
  await expect(rit).toBeVisible();
  const go = rit.locator('#ritActions .pubbtn').first();
  await expect(go).toBeVisible();
  await ring(go);
  await page.waitForTimeout(500);
  await picture(page, await rit.screenshot(), 'publish');
});

test('undo: Versions, with Restore to draft', async ({ page }) => {
  await editor(page, '#versions');
  const list = page.locator('#pubList');
  await expect(list).toBeVisible();
  const restore = list.getByRole('button', { name: /Restore to draft/ }).first();
  await expect(restore).toBeVisible();
  await ring(restore);
  await page.waitForTimeout(300);
  await picture(page, await around(page, list, 12), 'undo');
});
