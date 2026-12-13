import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, touchScreen, settled, pressButton } from './helpers/app';
import { undo, mountCanvas, PAGE_HTML, SECTIONS } from './helpers/editor';
import { pinClock } from './helpers/clock';

// ── The editor's round five (Dec 7 2026): small faults from the builder list ──
// List line 155: two menu moves made close together undid as one step. Each is its own step now.
// List line 175: one menu move drew the Pages list twice, and the second drawing dropped the
//   keyboard's place: the moved row's handle keeps the focus.
// List line 164: on a tablet the Pages tab's drag handle was 24 by 30: a finger gets 44 by 44.
// List line 175, the rest: coming back to Edit mode drew the page though nothing had changed, and
//   Preview from Edit mode drew it twice, once more for the canvas hidden under Preview.
// Hermetic: the pretend server answers every save. The made-up business is invented.

const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 };
const HTML = '<!doctype html><html><head><meta charset="utf-8"><style>main>section{min-height:900px}</style></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Greenway Lawn Co</h1></section>'
  + '<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Your heading</h2></section></main></body></html>';
const API = {
  '/site': { data: { site: SITE, identity: { business_name: 'Greenway Lawn Co' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: [], plan_key: 'presence', upsell: null } },
};
const PAGES = [{ slug: 'gallery', title: 'Gallery', blocks: [] }, { slug: 'catering', title: 'Catering', blocks: [] }];
const MENU = [{ label: 'Home', href: '/' }, { label: 'Gallery', href: '/gallery/' }, { label: 'Catering', href: '/catering/' }, { label: 'Contact', href: '/contact/' }];
type Nav = Array<{ label: string; href: string }>;
let PUTS: Array<Record<string, unknown>> = [];   // every settings save the page sent, since the last mount
async function mount(page: Page, hash: string, media: unknown[] = [], extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}) {
  let settings: Record<string, unknown> = { blocks: [{ type: 'title', title: 'Your heading' }], section_meta: { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} }, pages: PAGES, nav: MENU, ...over };
  PUTS = [];
  await installApp(page, { api: { ...API, '/media': { data: media }, ...extra, '/settings': { data: settings } } as never });
  const navs: Nav[] = [];
  await page.route('**/functions/v1/presence/settings**', (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
    const body = route.request().postDataJSON();
    PUTS.push(body);
    if (body.nav) navs.push(body.nav);
    settings = { ...settings, ...body };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.goto('/presence.html' + hash);
  return navs;
}
const labels = (nav: Nav | undefined) => (nav || []).map((n) => n.label);
const run = (page: Page, code: string) => page.evaluate((c) => (0, eval)(c), code);
const tabRow = (page: Page, name: string) => page.locator('#view-pages .pg-row').filter({ hasText: name }).first();

test.describe('list lines 155 and 175: menu moves', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop-chromium', 'the arrow keys on a handle: a keyboard'); });

  test('two menu moves made close together are two steps: Undo takes back one', async ({ page }) => {
    const navs = await mount(page, '#pages');
    const grab = tabRow(page, 'Catering').locator('.pg-grab');
    await grab.focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => navs.length).toBe(1);
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => navs.length).toBe(2);
    expect(labels(navs[1])).toEqual(['Catering', 'Home', 'Gallery', 'Contact']);
    await settled(page);
    await undo(page);
    await expect.poll(() => navs.length).toBe(3);
    expect(labels(navs[2])).toEqual(['Home', 'Catering', 'Gallery', 'Contact']);   // one move back, not both
  });

  test('a move by keyboard keeps the focus on the moved row’s handle, after every drawing of the list', async ({ page }) => {
    const navs = await mount(page, '#pages');
    await tabRow(page, 'Catering').locator('.pg-grab').focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => navs.length).toBe(1);
    await settled(page);   // the save's drawing, then the one after the changes are read again
    const focused = await page.evaluate(() => { const a = document.activeElement as HTMLElement | null; const r = a && a.closest('.pg-row') as HTMLElement | null; return a && a.classList.contains('pg-grab') && r ? r.dataset.href : null; });
    expect(focused).toBe('/catering/');
    await page.keyboard.press('ArrowUp');   // and a second press moves it on
    await expect.poll(() => labels(navs.at(-1))).toEqual(['Catering', 'Home', 'Gallery', 'Contact']);
  });
});

