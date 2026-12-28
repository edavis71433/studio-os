import { test, expect, Page, Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, ALL_FEATURES } from './helpers/app';

// Builder list item 150 (Nov 2026; Figma "A · Accessibility check, with a fix list"): the editor
// reads each page of the draft as it is drawn and lists what the owner can fix, each row opening
// the card that fixes it; three ticks only a person can judge; the Publish card says how many
// are left and never waits; Site health shows the same list.
const HEAD = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Draft</title>'
  + '<style>body{margin:0;background:#f5f0e8;color:#1b1525;font:16px system-ui}section{padding:56px 24px;min-height:260px}.faint p{color:#a9a39b}.sr{position:absolute;width:1px;height:1px;overflow:hidden}</style></head><body>';
const sec = (id: string, i: number, sid: string, inner: string, cls = '') => `<section id="${id}" class="block ${cls}" data-dds-sid="${sid}" data-dds-key="block_${sid}" data-dds-src="${i}">${inner}</section>`;
const PX = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const home = (described = false) => HEAD + '<header><a href="/">Marlow’s Kitchen</a></header><main id="main"><section class="hero" data-dds-core="hero"><h1>Marlow’s Kitchen</h1></section>'
  + sec('a', 0, 'title', '<h2 data-dds-field="title">Fresh bread, every morning</h2><p>Baked daily</p><a href="/menu/">Click here</a>')
  + sec('b', 1, 'richtext', '<h2 data-dds-field="title">Our story</h2><p>Hello</p><span class="sr">Only for screen readers</span><img src="' + PX + '" alt="" role="presentation" width="40" height="40">')
  + sec('c', 2, 'gallery', '<h2 data-dds-field="title">From the oven</h2><img src="' + PX + '" width="40" height="40"' + (described ? ' alt="A sourdough loaf"' : '') + '><img src="' + PX + '" width="40" height="40" alt="' + (described ? 'Rye rolls' : '') + '">')
  + '</main><footer><a href="/privacy/">Privacy</a></footer></body></html>';
const ABOUT = HEAD + '<main id="main"><section class="hero" data-dds-core="hero"><h1>About</h1></section>'
  + sec('a', 0, 'richtext', '<h2 data-dds-field="title">Who we are</h2><p>Bakers</p>')
  + sec('b', 1, 'team', '<h2 data-dds-field="title">Our team</h2><p>Grey on cream</p><p>More grey</p>', 'faint') + '</main></body></html>';
const CONTACT = HEAD + '<main id="main"><section class="hero" data-dds-core="hero"><h1>Contact</h1></section>' + sec('a', 0, 'gallery', '<h2 data-dds-field="title">Our shop</h2><img src="' + PX + '" width="40" height="40">') + '</main></body></html>';
// builder item 864: the draft's other pages, as they come: nothing wrong on them unless a test plants it
const FOOT = '<footer><p>Marlow’s Kitchen</p></footer></body></html>';
const plainPage = (h1: string, more = '', core = 'page') => HEAD + `<main id="main"><section data-dds-core="${core}"><h1>${h1}</h1>${more}</section></main>` + FOOT;
const NEWPAGE = HEAD + '<main id="main"><section class="hero" data-dds-core="hero"><h1>New page</h1></section>' + sec('a', 0, 'richtext', '<h2 data-dds-field="title">Lessons</h2><p>Soon</p>') + '</main></body></html>';