test.describe('list line 164: the Pages tab’s drag handle on a touch screen', () => {
  test('@touch a finger gets a 44 by 44 handle, on a tablet as on a phone', async ({ page }) => {
    test.skip(!touchScreen(), 'a touch screen');
    await mount(page, '#pages');
    const grab = tabRow(page, 'Gallery').locator('.pg-grab');
    await expect(grab).toBeVisible();   // the list draws after the page's reads come in, and again after
    const size = async () => { const b = await grab.boundingBox(); return b ? Math.min(b.width, b.height) : 0; };
    await expect.poll(size).toBeGreaterThanOrEqual(44);
  });
});

// ── List line 304: the photo picker's PDF tiles ──
test.describe('list line 304: a photo slot’s picker shows photos only', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const MEDIA = [
    { id: 'm1', alt_text: 'The front lawn', mime: 'image/jpeg', thumb: PNG, used_by: [] },
    { id: 'm2', alt_text: 'Price list', mime: 'application/pdf', thumb: null, used_by: [] },
    { id: 'm3', alt_text: 'A hedge', mime: 'image/webp', thumb: PNG, used_by: [] },
  ];
  test('a photo slot lists the two photos, never the PDF; the download section’s picker lists every file', async ({ page }) => {
    await mount(page, '#design', MEDIA);
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    const open = (files: boolean) => page.evaluate((f) => (window as unknown as { openPicker: (cb: (id: string) => void, o?: unknown) => void }).openPicker(() => {}, f ? { files: true } : undefined), files);
    await open(false);
    await expect(page.locator('#pickTitle')).toHaveText('Choose a photograph');
    await expect(page.locator('#pickerGrid .mcell')).toHaveCount(2);
    await expect(page.locator('#pickerGrid')).not.toContainText('Price list');
    await page.keyboard.press('Escape');
    await open(true);
    await expect(page.locator('#pickTitle')).toHaveText('Choose a file');
    await expect(page.locator('#pickerGrid .mcell')).toHaveCount(3);
  });
});

// ── Builder item 637: the waiting-publish box, and "nothing waiting" over a waiting publish ──
test.describe('637: a publish still waiting', () => {
  test('the "A publish is still waiting" box opens in the middle, clear of Exit', async ({ page }) => {
    await mount(page, '#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await page.evaluate(() => { void (window as unknown as { askWaitingPublish: (w: string) => Promise<string> }).askWaitingPublish('Dec 7, 2026, 11:10 PM'); });
    const box = page.locator('#waitPubDlg');
    await expect(box).toBeVisible();
    const b = (await box.boundingBox())!, vw = page.viewportSize()!.width, exit = (await page.locator('#btnEditExit').boundingBox());
    expect(Math.abs(b.x + b.width / 2 - vw / 2)).toBeLessThanOrEqual(2);   // centred across the window
    expect(b.y).toBeGreaterThan(8);
    if (exit) expect(b.x > exit.x + exit.width || b.y > exit.y + exit.height || b.x + b.width < exit.x).toBe(true);   // never over Exit
    await box.getByRole('button', { name: 'Leave it' }).click();
  });

  test('the Publish panel says a publish set for later still waits, not "nothing waiting"', async ({ page }) => {
    await pinClock(page);   // the publish set for later is a calendar date
    await mount(page, '#design', [], { '/schedule': { data: { scheduled: [{ id: 'sp1', kind: 'publish', scheduled_for: '2030-12-08T07:10:00Z', summary: 'Scheduled publish' }] } } });
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await page.evaluate(() => (window as unknown as { openRitual: () => void }).openRitual());
    await expect(page.locator('#ritSub')).toContainText('Nothing new is waiting, but a publish set for');
    await expect(page.locator('#ritSub')).not.toContainText('There’s nothing waiting');
    await expect(page.locator('#ritSchedule')).toContainText('Publish');
  });
});

// ── List line 175, the rest: Edit mode drew the page again though nothing had changed ──
test.describe('list line 175: coming back to Edit mode', () => {
  test('with nothing changed, the canvas isn’t drawn again; after a change it is', async ({ page }) => {
    const reads: string[] = [];
    page.on('request', (r) => { if (/\/preview\?version=draft/.test(r.url())) reads.push(r.url()); });
    await mount(page, '#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(page.frameLocator('#designPreview').locator('#main')).toBeAttached();
    await settled(page);
    const drawn = reads.length;
    expect(drawn).toBeGreaterThanOrEqual(1);
    await page.evaluate(() => (window as unknown as { go: (v: string) => void }).go('business'));
    await page.evaluate(() => (window as unknown as { go: (v: string) => void }).go('design'));
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await settled(page);
    expect(reads.length).toBe(drawn);   // the same page, the same draft: nothing to draw again
    // a change made elsewhere moves the draft: back in Edit mode it is drawn again
    await page.evaluate(() => (0, eval)('S.draftHash = "moved"; go("business"); go("design")'));
    await expect.poll(() => reads.length).toBeGreaterThan(drawn);
  });

  test('Preview from Edit mode draws the page once; the canvas is drawn again when Preview closes', async ({ page }) => {
    const reads: string[] = [];
    page.on('request', (r) => { if (/\/preview\?version=draft/.test(r.url())) reads.push(r.url()); });
    await mount(page, '#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(page.frameLocator('#designPreview').locator('#main')).toBeAttached();
    await settled(page);
    await run(page, 'BLOCKS_WORK[0].title = "Our heading"; blocksSaveSoon(5000)');   // an edit still waiting to be saved
    const before = reads.length;
    await run(page, 'dcOpenPreview()');
    await expect(page.locator('#stage')).toHaveClass(/\bon\b/);
    await settled(page);
    expect(PUTS.filter((b) => 'blocks' in b)).toHaveLength(1);   // saved on the way in
    expect(reads.length - before).toBe(1);   // Preview's own drawing, not the canvas hidden under it too
    await run(page, 'closePreview()');
    await settled(page);
    expect(reads.length - before).toBe(2);   // back in Edit mode, the canvas shows what was saved
  });
});

// ── Builder item 478: a built-in page refused a section without a word ──
test.describe('478: a section picked on a built-in page', () => {
  test('on the services page the editor says why and where sections go, and saves nothing', async ({ page }) => {
    const navs = await mount(page, '#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    const puts: string[] = [];
    page.on('request', (r) => { if (r.method() === 'PUT' && /\/settings/.test(r.url())) puts.push(r.url()); });
    await page.evaluate(() => (0, eval)('dcSwitchPage("~menu")'));
    await expect(page.locator('#dcPageName')).not.toHaveText('Home');
    await page.evaluate(() => (0, eval)('dcAddAt("cta", 0)'));
    await expect(page.locator('.dds-toast').filter({ hasText: /This page is built from .*Add sections on Home or on a page of your own\./ }).first()).toBeVisible();
    await settled(page);
    expect(puts).toEqual([]);
    expect(navs).toEqual([]);
  });
});

test.describe('478: the canvas keeps its place', () => {
  test('a save from a side panel draws the page again where it was scrolled, not at the top', async ({ page }) => {
    await mount(page, '#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    const frame = page.frameLocator('#designPreview');
    await expect(frame.locator('#main')).toBeAttached();
    await settled(page);
    await frame.locator('body').evaluate(() => window.scrollTo(0, 600));
    const before = await frame.locator('body').evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(300);
    await frame.locator('body').evaluate((b) => b.setAttribute('data-e2e-old', ''));
    await page.evaluate(() => (0, eval)('refreshDesignPreview()'));   // what a side panel's save does
    await expect(frame.locator('body[data-e2e-old]')).toHaveCount(0);   // drawn again
    await expect.poll(() => frame.locator('body').evaluate(() => window.scrollY)).toBeGreaterThan(before - 5);
  });
});

// ── Builder item 642: Cancel on a publish set for later lands on its box ──
test.describe('642: the Cancel on Home and Do next', () => {
  test('#publish-scheduled opens the Publish page on the scheduled box, its Cancel in view and focused', async ({ page }) => {
    await pinClock(page);   // the publish set for later is a calendar date
    await mount(page, '#publish-scheduled', [], { '/schedule': { data: { scheduled: [{ id: 'sp1', kind: 'publish', scheduled_for: '2030-12-08T07:10:00Z', summary: 'Scheduled publish' }] } } });
    const cancel = page.locator('#ritSchedule button', { hasText: 'Cancel' }).first();
    await expect(cancel).toBeFocused();
    await expect(cancel).toBeInViewport();
  });
});

// ── Builder item 643: a section's photo button, then Never mind ──
// Pressing a photo button saves what was typed in the panel first. That save rebuilt the section,
// its fields in a new order with empty ones added, so the chooser closed with Never mind left a
// save and an Undo step that did nothing.
test.describe('643: Choose a photograph, then Never mind', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop-chromium', 'the section panel on a computer'); });
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const MEDIA = [{ id: 'm1', alt_text: 'The front lawn', mime: 'image/jpeg', thumb: PNG, used_by: [] }, { id: 'm2', alt_text: 'A clipped hedge', mime: 'image/jpeg', thumb: PNG, used_by: [] }];
  const blockSaves = () => PUTS.filter((b) => 'blocks' in b);
  async function openPhotoButton(page: Page, blk: Record<string, unknown>, name: string) {
    await mount(page, '#design', MEDIA, {}, { blocks: [blk] });
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await settled(page);
    await run(page, 'eeEditBlock(0)');
    await page.locator('#blocksCard').getByRole('button', { name, exact: true }).click();
    await expect(page.locator('#pickerScrim')).toHaveClass(/\bon\b/);
    await expect(page.locator('#pickTitle')).toHaveText('Choose a photograph');
  }
  const SECTIONS: Array<[string, Record<string, unknown>, string]> = [
    ['a photo beside words', { type: 'image_text', title: 'Our yard', body: 'Words beside it.', image_id: 'm1' }, 'Change image'],
    ['one image', { type: 'image', title: 'Our yard', image_id: 'm1' }, 'Change image'],
    ['cards with no title', { type: 'cards', cards: [{ heading: 'Mowing', text: 'Every week.', image_id: 'm1' }] }, 'Change image'],
  ];
  for (const [name, blk, button] of SECTIONS) {
    test(`${name}: nothing is saved, and Undo has nothing to take back`, async ({ page }) => {
      await openPhotoButton(page, blk, button);
      await page.locator('#pickerScrim').getByRole('button', { name: 'Never mind' }).click();
      await expect(page.locator('#pickerScrim')).not.toHaveClass(/\bon\b/);
      await run(page, 'renderBlocksCard()');   // the panel's next drawing saves whatever differs
      await settled(page);
      expect(blockSaves()).toEqual([]);
      expect(await run(page, 'DC_UNDO.length')).toBe(0);
      await expect(page.locator('#btnUndo')).toBeDisabled();
    });
  }

  test('words typed before the photo button are still saved, with Never mind', async ({ page }) => {
    await openPhotoButton(page, { type: 'image', title: 'Our yard', image_id: 'm1' }, 'Change image');
    await page.locator('#pickerScrim').getByRole('button', { name: 'Never mind' }).click();
    await page.locator('#blocksCard input[placeholder="Caption (optional)"]').fill('Mown on Tuesday');
    await page.locator('#blocksCard').getByRole('button', { name: 'Change image', exact: true }).click();   // leaving the box keeps its words
    await page.locator('#pickerScrim').getByRole('button', { name: 'Never mind' }).click();
    await expect.poll(() => blockSaves().length).toBe(1);
    expect((blockSaves()[0].blocks as Array<Record<string, unknown>>)[0].caption).toBe('Mown on Tuesday');
    await settled(page);
    expect(await run(page, 'DC_UNDO.length')).toBe(1);
  });

  test('a photo picked is one save and one step', async ({ page }) => {
    await openPhotoButton(page, { type: 'image_text', title: 'Our yard', body: 'Words beside it.', image_id: 'm1' }, 'Change image');
    await page.locator('#pickerGrid').getByRole('button', { name: /A clipped hedge/ }).first().click();
    await expect.poll(() => blockSaves().length).toBe(1);
    const b = (blockSaves()[0].blocks as Array<Record<string, unknown>>)[0];
    expect([b.image_id, b.body, b.side]).toEqual(['m2', 'Words beside it.', undefined]);   // left is the default, never written
    await settled(page);
    expect(await run(page, 'DC_UNDO.length')).toBe(1);
  });
});

// ── Builder item 442, live check of Dec 7: a service's card beside the page ──
// In Edit mode a built-in section opens its tab's form in a card beside the page. With the saves
// failing, Escape there saved the typed price first and that save failed, yet the page showed the
// old price, unmarked; once Try again saved the new one, the page still showed the old one until a
// reload. A card's save that worked never drew the page again either.
test.describe('442: a service’s card beside the page in Edit mode', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name === 'mobile', 'a keyboard’s Escape, with the card beside the page'); });
  let price = '$67', failing = true;
  const SVC = () => `<section id="services" class="block" data-dds-core="offerings"><h2>Services</h2><div class="svc-grid"><div class="svc" data-pr="offering" data-pr-id="o1"><div class="nm">Lawn care</div><div class="ds">Regular mowing.</div><div class="pr">${price}</div></div></div></section>`;
  const ROW = () => ({ id: 'o1', name: 'Lawn care', category: 'Services', description: 'Regular mowing.', price_text: price, is_visible: true, sort_order: 0 });
  async function openCard(page: Page, fail: boolean) {
    price = '$67'; failing = fail;
    const patches: Array<Record<string, unknown>> = [], reads: string[] = [];
    page.on('request', (r) => { if (/\/preview\?version=draft/.test(r.url())) reads.push(r.url()); });
    const { frame } = await mountCanvas(page, { beforeGoto: async (p) => {
      await p.route('**/functions/v1/presence/offerings**', (route: Route) => {
        const m = route.request().method();
        if (m === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [ROW()] }) });
        if (m !== 'PATCH') return route.fallback();
        if (failing) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'down', message: 'The database blinked.' }) });
        const b = route.request().postDataJSON(); patches.push(b); if (b.price_text) price = b.price_text;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...ROW(), ...b } }) });
      });
      await p.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE_HTML(SVC() + SECTIONS) }));
    } });
    const shown = frame.locator('.svc .pr');
    await expect(shown).toHaveText('$67');
    await settled(page);
    await run(page, 'eeEditCore("offerings")');   // what the built-in section's Edit does
    const row = page.locator('button.dish', { hasText: 'Lawn care' });
    await expect(row).toBeVisible();
    await pressButton(row);
    const box = page.locator('.editor').first().locator('input[data-k="price_text"]');
    await expect(box).toBeVisible();
    return { shown, box, patches, reads };
  }

  test('a price whose save fails on Escape shows on the page, marked not saved; Try again saves it, and the page is drawn again', async ({ page }) => {
    const { shown, box, patches, reads } = await openCard(page, true);
    await box.fill('$65');
    await page.keyboard.press('Escape');   // the cursor still in the price
    await expect(page.locator('#dcWhisper')).toHaveText('Not saved · Try again');
    await expect(shown).toHaveText('$65');   // the typed price, not the old one
    await expect(shown).toHaveClass(/dds-unsaved/);
    await expect(shown).toHaveAttribute('title', /Not saved yet/);
    failing = false;
    const before = reads.length;
    await page.locator('#dcWhisper').click();
    await expect.poll(() => patches.at(-1)?.price_text).toBe('$65');
    await expect(page.locator('#dcWhisper')).not.toHaveText(/Not saved/);
    await expect.poll(() => reads.length).toBeGreaterThan(before);   // drawn again from what saved
    await expect(page.frameLocator('#designPreview').locator('.svc .pr')).toHaveText('$65');
    await expect(page.frameLocator('#designPreview').locator('.svc .pr.dds-unsaved')).toHaveCount(0);
  });

  test('a card’s save that works draws the page again with it', async ({ page }) => {
    const { box, patches, reads } = await openCard(page, false);
    await box.fill('$65');
    const before = reads.length;
    await box.press('Tab');   // leaving the box saves it
    await expect.poll(() => patches.at(-1)?.price_text).toBe('$65');
    await expect.poll(() => reads.length).toBeGreaterThan(before);
    await expect(page.frameLocator('#designPreview').locator('.svc .pr')).toHaveText('$65');
  });
});