const BLOCKS = [{ type: 'title', title: 'Fresh bread, every morning', subtitle: 'Baked daily' }, { type: 'richtext', title: 'Our story', body: 'Hello' }, { type: 'gallery', title: 'From the oven' }];
const PAGES = [
  { slug: 'about-sections', title: 'About', hideNav: true, serves: 'about', blocks: [{ type: 'richtext', title: 'Who we are', body: 'Bakers' }, { type: 'richtext', title: 'Our team', body: 'Grey on cream' }] },
  { slug: 'new-page', title: 'New page', blocks: [{ type: 'richtext', title: 'Lessons', body: 'Soon' }] },
];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }, { sid: 'richtext', key: 'block_richtext', src_index: 1 }, { sid: 'gallery', key: 'block_gallery', src_index: 2 }], pages: {} };
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 };
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'delete'] } };
const API = {
  '/site': { data: { site: SITE, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 2, first_publish: false, changes: [{ section: 'home', sentence: 'The welcome line changed.' }, { section: 'about', sentence: 'A new team section.' }], blockers: 0, warnings: 0, draft_hash: 'h1' } },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/website-health': { data: { overall: 'good', headline: 'Your website is healthy', summary: 'Your website is healthy.', ok_count: 5, categories: [{ key: 'reach', checks: [{ title: 'Online 100% of the time', state: 'ok' }] }] } },
};
type Kept = { ticks: Record<string, boolean>; last: null | { at: string; fix: number; passed: number; worst: string } };

// builder item 864: the draft answers with every page a visitor can open, and what is on each
type Drawn = { path: string; name: string; kind: string; title?: string; html: string };
const drawn = (o: { described?: () => boolean } = {}): Drawn[] => [
  { path: '/', name: 'Home', kind: 'page', html: home(o.described ? o.described() : false) },
  { path: '/services/', name: 'Services', kind: 'page', html: plainPage('Services') },
  { path: '/about/', name: 'About', kind: 'page', html: ABOUT },
  { path: '/contact/', name: 'Contact', kind: 'page', html: plainPage('Contact') },
  { path: '/new-page/', name: 'New page', kind: 'page', html: NEWPAGE },
  { path: '/privacy/', name: 'Privacy', kind: 'small', html: plainPage('Privacy') },
];
async function mount(page: Page, opts: { hash?: string; kept?: Kept; described?: () => boolean; tickFails?: boolean; pages?: unknown[]; drawn?: () => Drawn[]; stopsAt?: number; api?: Record<string, unknown> } = {}) {
  let settings: Record<string, unknown> = { blocks: BLOCKS, pages: opts.pages || PAGES, section_meta: META };
  let kept: Kept = opts.kept || { ticks: { photo_words: false, zoom: false, captions: false }, last: null };
  const saves: Array<Record<string, any>> = [], asks: string[] = [];
  await installApp(page, { api: { ...API, '/portal/context': CTX, '/settings': { data: settings }, ...(opts.api || {}) } });
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (path === '/site/usable') {
      if (req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: kept }) });
      const body = req.postDataJSON(); saves.push(body);
      if (body.ticks && opts.tickFails) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'That didn’t save. Nothing changed; try again.' }) });
      kept = { ticks: { ...kept.ticks, ...(body.ticks || {}) }, last: body.last ? { at: new Date().toISOString(), ...body.last } : kept.last };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: kept }) });
    }
    if (req.method() === 'GET') return route.fallback();
    const body = req.postData() ? req.postDataJSON() : null;
    if (path === '/settings') { settings = { ...settings, ...body }; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) }); }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: body || {} }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => {
    const q = new URL(route.request().url()).searchParams, at = q.get('page') || '/', all = opts.drawn ? opts.drawn() : drawn(opts);
    // builder item 864: the check asks for the whole draft at once; a big one comes in parts, and a part can fail
    if (q.get('list') === '1') {
      asks.push(q.get('version') + ' ' + q.get('read'));
      const from = Number(q.get('read')), stop = opts.stopsAt;
      if (stop && from >= stop) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'no' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
        pages: all.map(({ html: _h, ...p }) => p), css: '.shared{color:inherit}', html: all.slice(from, stop || all.length).map((p) => p.html), next: stop && stop < all.length ? stop : null } }) });
    }
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: (all.find((p) => p.path === at) || all[0]).html });
  });
  // the Google tab's own tip comes up over the foot of the page a moment after the tab opens, under a press on Site health
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'search-plain': 1 })); } catch { /* storage may be denied */ } });
  await page.goto('/presence.html#design');
  await expect(page.locator('html')).toHaveClass(/dc-edit/);
  await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
  await page.waitForLoadState('networkidle');
  return { saves, asks, kept: () => kept };
}
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Usable by everyone' });
async function openCheck(page: Page) {
  await page.evaluate(() => (window as any).openUsable());
  await expect(sheet(page).locator('#ueChips')).toBeVisible();
}
const titles = (page: Page) => sheet(page).locator('.ue-row b').allTextContents();
const chips = (page: Page) => sheet(page).locator('#ueChips .hb-chip');

test.describe('Usable by everyone: the fix list (builder item 150)', () => {
  test('the Page menu opens it: what to fix on every page, worst first, each with where it is', async ({ page }, info) => {
    const { asks, saves } = await mount(page);
    if (info.project.name === 'mobile') await page.evaluate(() => (window as any).openUsable());
    else { await page.locator('#dcPageSwitch').click(); await page.locator('#btnPageInfo').click(); await page.locator('#piUsable').click(); }
    await expect(sheet(page).locator('#ueChips')).toBeVisible();
    expect(await titles(page)).toEqual(['2 photos have no description', 'Words too faint for their background', 'A page is still called “New page”', 'A button only says “Click here”']);
    expect(await sheet(page).locator('.ue-where').allTextContents()).toEqual(['Home · From the oven', 'About · Our team', 'New page', 'Home · Fresh bread, every morning']);
    await expect(sheet(page).locator('.ue-row[data-kind="faint"] .ue-why')).toHaveText(/^\d\.\d to 1 now\. Easy reading needs 4\.5 to 1\.$/);
    expect(await sheet(page).locator('#ueChips .hb-chip').allTextContents()).toEqual(['4 to fix', '3 for you to check', '32 passed']);
    await expect(sheet(page).locator('.ue-when').first()).toHaveText(/^Checked on your draft at \d{1,2}:\d\d[ap]m: all 6 pages\. Your live site changes when you publish\.$/);
    expect(await sheet(page).getByRole('button').allTextContents()).toEqual(['Done', 'Describe them', 'Pick colours', 'Rename', 'Change words', 'Check again']);
    expect(asks).toEqual(['draft 0']);   // the whole draft in one ask, not one for each page
    await expect.poll(() => saves.find((s) => s.last)?.last).toEqual({ fix: 4, passed: 32, worst: '2 photos on Home have no description.', read: 6, pages: 6 });
    await expect(page.locator('iframe.ue-frame')).toHaveCount(0);   // nothing left behind
    await sheet(page).getByRole('button', { name: 'Done' }).click();
    await expect(sheet(page)).toBeHidden();
  });

  // builder item 825 (live check, Dec 21): Contact with sections of its own was never read: the check asked for its
  // page of sections at /contact-sections/, which answers "not found"
  test('Contact with sections of its own is read where visitors see it, and its button opens its sections', async ({ page }) => {
    await mount(page, { pages: [...PAGES, { slug: 'contact-sections', title: 'Contact', hideNav: true, serves: 'contact', blocks: [{ type: 'gallery', title: 'Our shop' }] }],
      drawn: () => drawn().map((p) => (p.path === '/contact/' ? { ...p, html: CONTACT } : p)) });
    await openCheck(page);
    const row = sheet(page).locator('.ue-row', { has: page.locator('.ue-where', { hasText: /^Contact · Our shop$/ }) });
    await expect(row).toHaveCount(1);
    await row.getByRole('button').click();
    await expect.poll(() => page.evaluate('DC_PAGE')).toBe('contact-sections');
  });

  // builder item 864 (live check, Dec 21): the check read Home and the owner's own pages, then said there was nothing
  // to fix "on any page": Services, FAQ and Updates were never read, nor About and Contact as they come
  test.describe('every page a visitor can open is read (builder item 864)', () => {
    const PIC = '<img src="' + PX + '" width="40" height="40">';
    const POST = { id: 'p1', title: 'Summer hours', slug: 'summer-hours', body_md: 'Hello', status: 'published', published_at: '2026-06-01T17:00:00Z', excerpt: '' };
    const planted = (): Drawn[] => [
      { path: '/', name: 'Home', kind: 'page', html: plainPage('Marlow’s Kitchen') },
      { path: '/services/', name: 'What we make', title: 'Services', kind: 'page', html: plainPage('Services', '<h2>Breads</h2>' + PIC, 'offerings') },
      { path: '/about/', name: 'About', kind: 'page', html: plainPage('About', '<p style="color:#b5b0a8">Bakers since 1998</p>', 'about') },
      { path: '/faq/', name: 'FAQ', kind: 'page', html: plainPage('Questions', '<a href="/contact/">here</a>', 'faqs') },
      { path: '/updates/', name: 'Updates', kind: 'page', html: plainPage('Updates') },
      { path: '/contact/', name: 'Contact', kind: 'page', html: plainPage('Contact', '<input type="text">', 'contact') },
      { path: '/updates/summer-hours/', name: 'Summer hours', kind: 'post', html: plainPage('Summer hours', PIC) },
      { path: '/privacy/', name: 'Privacy', kind: 'small', html: HEAD + '<main id="main"><p>Privacy</p></main>' + FOOT },
    ];
    const BUILT_IN = { pages: [], drawn: planted, api: { '/posts': { data: [POST] }, '/faqs': { data: [{ id: 'f1', question: 'Parking?', answer: 'Yes', is_visible: true }] } } };
    test('Services, About, FAQ, Contact, an update and Privacy are each on the list', async ({ page }) => {
      await mount(page, BUILT_IN);
      await openCheck(page);
      expect((await sheet(page).locator('.ue-where').allTextContents()).sort()).toEqual(['About · About', 'Contact · Contact', 'FAQ · Questions', 'Privacy', 'Summer hours · Summer hours', 'What we make · Services'].sort());
      await expect(sheet(page).locator('#ueChips')).toContainText('6 to fix');
      await expect(sheet(page)).not.toContainText('Nothing to fix');
    });
    test('a row’s button opens that page on the canvas, an update in its writing screen, and Privacy in Preview', async ({ page }) => {
      await mount(page, BUILT_IN);
      const press = async (where: RegExp) => { await openCheck(page); await sheet(page).locator('.ue-row', { has: page.locator('.ue-where', { hasText: where }) }).getByRole('button').click(); await expect(sheet(page)).toBeHidden(); };
      await press(/^What we make/);
      await expect.poll(() => page.evaluate('DC_PAGE')).toBe('~menu');
      await press(/^FAQ/);
      await expect.poll(() => page.evaluate('DC_PAGE')).toBe('~faq');
      await press(/^Contact/);
      await expect.poll(() => page.evaluate('DC_PAGE')).toBe('~contact');
      await press(/^Privacy/);
      await expect(page.locator('#stage')).toHaveClass(/\bon\b/);
      await expect(page.frameLocator('#previewFrame').getByText('Privacy')).toBeVisible();
      await page.locator('#btnStageClose').click();
      await press(/^Summer hours/);
      await expect(page.getByRole('textbox', { name: /title/i }).first()).toHaveValue('Summer hours');
    });
    test('nothing wrong anywhere says so, about every page', async ({ page }) => {
      const { saves } = await mount(page, { ...BUILT_IN, drawn: () => planted().map((p) => ({ ...p, html: plainPage(p.name) })) });
      await openCheck(page);
      await expect(sheet(page).locator('.ue-none')).toHaveText('Nothing to fix on any page of your draft.');
      await expect(sheet(page).locator('.ue-when').first()).toContainText(': all 8 pages.');
      await expect.poll(() => saves.find((s) => s.last)?.last).toEqual({ fix: 0, passed: 48, worst: '', read: 8, pages: 8 });
    });
    test('a problem in the footer is one thing to fix, said once', async ({ page }) => {
      const faint = '<footer><p style="color:#b5b0a8">Marlow’s Kitchen</p></footer></body></html>';
      await mount(page, { ...BUILT_IN, drawn: () => planted().map((p) => ({ ...p, html: plainPage(p.name).replace(FOOT, faint) })) });
      await openCheck(page);
      expect(await sheet(page).locator('.ue-where').allTextContents()).toEqual(['Every page · The foot of the page']);
      await expect(sheet(page).locator('#ueChips')).toContainText('1 to fix');
      await sheet(page).getByRole('button', { name: /^Pick colours/ }).click();
      await expect(page.locator('#settingsPanel')).toHaveAttribute('data-mode', 'styles');
      expect(await page.evaluate('DC_PAGE')).toBe('');
    });
  });

  test('a tick is kept with the site and the count follows; one that doesn’t save goes back', async ({ page }) => {
    const { saves } = await mount(page);
    await openCheck(page);
    const box = sheet(page).getByLabel('Videos have captions');
    await box.check();
    await expect.poll(() => saves.find((s) => s.ticks)?.ticks).toEqual({ captions: true });
    await expect(sheet(page).locator('#ueChips')).toContainText('2 for you to check');
    await sheet(page).getByRole('button', { name: 'Done' }).click();
    await openCheck(page);
    await expect(sheet(page).getByLabel('Videos have captions')).toBeChecked();
  });

  test('a tick that fails to save is put back and says so', async ({ page }) => {
    await mount(page, { tickFails: true });
    await openCheck(page);
    const box = sheet(page).getByLabel('The site still reads well zoomed to 200%');
    await box.click();
    await expect(box).not.toBeChecked();
    await expect(sheet(page).locator('#ueChips')).toContainText('3 for you to check');
  });

  test('Pick colours goes to the page and opens the section’s Style tab with the faint pair marked', async ({ page }) => {
    await mount(page);
    await openCheck(page);
    await sheet(page).getByRole('button', { name: /^Pick colours/ }).click();
    await expect(sheet(page)).toBeHidden();
    await expect.poll(() => page.evaluate('DC_PAGE')).toBe('about-sections');
    await expect(page.locator('#inspectorSeg [data-itab="style"]')).toHaveAttribute('aria-selected', 'true');
    expect(await page.evaluate('BLOCKS_WORK[BLOCK_SOLO].title')).toBe('Our team');
    const note = page.locator('.ue-faint');
    await expect(note).toContainText('These words are too faint on this background');
    await expect(note).toContainText(/\d\.\d to 1 now\. Any background below with a tick reads easily\./);
    const rated = page.locator('.ins-swatches.ue-rated .ins-sw[data-ratio]');
    expect(await rated.count()).toBeGreaterThan(2);
    const dark = page.locator('.ins-swatches.ue-rated .ins-sw[data-ok="1"]').first();
    await expect(dark).toHaveAttribute('aria-label', /, \d+\.\d to 1, easy to read$/);
    await dark.click();
    await expect(page.locator('.ue-faint.ok')).toContainText('These words read easily now');
    // another section's Style tab says nothing
    await page.evaluate(() => (window as any).eeEditBlock(0, 'style'));
    await expect(page.locator('.ue-faint')).toHaveCount(0);
  });

  test('Rename opens that page’s settings; Describe them and Change words open the section', async ({ page }) => {
    await mount(page);
    await openCheck(page);
    await sheet(page).getByRole('button', { name: /^Rename/ }).click();
    await expect.poll(() => page.evaluate('DC_PAGE')).toBe('new-page');
    await expect(page.getByLabel('Page name').first()).toHaveValue('New page');
    await page.keyboard.press('Escape');
    await openCheck(page);
    await sheet(page).getByRole('button', { name: /^Describe them/ }).click();
    await expect.poll(() => page.evaluate('DC_PAGE')).toBe('');
    await expect.poll(() => page.evaluate('BLOCKS_WORK[BLOCK_SOLO] && BLOCKS_WORK[BLOCK_SOLO].type')).toBe('gallery');
    await expect(page.locator('#inspectorSeg [data-itab="content"]')).toHaveAttribute('aria-selected', 'true');
    await openCheck(page);
    await sheet(page).getByRole('button', { name: /^Change words/ }).click();
    await expect.poll(() => page.evaluate('BLOCKS_WORK[BLOCK_SOLO] && BLOCKS_WORK[BLOCK_SOLO].type')).toBe('title');
  });

  test('Check again reads the draft afresh: described photos leave the list', async ({ page }) => {
    let described = false;
    await mount(page, { described: () => described });
    await openCheck(page);
    expect((await titles(page))[0]).toBe('2 photos have no description');
    described = true;
    await sheet(page).getByRole('button', { name: 'Check again' }).click();
    await expect(sheet(page).locator('#ueChips')).toContainText('3 to fix');
    expect(await titles(page)).not.toContain('2 photos have no description');
  });

  // builder item 864: a big site comes in parts; when one doesn't come, its pages are named
  test('pages that can’t be read are named, not guessed', async ({ page }) => {
    const { asks, saves } = await mount(page, { stopsAt: 2 });
    await openCheck(page);
    await expect(sheet(page)).toContainText('About, Contact, New page and Privacy couldn’t be read just now. Check again in a moment.');
    expect(await titles(page)).not.toContain('Words too faint for their background');
    await expect(sheet(page)).not.toContainText('on any page');
    await expect(sheet(page).locator('.ue-when').first()).toContainText(': 2 of 6 pages.');
    await expect(chips(page)).toHaveText(['3 to fix', '2 of 6 pages read', '3 for you to check', '10 passed']);
    expect(asks).toEqual(['draft 0', 'draft 2']);
    await expect.poll(() => saves.find((s) => s.last)?.last).toMatchObject({ read: 2, pages: 6 });
  });

  test('nothing found on the pages that were read isn’t called nothing on any page', async ({ page }) => {
    await mount(page, { stopsAt: 2, drawn: () => drawn().filter((p) => p.name !== 'New page').map((p) => ({ ...p, html: plainPage(p.name) })) });
    await openCheck(page);
    await expect(sheet(page).locator('.ue-none')).toHaveText('Nothing to fix on the 2 pages that were read.');
    // review of item 864 (Dec 22): a green “Nothing to fix” stood over pages nobody had read
    await expect(chips(page)).toHaveText(['2 of 5 pages read', '3 for you to check', '12 passed']);
    await expect(sheet(page).locator('#ueChips .good')).toHaveCount(0);
    await sheet(page).getByRole('button', { name: 'Done' }).click();
    await page.locator('#dcBtnPublish:visible, #btnPublish:visible, #dockPublish:visible').first().click();
    await expect(page.locator('#ueRit small')).toHaveText('Nothing to fix on 2 of 5 pages · 3 to check yourself');
    await expect(page.locator('#ueRit .ue-rit-ic')).toBeVisible();
    await expect(page.locator('#ueRit .ue-rit-ic')).not.toHaveClass(/\bok\b/);
  });

  test('the Publish card’s mark is green only once every page was read and nothing is left', async ({ page }) => {
    const plain = () => drawn().filter((p) => p.name !== 'New page').map((p) => ({ ...p, html: plainPage(p.name) }));
    await mount(page, { drawn: plain });
    const mark = page.locator('#ueRit .ue-rit-ic'), says = page.locator('#ueRit small'), publish = page.locator('#dcBtnPublish:visible, #btnPublish:visible, #dockPublish:visible').first();
    const green = /\bok\b/, shut = async () => { await page.evaluate(() => (window as any).closeRitual()); await expect(page.locator('#ritualWrap')).not.toHaveClass(/\bon\b/); };
    // while it reads, and when it doesn't finish
    let answer = () => {}; const held = new Promise<void>((go) => { answer = go; });
    await page.route(/\/preview\?.*list=1/, async (route) => { await held; await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'no' }) }); });
    await publish.click();
    await expect(says).toHaveText('Checking your draft…');
    await expect(mark).not.toHaveClass(green);
    answer();
    await expect(says).toHaveText('The check didn’t finish. Review runs it again.');
    await expect(mark).not.toHaveClass(green);
    await shut(); await page.unroute(/\/preview\?.*list=1/);
    // the pages came and none could be read
    await page.evaluate(() => { const a = (window as any).DDSA11Y; a.kept = a.checkDocument; a.checkDocument = () => { throw new Error('no'); }; });
    await publish.click();
    await expect(says).toHaveText('No pages could be read just now · 3 to check yourself');
    await expect(mark).not.toHaveClass(green);
    await page.locator('#ueRit').getByRole('button', { name: /^Review/ }).click();
    await expect(chips(page)).toHaveText(['0 of 5 pages read', '3 for you to check']);
    // and once they all are
    await page.evaluate(() => { const a = (window as any).DDSA11Y; a.checkDocument = a.kept; });
    await sheet(page).getByRole('button', { name: 'Check again' }).click();
    await expect(chips(page)).toHaveText(['Nothing to fix', '3 for you to check', '30 passed']);
    await expect(sheet(page).locator('#ueChips .good')).toHaveCount(2);
    await sheet(page).getByRole('button', { name: 'Done' }).click();
    await publish.click();
    await expect(says).toHaveText('Nothing to fix · 3 to check yourself');
    await expect(mark).toHaveClass(green);
  });

  test('the Publish card says how many are left, never waits on them, and Review opens the list', async ({ page }) => {
    await mount(page);
    await page.locator('#dcBtnPublish:visible, #btnPublish:visible, #dockPublish:visible').first().click();
    const row = page.locator('#ueRit');
    await expect(row).toContainText('Usable by everyone');
    await expect(row.locator('small')).toHaveText('4 things to fix · 3 to check yourself');
    await expect(page.locator('#ritActions .pubbtn')).toBeEnabled();
    await expect(page.locator('#ritActions .pubbtn')).toHaveText('Publish these 2 changes');
    await row.getByRole('button', { name: /^Review/ }).click();
    await expect(sheet(page).locator('#ueChips')).toContainText('4 to fix');
    await expect(page.locator('#ritualWrap')).not.toHaveClass(/\bon\b/);
  });

  // builder item 1227: the card opens beside the page and its own check began by closing the words somebody had just opened
  // there, so what they typed next went nowhere and nothing said so
  test('words being typed on the page beside the Publish card stay open when the card’s own check starts', async ({ page }) => {
    test.skip(page.viewportSize()!.width < 761, 'on a phone the card covers the page');
    const titles: string[] = [];   // the heading, in each save of Home's sections
    page.on('request', (r) => { if (r.method() === 'PUT' && /\/presence\/settings\b/.test(r.url())) { const b = r.postDataJSON()?.blocks; if (b) titles.push(b[0].title); } });
    let come = () => {}; const held = new Promise<void>((go) => { come = go; });
    await page.route('**/a11y-check.js*', async (route) => { await held; await route.fallback(); });
    const { asks } = await mount(page);
    await page.locator('#dcBtnPublish').click();
    await expect(page.locator('#ritualWrap.as-card')).toBeVisible();
    await expect(page.locator('#ueRit small')).toHaveText('Checking your draft…');
    const heading = page.frameLocator('#designPreview').locator('#a [data-dds-field="title"]');
    await heading.focus();
    await page.keyboard.press('Enter');
    await expect(heading).toHaveAttribute('contenteditable', /true|plaintext-only/);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('Warm bread');
    come();
    await expect.poll(() => asks.length, { message: 'the check is past its start and reads the draft' }).toBe(1);
    await page.keyboard.insertText(' from six');
    await expect(heading).toHaveText('Warm bread from six');
    await page.keyboard.press('Enter');
    await expect.poll(() => titles[titles.length - 1], { timeout: 6000 }).toBe('Warm bread from six');
    await expect(page.locator('#ueRit small')).toHaveText('4 things to fix · 3 to check yourself');
  });

  test('Site health shows the same list from the last check, and opens it', async ({ page }) => {
    await mount(page, { kept: { ticks: { photo_words: false, zoom: false, captions: true }, last: { at: '2026-11-12T10:42:00.000Z', fix: 4, passed: 32, worst: '2 photos on Home have no description.', read: 6, pages: 6 } } });
    await page.evaluate(() => (window as any).go('search'));
    const block = page.locator('#ueHealth');
    await expect(block).toContainText('Usable by everyone');
    await expect(block.locator('.hb-chip')).toHaveText('4 to fix');
    await expect(block).toContainText('Worst first: 2 photos on Home have no description.');
    await block.getByRole('button', { name: 'Open the check in the editor' }).click();
    await expect(sheet(page).locator('#ueChips')).toContainText('2 for you to check');
  });

  // builder item 864: what the last check kept says how many pages it read; one from before then read only some
  for (const [name, last, words, button] of [
    ['a check of every page', { fix: 0, passed: 48, worst: '', read: 8, pages: 8 }, 'Nothing to fix on any page when the draft was last checked.', 'Open the check in the editor'],
    ['a check that missed some', { fix: 0, passed: 36, worst: '', read: 6, pages: 8 }, 'Nothing to fix on the 6 of 8 pages read at the last check.', 'Check every page'],
    ['a check from before every page was read', { fix: 0, passed: 14, worst: '' }, 'Nothing to fix on Home and the pages you added at the last check. It reads every page now.', 'Check every page'],
  ] as Array<[string, Record<string, unknown>, string, string]>) {
    test(`Site health is honest about ${name}`, async ({ page }) => {
      await mount(page, { kept: { ticks: { photo_words: true, zoom: true, captions: true }, last: { at: '2026-11-12T10:42:00.000Z', ...last } as Kept['last'] } });
      await page.evaluate(() => (window as any).go('search'));
      await expect(page.locator('#ueHealth .note')).toHaveText(words);
      await page.locator('#ueHealth').getByRole('button', { name: button }).click();
      await expect(sheet(page).locator('#ueChips')).toContainText('4 to fix');
    });
  }

  test('before any check, Site health offers one', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => (window as any).go('search'));
    await expect(page.locator('#ueHealth')).toContainText('Not checked yet.');
    await expect(page.locator('#ueHealth').getByRole('button', { name: 'Check now' })).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`the list and the marked Style tab pass the accessibility scan in ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await mount(page);
      await openCheck(page);
      const list = await new AxeBuilder({ page }).include('.ue-sheet').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(list.violations.filter((v) => ['serious', 'critical'].includes(v.impact || '')).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message || '')).join(' | ')}`)).toEqual([]);
      await sheet(page).getByRole('button', { name: /^Pick colours/ }).click();
      await expect(page.locator('.ue-faint')).toBeVisible();
      // the panel fades in; a scan mid-fade reads blended colours, so it waits for the fade to end
      await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)));
      const tab = await new AxeBuilder({ page }).include('.ue-faint').include('.ins-swatches.ue-rated').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(tab.violations.filter((v) => ['serious', 'critical'].includes(v.impact || '')).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message || '')).join(' | ')}`)).toEqual([]);
    });
  }
});
