import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';
import { mountCanvas, draftVersion, pageMenu, PAGE_HTML, BLOCKS, SECTIONS, META } from './helpers/editor';
import { describeChanges } from '../../supabase/functions/presence/lib/diff.ts';

// The small slips of Dec 21 2026, in the editor and Files: builder items 854 and 858. Every name here is invented.

const DOT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fulfil = (route: Route, data: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ data }) });
const section = (type: string, i: number, inner: string, sid = type) => `<section data-dds-sid="${sid}" data-dds-key="block_${sid}" data-dds-src="${i}" class="block block-${type}">${inner}</section>`;
const metaOf = (sids: string[]) => ({ blocks: sids.map((sid, i) => ({ sid, key: `block_${sid}`, src_index: i })), pages: {} });
const edit = (page: Page, bi: number) => page.evaluate((i) => (window as any).eeEditBlock(i), bi);
type Block = Record<string, any>;
test.beforeEach(({ page }) => pinClock(page));   // the dates below are read against one day, whenever this runs
const lastBlocks = (puts: Array<Record<string, unknown>>) => [...puts].reverse().find((p) => Array.isArray(p.blocks))?.blocks as Block[] | undefined;

test.describe('builder 854: the Download section’s picker is for files', () => {
  const PDF = { id: 'pdf1', alt_text: 'Price list', mime: 'application/pdf', thumb: 'https://files.example/price-list.pdf', used_by: ['the Download section on your Home page'] };
  const PHOTO = { id: 'pic1', alt_text: 'The front lawn', mime: 'image/jpeg', thumb: DOT, used_by: [] };
  test('a PDF shows as a file, the words say files, and a PDF can be uploaded there', async ({ page }) => {
    const media: Block[] = [PHOTO, PDF], sent: Block[] = [], names: Block[] = [];
    const { puts } = await mountCanvas(page, {
      html: PAGE_HTML(section('download', 0, '<h2 data-dds-field="title">Our prices</h2>')),
      settings: { blocks: [{ type: 'download', title: 'Our prices', file_id: 'pdf1' }], section_meta: metaOf(['download']) },
      beforeGoto: async (p) => {
        await p.route('**/functions/v1/presence/media*', (r) => fulfil(r, media));
        await p.route('**/functions/v1/presence/media/upload-url', (r) => { sent.push(r.request().postDataJSON()); media.unshift({ id: 'pdf2', alt_text: 'Summer menu', mime: 'application/pdf', thumb: null, used_by: [] }); return fulfil(r, { media_id: 'pdf2', upload_url: 'https://files.example/put' }); });
        await p.route('**/functions/v1/presence/assets/pdf2', (r) => { names.push(r.request().postDataJSON()); return fulfil(r, { ok: true }); });
        await p.route('https://files.example/**', (r) => r.fulfill({ status: r.request().method() === 'PUT' ? 200 : 400, body: '' }));
      },
    });
    await edit(page, 0);
    const card = page.locator('#blocksCard'), sheet = page.locator('#pickerScrim');
    await expect(card.getByRole('button', { name: 'Change file' })).toBeVisible();
    await expect(card.locator('img[src*="price-list"]')).toHaveCount(0);   // the panel's own small picture of it
    await card.getByRole('button', { name: 'Change file' }).click();
    await expect(sheet.locator('#pickTitle')).toHaveText('Choose a file');
    await expect(sheet.locator('#pickTabMine')).toHaveText('Your files');
    await expect(sheet.locator('#pickTabStock')).toBeHidden();
    await expect(sheet.getByRole('button', { name: '＋ Upload a file' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'No file', exact: true })).toBeVisible();
    await expect(sheet).not.toContainText(/photos|photograph/i, { useInnerText: true });
    const tile = sheet.locator('.mcell', { hasText: 'Price list' });
    await expect(tile.locator('img')).toHaveCount(0);
    await expect(tile.locator('svg')).toBeVisible();
    await expect(tile.locator('.badge')).toHaveText('PDF');
    await sheet.locator('#pickUploadIn').setInputFiles({ name: 'Summer menu.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(sheet).toBeHidden();
    await expect(page.locator('dialog[open]')).toHaveCount(0);   // a file has a name, nothing to describe
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ mime: 'application/pdf', alt_text: 'Summer menu' });
    expect(names).toEqual([{ name: 'Summer menu' }]);   // its name in Files
    await expect.poll(() => lastBlocks(puts)?.[0].file_id).toBe('pdf2');
    // a photo's place reads as before
    await page.evaluate(() => (window as any).openPicker(() => {}));
    await expect(sheet.locator('#pickTitle')).toHaveText('Choose a photograph');
    await expect(sheet.locator('#pickTabMine')).toHaveText('Your photos');
    await expect(sheet.locator('#pickTabStock')).toBeVisible();
    await expect(sheet.getByRole('button', { name: '＋ Upload photos' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'No photograph' })).toBeVisible();
  });
});

test.describe('builder 854: Replace in Files, and its undo, stay on the file', () => {
  const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
  const file = (n: number, name: string, over: Block = {}): Block => ({ id: id(n), name, alt_text: name, metadata: { title: name }, created_at: new Date(Date.now() - n * 60000).toISOString(), tags: [], asset_status: 'approved', state: 'approved', favorite: false, in_use: true, kind: 'image', mime: 'image/png', bytes: 1200, width: 10, height: 10, ...over });
  async function open(page: Page, old: Block) {
    const one = file(1, 'Team photo'), three = file(3, 'Van');
    const s = { list: [one, old, three] as Block[], uploads: [] as Block[], names: [] as Block[] };
    const all = () => new Map(s.list.map((a) => [a.id, a]));
    const detail = (a: Block) => ({ asset: a, usage: [], usage_complete: true, versions: a.metadata.replaces ? { has_history: true, prior: { id: a.metadata.replaces, name: old.name } } : { has_history: false, prior: null }, summary: { headline: '' } });
    await installApp(page, { api: { '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } } } as never });
    await page.route(/\/presence\/assets\?/, (r) => fulfil(r, { assets: s.list, total: 3, shown: 3, policy: 'immediate' }));
    await page.route('**/functions/v1/presence/media/upload-url', (r) => { s.uploads.push(r.request().postDataJSON()); return fulfil(r, { media_id: id(9), upload_url: 'https://files.example/put' }); });
    await page.route('https://files.example/**', (r) => r.fulfill({ status: 200, body: '' }));
    await page.route(/\/presence\/assets\/aaaaaaaa-[^/?]+$/, (r) => {
      const at = r.request().url().split('/').pop()!;
      if (r.request().method() === 'PATCH') { s.names.push({ id: at, ...r.request().postDataJSON() }); return fulfil(r, { ok: true }); }
      const a = all().get(at); return a ? fulfil(r, detail(a)) : r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });
    await page.route(`**/functions/v1/presence/assets/${old.id}/replace`, (r) => {   // as the server does: the new row, its own title if it has one, first in the list
      const named = s.names.find((n) => n.id === id(9)), up = s.uploads[0], title = named?.name || old.metadata.title;
      s.list = [file(0, title || up.alt_text, { id: id(9), alt_text: up.alt_text, metadata: { title, replaces: old.id } }), one, three];
      return fulfil(r, { ok: true, pending: false, requires_publish: true });
    });
    await page.route(`**/functions/v1/presence/assets/${id(9)}/rollback`, (r) => { s.list = [one, old, three]; return fulfil(r, { ok: true, requires_publish: true }); });
    await page.goto('/files.html');
    await page.locator(`[data-open="${old.id}"]`).click();
    await expect(page.locator('#panel .ptitle')).toHaveText(old.name);
    return s;
  }
  const replaceWith = async (page: Page, name: string) => {
    await page.locator('#replacer').setInputFiles({ name, mimeType: 'image/png', buffer: PNG });
    await page.locator('dialog[open]').getByRole('button', { name: 'Replace' }).click();
  };
  const marked = (page: Page) => page.locator('.tile.cur,tr.cur').evaluateAll((ts) => ts.map((t) => (t as HTMLElement).dataset.open));

  test('a file still under its file name takes the new one’s, and its outline goes with it', async ({ page }) => {
    const s = await open(page, file(2, 'photo-first-green'));
    await replaceWith(page, 'photo-second-orange.png');
    const panel = page.locator('#panel');
    await expect(panel.locator('.ptitle')).toHaveText('photo-second-orange');
    await expect(panel.locator('#f-alt')).toHaveValue('photo-second-orange');
    await expect(panel).toContainText('This is still the file name.');
    await expect.poll(() => marked(page)).toEqual([id(9)]);
    expect(s.uploads[0].alt_text).toBe('photo-second-orange');
    // and back again, with its own name
    await panel.getByRole('button', { name: 'Undo replace' }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Restore' }).click();
    await expect(panel.locator('.ptitle')).toHaveText('photo-first-green');
    await expect.poll(() => marked(page)).toEqual([id(2)]);
    await panel.getByRole('button', { name: 'Close file details' }).click();
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest<HTMLElement>('[data-open]')?.dataset.open)).toBe(id(2));   // the keyboard's place too, on the row or its name
  });

  test('words someone wrote stay, and the panel says to check them', async ({ page }) => {
    const s = await open(page, file(2, 'Our logo', { alt_text: 'A green leaf beside our name' }));
    await replaceWith(page, 'logo-v2.png');
    const panel = page.locator('#panel');
    await expect(panel.locator('.ptitle')).toHaveText('Our logo');
    await expect(panel.locator('#f-alt')).toHaveValue('A green leaf beside our name');
    await expect(panel).toContainText('It kept the old file’s name and description. If it shows something else now, change them here.');
    await expect.poll(() => marked(page)).toEqual([id(9)]);
    expect(s.names).toEqual([]);
  });

  test('a camera’s name takes the place of nothing, and says less than the old one', async ({ page }) => {
    const s = await open(page, file(2, 'Front window'));
    await replaceWith(page, 'IMG_4021.png');
    const panel = page.locator('#panel');
    await expect.poll(() => marked(page)).toEqual([id(9)]);
    await expect(panel.locator('.ptitle')).toHaveText('Front window');
    await expect(panel.locator('#f-alt')).toHaveValue('Front window');
    await expect(panel).toContainText('It kept the old file’s name and description. If it shows something else now, change them here.');
    expect([s.uploads[0].alt_text, s.names]).toEqual(['Front window', []]);
    // what phones and cameras call a photo, and names that only look a little like it
    const camera = (names: string[]) => page.evaluate((l) => l.filter((n) => (0, eval)('cameraName')(n)), names);
    const THEIRS = ['IMG_4021', 'IMG_E4021', 'IMG-20261221-WA0001', 'DSC_0042', 'DSC00042', 'PXL_20261221_101010', 'Screenshot 2026-12-21 at 9.41.00 AM', '20261221_101010', 'image', 'FullSizeRender', '3F2504E0-4F89-11D3-9A0C-0305E82C3301'];
    expect(await camera([...THEIRS, 'Front window', 'Photo of the front window', 'Imagine', 'Picture frames', 'Images for spring', 'logo-v2'])).toEqual(THEIRS);
  });
});

test.describe('builder 854: a date typed into Until', () => {
  const SHOWN = PAGE_HTML(section('richtext', 0, '<h2 data-dds-field="title">Holiday hours</h2><div data-dds-field="body" data-dds-md="1"><p>Closed on the 25th.</p></div>'));
  const blocks = [{ type: 'richtext', title: 'Holiday hours', body: 'Closed on the 25th.' }];
  test('is saved once, whole, and the box keeps the keyboard', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'desktop-chromium', 'digits typed into a date box, on a computer');
    const { puts } = await mountCanvas(page, { html: SHOWN, settings: { blocks, section_meta: metaOf(['richtext']) } });
    await page.evaluate(() => (window as any).eeEditBlock(0, 'when'));
    const until = page.locator('#blocksCard').getByLabel('Until');
    const saved = () => puts.map((p) => (p.blocks as Block[] | undefined)?.[0].show_until).filter(Boolean);
    await until.focus();
    await page.keyboard.type('12212026', { delay: 60 });
    await expect(until).toHaveValue('2026-12-21');
    await expect(until).toBeFocused();
    await expect.poll(() => saved().at(-1)).toMatch(/^2026-12-21/);
    expect(saved().filter((d) => !String(d).startsWith('2026'))).toEqual([]);
    await expect(page.locator('#blocksCard')).toContainText(/2026-12-21|Dec 21/);
    // a year typed as two digits is this century's, once the box is left
    await page.locator('#blocksCard').getByLabel('Show from').focus(); await until.focus();   // back to the month
    await page.keyboard.type('010527', { delay: 60 });
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    await expect(until).toHaveValue('2027-01-05');
    await expect.poll(() => saved().at(-1)).toMatch(/^2027-01-05/);
    // a year left unfinished goes back to the one the box held
    await page.locator('#blocksCard').getByLabel('Show from').focus(); await until.focus();
    await page.keyboard.type('0203202', { delay: 60 });
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    await expect(until).toHaveValue('2027-02-03');
    expect(saved().filter((d) => !/^202[67]/.test(String(d)))).toEqual([]);
  });
});

test.describe('builder 854: a page whose own sections don’t show today', () => {
  test('names them and opens them, instead of "Start building your page"', async ({ page }) => {
    const { frame } = await mountCanvas(page, { html: PAGE_HTML(''), settings: { blocks: [{ type: 'richtext', title: 'Holiday hours', body: 'Closed.', show_until: '2020-12-25T23:59:59.999Z' }], section_meta: metaOf(['richtext']) } });
    const zone = frame.locator('.dc-emptyzone');
    await expect(zone).toBeVisible();
    await expect(zone).not.toContainText('Start building your page');
    await expect(zone).toContainText('The section you added doesn’t show right now');
    await zone.getByRole('button', { name: 'Open “Holiday hours”' }).click();
    await expect(page.locator('#settingsPanel')).toHaveClass(/\bon\b/);
    await expect(page.locator('#blocksCard').getByLabel('Until')).toHaveValue('2020-12-25');
  });
  test('a page with no sections still starts there', async ({ page }) => {
    const { frame } = await mountCanvas(page, { html: PAGE_HTML(''), settings: { blocks: [], section_meta: metaOf([]) } });
    await expect(frame.locator('.dc-emptyzone')).toContainText('Start building your page');
  });
});

test.describe('builder 854: the bar, once the latest is loaded', () => {
  test('no longer says "Not saved" of words that were set aside', async ({ page }) => {
    let v: Awaited<ReturnType<typeof draftVersion>>;
    await mountCanvas(page, { beforeGoto: async (p) => { v = await draftVersion(p); } });
    const bar = page.locator('#dcWhisper');
    await edit(page, 0);
    v!.someoneElse();
    await page.locator('#blocksCard').getByPlaceholder('Subtitle (optional)').fill('Mine');
    await page.locator('#blocksCard').getByPlaceholder('Subtitle (optional)').blur();
    await expect(bar).toHaveText(/^Not saved/);
    await page.locator('.dds-toast').getByRole('button', { name: 'Load the latest' }).click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Loaded the latest version.' })).toBeVisible();
    await expect(bar).toHaveText('Everything saved');
  });
});

test.describe('builder 854: Escape over a section’s panel', () => {
  test('closes the photo picker first, then the panel', async ({ page }) => {
    await mountCanvas(page, { html: PAGE_HTML(section('gallery', 0, '<h2 data-dds-field="title">Our work</h2>')), settings: { blocks: [{ type: 'gallery', title: 'Our work', image_ids: [] }], section_meta: metaOf(['gallery']) } });
    await edit(page, 0);
    const picker = page.locator('#pickerScrim'), panel = page.locator('#settingsPanel');
    await page.locator('#blocksCard').getByRole('button', { name: '+ Add photos' }).click();
    await expect(picker).toHaveClass(/\bon\b/);
    await page.keyboard.press('Escape');
    await expect(picker).not.toHaveClass(/\bon\b/);
    await expect(panel).toHaveClass(/\bon\b/);
    await page.keyboard.press('Escape');
    await expect(panel).not.toHaveClass(/\bon\b/);
  });
});

test.describe('builder 854: New site for a customer with no business name', () => {
  const CID = 'cccccccc-0000-4000-8000-000000000001';
  test('says their name once', async ({ page }) => {
    const nav = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
    await installApp(page, { api: {
      '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav, plan_key: 'agency', upsell: null } },
      '/agency/sites': { data: [], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90, room: { used: 2, limit: 25, full: false } },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
      '/agency/designs': { data: { designs: [], kinds: [] } }, '/agency/kits': { data: [] },
      [`/sales/customers/${CID}`]: { data: { client_id: CID, business_name: 'Dana Field', person: { name: 'Dana Field' }, offers: { create_website: true } } },
    } as never });
    await page.goto(`/sites.html?for=${CID}`);
    const dlg = page.locator('#newDlg');
    await expect(dlg.locator('#newHead')).toHaveText('New website for Dana Field');
    await expect(dlg.locator('#new-for-who')).toHaveText('Dana Field');
    await expect(dlg.locator('.stop p')).toHaveText('For your customer. Nothing is published, and nobody is emailed.');
  });
});

test.describe('builder 854: the words on a section’s own buttons', () => {
  test('"Add an event" and "Add an area"', async ({ page }) => {
    const blocks = [{ type: 'events', title: 'What’s on', items: [{ name: 'Open day', date: '2030-05-01' }] }, { type: 'service_areas', title: 'Where we go', areas: ['Burbank'] }, { type: 'features', title: 'Why us', items: [{ title: 'Fast', text: 'Very' }] }];
    const { frame } = await mountCanvas(page, { html: PAGE_HTML(blocks.map((b, i) => section(b.type, i, `<h2 data-dds-field="title">${b.title}</h2>`)).join('')), settings: { blocks, section_meta: metaOf(blocks.map((b) => b.type)) } });
    const says = async (bi: number, words: string) => {
      await edit(page, bi);
      await expect(page.locator('#blocksCard').getByRole('button', { name: '+ ' + words })).toBeVisible();
      await page.evaluate(() => (window as any).closeSettingsPanel());
      const add = frame.locator('#dds-dc-bar .dc-addblk'), label = `${words} to this section`;
      await expect(async () => {   // opening its panel can bring its toolbar up already, over the section's middle, as on an iPad
        if ((await add.count()) && (await add.getAttribute('aria-label')) === label) return;
        await frame.locator('#main > .block').nth(bi).click({ timeout: 1500 });
        expect(await add.getAttribute('aria-label', { timeout: 1500 })).toBe(label);
      }).toPass();
    };
    await says(0, 'Add an event');
    await says(1, 'Add an area');
    await says(2, 'Add a feature');
  });
});

test.describe('builder 854: Layers calls a section by its heading', () => {
  test('its kind goes under it, and a section with no heading goes by its kind', async ({ page }) => {
    const blocks = [{ type: 'richtext', title: 'Our story', body: 'We began in 2011.' }, { type: 'richtext', body: 'No heading here.' }, { type: 'stack', items: [{ kind: 'heading', text: 'Come and see us' }, { kind: 'text', text: 'Any day.' }] }];
    await mountCanvas(page, { html: PAGE_HTML(section('richtext', 0, '<h2 data-dds-field="title">Our story</h2>') + section('richtext', 1, '<p>No heading here.</p>', 'richtext-2') + section('stack', 2, '<h2 data-dds-item="0">Come and see us</h2><p data-dds-item="1">Any day.</p>')), settings: { blocks, section_meta: metaOf(['richtext', 'richtext-2', 'stack']) } });
    await page.evaluate(() => (window as any).openTrayPanel('contents'));
    const rows = page.locator('#designTreeList .dc-tree-row.block');
    await expect(rows.locator('.dc-tree-name')).toHaveText(['Our story', 'Text box', 'Come and see us']);
    await expect(rows.nth(0).locator('.dc-tree-meta')).toHaveText('Text box');
    await expect(rows.nth(2).locator('.dc-tree-meta')).toHaveText('Blocks');
    // the Notes list names them the same way
    await page.evaluate(() => (window as any).closeTrayPanel());
    expect(await page.evaluate(() => [0, 1, 2].map((i) => (window as any).dcBlockName(i)))).toEqual(['Our story', 'Text box', 'Come and see us']);
  });
  test('and so do the ones under "Not on the page now"', async ({ page }) => {
    const gone = { show_until: '2020-12-25T23:59:59.999Z' }, blocks = [...BLOCKS, { type: 'richtext', title: 'Our story', body: 'We began in 2011.', ...gone }, { type: 'richtext', body: 'No heading here.', ...gone }, { type: 'stack', items: [{ kind: 'heading', text: 'Come and see us' }], ...gone }];
    await mountCanvas(page, { settings: { blocks, section_meta: META } });
    await page.evaluate(() => (window as any).openTrayPanel('contents'));
    await expect(page.locator('#designTreeList')).toContainText('Not on the page now');
    await expect(page.locator('#designTreeList .dc-tree-row.off .dc-tree-name')).toHaveText(['Our story', 'Text box', 'Come and see us']);
  });
});

test.describe('builder 854: a Table of contents has Show on', () => {
  test('it can be left off phones, and keeps that when its heading changes', async ({ page }) => {
    const BL: Block[] = [{ type: 'toc', title: 'On this page' }, { type: 'title', title: 'What we do' }, { type: 'title', title: 'Where we work' }];
    const html = PAGE_HTML(section('toc', 0, '<h2 data-dds-field="title">On this page</h2>') + section('title', 1, '<h2>What we do</h2>') + section('title', 2, '<h2>Where we work</h2>', 'title_2'));
    const { puts } = await mountCanvas(page, { html, settings: { blocks: BL, section_meta: metaOf(['toc', 'title', 'title_2']) } });
    await edit(page, 0);
    const card = page.locator('#settingsPanel');
    await card.getByRole('tab', { name: 'When' }).click();
    await card.getByRole('button', { name: 'Desktop only' }).click();
    await expect.poll(() => lastBlocks(puts)?.[0]).toEqual({ type: 'toc', title: 'On this page', look: { hideOn: 'mobile' } });
    await card.getByRole('tab', { name: 'Content' }).click();
    await card.getByLabel('Heading').fill('Jump to');
    await card.getByLabel('Heading').blur();
    await expect.poll(() => lastBlocks(puts)?.[0]).toEqual({ type: 'toc', title: 'Jump to', look: { hideOn: 'mobile' } });
  });
});

test.describe('builder 854: where visitors come from', () => {
  const src = (source: string, visits: number) => ({ source, visits, share: Math.round(visits / 2) });
  const sources = [src('Google', 88), src('Direct', 64), src('Instagram', 20), src('Yelp', 12), src('Facebook', 8), src('Bing', 5), src('Nextdoor', 3)];
  const dash = (over: Block) => ({ data: { period: 'this_month', generated_at: '2026-07-17T14:14:00Z', sales: { pipeline: null, won: null, enquiries: null, support: null, invoices: null, recent_wins: [] }, website: { traffic: { visitors: 200, pageviews: 512, actions: 11, top_pages: [{ path: '/', views: 231 }], top_sources: sources.slice(0, 5), weekly: [10, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22], has_data: true, ...over }, search: null } } });
  test('five first, and the rest on a press', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': dash({ sources }) } as never });
    await page.goto('/analytics.html');
    const card = page.locator('section.card', { has: page.getByRole('heading', { name: 'Where visitors come from' }) });
    await expect(card).toContainText('Facebook');
    await expect(card.getByText('Nextdoor')).toBeHidden();
    await card.getByText('Show 2 more').click();
    await expect(card.getByText('Nextdoor')).toBeVisible();
    await expect(card.getByText('Bing')).toBeVisible();
  });
  test('five or fewer have nothing more to show', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': dash({ sources: sources.slice(0, 5) }) } as never });
    await page.goto('/analytics.html');
    const card = page.locator('section.card', { has: page.getByRole('heading', { name: 'Where visitors come from' }) });
    await expect(card).toContainText('Facebook');
    await expect(card.getByText(/Show \d+ more/)).toHaveCount(0);
  });
});

test.describe('builder 858: a page never published', () => {
  test('says "Not live yet" beside its name, in the Pages card and on the Pages tab, on a site that is live', async ({ page }) => {
    const LIVE = { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, netlify_site_id: 'abc' }, live: { is_live: true, published: true }, identity: { business_name: 'Fern Hill Gardens' }, location: {} };
    const team = { slug: 'our-team', title: 'Our team', blocks: [{ type: 'title', title: 'Our team' }] }, prices = { slug: 'prices', title: 'Prices', blocks: [{ type: 'title', title: 'Prices' }] };
    let changes: Block[] = [];
    await mountCanvas(page, { settings: { blocks: BLOCKS, section_meta: META, pages: [team, prices] }, beforeGoto: async (p) => {
      await p.route(/\/functions\/v1\/presence\/site(\?|$)/, (r) => fulfil(r, LIVE));
      await p.route('**/functions/v1/presence/changes**', (r) => fulfil(r, { count: changes.length, first_publish: false, blockers: 0, warnings: 0, draft_hash: 'h', changes }));
    } });
    changes = [{ section: 'site', sentence: 'New page: “Our team”.', page: 'our-team', new_page: true }, { section: 'site', sentence: 'The words in “Prices” change on “Prices”.', page: 'prices' }];
    await page.evaluate(() => (0, eval)('scheduleChangesRefresh()'));
    await expect(page.locator('#btnPublish')).toHaveText('Publish 2 changes');
    const bar = page.locator('#dcPageCount'), row = (name: string) => page.locator('#pagesCard .pc-row').filter({ has: page.locator('.pp-name', { hasText: new RegExp(`^${name}$`) }) });
    await expect(bar).toHaveText('Live');
    await page.locator('#dcPageSwitch').click();
    await expect(row('Our team').locator('.hb-chip')).toHaveText('Not live yet');
    await expect(row('Our team').locator('.hb-chip')).toHaveAttribute('title', 'Not live yet: this page goes live the next time you publish');
    await expect(row('Prices').locator('.hb-chip')).toHaveText('1 change');
    await row('Our team').locator('.pc-open').click();
    await expect(bar).toHaveText('Not live yet');
    await expect(bar).toHaveAttribute('title', 'This page goes live the next time you publish');
    await page.evaluate(() => (window as any).go('pages'));
    const tab = (key: string) => page.locator(`#pagesList .hb-row[data-page="${key}"] .hb-chip`);
    await expect(tab('page:our-team')).toHaveText('Not live yet');
    await expect(tab('page:prices')).toHaveText('1 change waiting');
    await expect(tab('about')).toHaveText('Published');
  });

  test('a private page says so in all three places, and nothing on it waits to go live', async ({ page }) => {
    const LIVE = { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, netlify_site_id: 'abc' }, live: { is_live: true, published: true }, identity: { business_name: 'Fern Hill Gardens' }, location: {} };
    const rota = { slug: 'rota', title: 'Rota', access: 'private', blocks: [{ type: 'title', title: 'Rota' }] }, prices = { slug: 'prices', title: 'Prices', access: 'private', blocks: [{ type: 'title', title: 'Prices' }] };
    let changes: Block[] = [];
    await mountCanvas(page, { settings: { blocks: BLOCKS, section_meta: META, pages: [rota, prices] }, beforeGoto: async (p) => {
      await p.route(/\/functions\/v1\/presence\/site(\?|$)/, (r) => fulfil(r, LIVE));
      await p.route('**/functions/v1/presence/changes**', (r) => fulfil(r, { count: changes.length, first_publish: false, blockers: 0, warnings: 0, draft_hash: 'h', changes }));
    } });
    // one made and kept private, and one that is live and was made private since
    changes = [{ section: 'site', sentence: 'New page “Rota”, kept private.', page: 'rota', kept: true }, { section: 'site', sentence: '“Prices” comes off your live site and stays private.', page: 'prices' }];
    await page.evaluate(() => (0, eval)('scheduleChangesRefresh()'));
    await expect(page.locator('#btnPublish')).toHaveText('Publish 2 changes');
    const row = (name: string) => page.locator('#pagesCard .pc-row').filter({ has: page.locator('.pp-name', { hasText: new RegExp(`^${name}$`) }) });
    await page.locator('#dcPageSwitch').click();
    await expect(row('Rota').locator('.hb-chip')).toHaveText(['Private']);
    await expect(row('Prices').locator('.hb-chip')).toHaveText(['Private', '1 change']);
    await row('Rota').locator('.pc-open').click();
    await expect(page.locator('#dcPageCount')).toHaveText('Private');
    await page.evaluate(() => (window as any).go('pages'));
    const tab = (key: string) => page.locator(`#pagesList .hb-row[data-page="${key}"] .hb-chip`);
    await expect(tab('page:rota')).toHaveText('Private');
    await expect(tab('page:rota')).toHaveAttribute('title', 'Kept off your live site');
    await expect(tab('page:prices')).toHaveText('1 change waiting');
  });
});

test.describe('builder 858: Look, Colours after a restore', () => {
  test('shows the logo the site has now, not the one that went', async ({ page }) => {
    const settings: Block = { blocks: BLOCKS, section_meta: META, logo_media_id: 'logo1' };
    await mountCanvas(page, { settings, beforeGoto: async (p) => {
      await p.route('**/functions/v1/presence/settings', (r) => (r.request().method() === 'GET' ? fulfil(r, settings) : r.fallback()));
      await p.route('**/functions/v1/presence/media*', (r) => fulfil(r, [{ id: 'logo1', alt_text: 'The new logo', mime: 'image/png', thumb: DOT + '#1' }, { id: 'logo2', alt_text: 'The first logo', mime: 'image/png', thumb: DOT + '#2' }]));
      await p.route('**/functions/v1/presence/dev/brand-kit', (r) => fulfil(r, { brand_kit: { logo_media_id: null, primary: '#2f5d8a' } }));
    } });
    await page.evaluate(() => { (0, eval)('openSettingsPanel("styles"); stylesTab("colours")'); });
    const card = page.locator('#brandKitCard'), restored = () => page.evaluate(() => (0, eval)('refreshAll().then(workFromRestored)'));
    await expect(card.locator('img[src$="#1"]')).toHaveCount(1);
    settings.logo_media_id = 'logo2'; await restored();   // what a restore does once the draft is back
    await expect(card.locator('img[src$="#2"]')).toHaveCount(1);
    await expect(card.locator('img')).toHaveCount(1);
    settings.logo_media_id = null; await restored();
    await expect(card.locator('img')).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Choose logo' })).toBeAttached();
  });
});

test.describe('builder 858: Smart rules', () => {
  test('stay open once a rule is added, with the new rule ready to fill in, and stay as they were left', async ({ page }) => {
    const form = { type: 'form', id: 'quote', title: 'Ask for a quote', kind: 'contact', fields: [{ key: 'name', label: 'Your name', type: 'text' }, { key: 'size', label: 'How big?', type: 'text' }], rules: [] };
    await mountCanvas(page, { html: PAGE_HTML(section('form', 0, '<h2 data-dds-field="title">Ask for a quote</h2>')), settings: { blocks: [form], section_meta: metaOf(['form']) } });
    await page.evaluate(() => (window as any).openSettingsPanel('forms'));
    const card = page.locator('#formsCard'), rules = card.locator('details', { hasText: 'Smart rules' }), after = card.locator('details', { hasText: 'After they send it' });
    await rules.locator('summary').click();
    await rules.getByRole('button', { name: '+ Add rule' }).click();
    await expect(rules).toHaveAttribute('open', '');
    await expect(rules.locator('.ff-rule')).toHaveCount(1);
    await expect(rules.locator('.ff-rule').getByLabel('Which question it goes by')).toBeFocused();
    await expect(after).not.toHaveAttribute('open', '');
    await rules.locator('.ff-rule').getByLabel('How to compare the answer').selectOption('notEmpty');   // it draws the card again
    await expect(rules).toHaveAttribute('open', '');
    await rules.locator('summary').click();
    await card.getByRole('button', { name: '+ Add field' }).click();
    await expect(card.locator('input[placeholder="Question / label"]')).toHaveCount(3);
    await expect(rules).not.toHaveAttribute('open', '');
  });
});

test.describe('builder 858: Layers and the sections under Contact', () => {
  test('calls the page Contact, at /contact/', async ({ page }) => {
    const under = { slug: 'contact-sections', title: 'Contact', serves: 'contact', hideNav: true, blocks: [{ type: 'title', title: 'Find us' }] }, thanks = { slug: 'thanks', title: 'Thank you', hideNav: true, blocks: [{ type: 'title', title: 'Thank you' }] };
    await mountCanvas(page, { settings: { blocks: BLOCKS, section_meta: META, pages: [under, thanks] } });
    await page.evaluate(() => (window as any).openTrayPanel('contents'));
    const rows = page.locator('#designTreeList .dc-tree-row.pagerow');
    await expect(rows.locator('.dc-tree-name')).toHaveText(['Home', 'Contact', 'Thank you (hidden)']);
    await expect(rows.locator('.dc-tree-meta')).toHaveText(['home page', '/contact/', '/thanks/']);
  });
});

// builder 859: Book a visit's cards were written once, so a service changed in Bookings kept its old name, length or
// price on the page while the booking picker said the new one
test.describe('builder 859: Book a visit’s cards follow their services', () => {
  const type = (id: string, name: string, duration_min: number, price_cents: number | null, offering_id: string | null, i: number) => ({ id, name, duration_min, price_cents, price_text: price_cents == null ? '' : '$' + price_cents / 100, active: true, sort_order: i, offering_id });
  const offer = (id: string, name: string, price_text: string, i: number) => ({ id, name, price_text, category: 'Services', description: '', is_visible: true, sort_order: i, media_id: null });
  const TYPES = [type('t1', 'Leak repair', 60, 9500, 'o1', 0), type('t2', 'Drain cleaning', 30, 4000, null, 1), type('t3', 'Water heaters', 120, null, null, 2)];
  const CARDS = [{ heading: 'Leak repair', text: '1 hour · $95' }, { heading: 'Drain cleaning', text: 'Ask us first.' }, { heading: 'Water heaters', text: '2 hours', image_id: 'pic1' }, { heading: 'Something of ours', text: '1 hour · $95' }];
  const visit = (cards: Block[]) => ({ slug: 'book-a-visit', title: 'Book a visit', blocks: [{ type: 'title', title: 'Book a visit' }, { type: 'cards', id: 'cards_bookable', title: 'What you can book', cards }, { type: 'cards', id: 'c2', title: 'By hand', cards: [CARDS[0]] }] });
  const mountVisit = async (page: Page, o: { cards?: Block[]; types?: Block[]; offers?: Block[]; settings?: Block } = {}) => {
    const types: Block[] = structuredClone(o.types ?? TYPES), offers: Block[] = structuredClone(o.offers ?? [offer('o1', 'Leak repair', '$95', 0)]);
    const { puts } = await mountCanvas(page, { settings: { blocks: BLOCKS, section_meta: META, pages: [visit(o.cards ?? CARDS)], ...o.settings }, beforeGoto: async (p) => {
      await p.route('**/functions/v1/presence/bookings/settings', (r) => fulfil(r, { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: true }));
      await p.route('**/functions/v1/presence/bookings/appointments**', (r) => fulfil(r, { appointments: [], scope: 'upcoming', pending: 0 }));
      await p.route('**/functions/v1/presence/bookings/types**', (r) => {
        if (r.request().method() !== 'PATCH') return fulfil(r, { types });
        const t = types.find((x) => r.request().url().endsWith(x.id))!; Object.assign(t, { price_cents: null, ...r.request().postDataJSON() }); return fulfil(r, t);
      });
      await p.route('**/functions/v1/presence/offerings**', (r) => {
        const m = r.request().method(); if (m === 'GET') return fulfil(r, offers);
        const s = offers.find((x) => r.request().url().includes(x.id))!, b = r.request().postDataJSON();
        if (m !== 'PUT') return fulfil(r, Object.assign(s, b));
        let t = types.find((x) => x.offering_id === s.id); if (!t) types.push(t = type('n' + s.id, s.name, 60, null, s.id, types.length));
        return fulfil(r, { offering_id: s.id, type: Object.assign(t, { duration_min: b.duration_min, active: b.bookable, price_cents: /^\$\d+$/.test(s.price_text) ? +s.price_text.slice(1) * 100 : t.price_cents }), future: 0 });
      });
    } });
    const last = () => ([...puts].reverse().find((p) => Array.isArray(p.pages))?.pages as Block[] | undefined)?.[0].blocks as Block[] | undefined;
    return { puts, last, cards: () => last()?.[1].cards as Block[] | undefined, writes: () => puts.filter((p) => 'pages' in p).length };
  };
  const service = async (page: Page, nth: number, fill: Record<string, string>) => {
    await page.locator('#view-bookings .card').filter({ hasText: 'What customers can book' }).getByRole('button', { name: 'Edit' }).nth(nth).click();
    const form = page.locator('#view-bookings .bk-sform');
    for (const [label, v] of Object.entries(fill)) await form.getByLabel(label).fill(v);
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form).toHaveCount(0);
  };
  const go = (page: Page, view: string) => page.evaluate((v) => { void (window as any).go(v); }, view);
  const openVisit = async (page: Page) => { await page.evaluate(() => { void (window as any).dcSwitchPage('book-a-visit'); }); await expect(page.locator('#dcPageName')).toHaveText('Book a visit'); };
  const held = (page: Page) => page.evaluate(() => (0, eval)('BLOCKS_WORK')) as Promise<Block[]>;   // the open page's own list, which its next save sends
  const SAYS = 'Its card on “Book a visit” says so too. Publish to show it on your live site.';

  test('a new length, price or name in Bookings reaches the card, and words the owner wrote stay', async ({ page }) => {
    const { cards, writes, last } = await mountVisit(page);
    await openVisit(page);   // on the canvas behind Bookings, with an edit Undo can take back
    await page.evaluate(() => (0, eval)('BLOCKS_WORK[0] = { ...BLOCKS_WORK[0], title: "Come and see us" }; blocksSaveNow()'));
    await expect.poll(() => last()?.[0].title).toBe('Come and see us');
    await go(page, 'bookings');
    await service(page, 0, { 'Duration (minutes)': '90' });
    await expect(page.getByText('Saved. ' + SAYS)).toBeVisible();
    await expect.poll(() => cards()).toEqual([{ heading: 'Leak repair', text: '1 hour 30 minutes · $95' }, CARDS[1], CARDS[2], CARDS[3]]);
    await service(page, 1, { Name: 'Drain clearing', 'Price (optional)': '45' });
    await expect.poll(() => cards()?.[1]).toEqual({ heading: 'Drain clearing', text: 'Ask us first.' });
    await service(page, 2, { 'Price (optional)': '250.50' });
    await expect.poll(() => cards()?.[2]).toEqual({ heading: 'Water heaters', text: '2 hours · $250.50', image_id: 'pic1' });
    const n = writes();
    await service(page, 2, { 'Description (optional)': 'Any make.' });
    await settled(page);
    expect(writes(), 'a change the card doesn’t show writes nothing').toBe(n);
    // the page open behind Bookings holds the new words, and so does the step Undo puts back
    const now = ['1 hour 30 minutes · $95', 'Ask us first.', '2 hours · $250.50', '1 hour · $95'];
    expect((await held(page))[1].cards.map((c: Block) => c.text)).toEqual(now);
    expect((await held(page))[2].cards, 'cards made by hand are never touched').toEqual([CARDS[0]]);
    await go(page, 'design');
    await page.evaluate(() => { void (window as any).dcUndo(); });
    await expect.poll(() => last()?.[0].title).toBe('Book a visit');
    expect(cards()?.map((c) => c.text), 'Undo takes back the heading, never the price').toEqual(now);
  });

  test('a service renamed or re-priced on the list or on the page takes its card with it, and Undo takes both back', async ({ page }) => {
    const { cards } = await mountVisit(page);
    await go(page, 'offerings');
    await page.locator('[data-offering="o1"] .dish').click();
    const ed = page.locator('[data-offering="o1"] .editor');
    await expect(ed.locator('[data-book]')).toBeChecked();
    await ed.locator('[data-book-min]').selectOption('45');
    await expect(page.getByText(SAYS)).toBeVisible();
    await expect.poll(() => cards()?.[0]).toEqual({ heading: 'Leak repair', text: '45 minutes · $95' });
    await ed.locator('[data-k="name"]').fill('Leak fixing');
    await ed.locator('[data-k="price_text"]').fill('$105');
    await ed.locator('[data-act="save"]').click();
    await expect.poll(() => cards()?.[0]).toEqual({ heading: 'Leak fixing', text: '45 minutes · $105' });
    expect(cards()?.slice(1)).toEqual(CARDS.slice(1));
    // on the page itself: what waits for a save waits for the card too
    await page.evaluate(() => (0, eval)('ideRowSave({ col: "offerings", id: "o1", field: "price_text" }, "$120", false, null).then(() => dcSavePendingEdits())'));
    expect(cards()?.[0]).toEqual({ heading: 'Leak fixing', text: '45 minutes · $120' });
    await page.evaluate(() => { void (window as any).dcUndo(); });
    await expect.poll(() => cards()?.[0]).toEqual({ heading: 'Leak fixing', text: '45 minutes · $105' });
  });

  test('opened straight at Bookings: services added from the list fill their cards in one save, and a refused one says so', async ({ page }) => {
    const { cards, writes, puts } = await mountVisit(page, { types: [], offers: [offer('o1', 'Leak repair', '$95', 0), offer('o2', 'Drain cleaning', '', 1)], cards: [{ heading: 'Leak repair', text: '$95' }, { heading: 'Drain cleaning' }] });
    await go(page, 'bookings');
    await page.reload();   // Edit mode isn't loaded here
    await page.getByRole('button', { name: 'Add them all at 60 minutes' }).click();
    await expect(page.getByText('2 services added at 60 minutes each. Change any one with Edit. Their cards on “Book a visit” say so too. Publish to show them on your live site.')).toBeVisible();
    expect(cards()).toEqual([{ heading: 'Leak repair', text: '1 hour · $95' }, { heading: 'Drain cleaning', text: '1 hour' }]);
    expect(writes()).toBe(1);
    await page.route('**/functions/v1/presence/settings**', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 422, contentType: 'application/json', body: '{"error":"validation","message":"No."}' }) : r.fallback()));
    await service(page, 1, { 'Duration (minutes)': '45' });
    await expect(page.getByText('Saved. Its card on “Book a visit” still says the old words. Change it there, then publish.')).toBeVisible();
    expect(puts.length).toBe(1);
  });

  // the review of PR 739: the booking form of a service the list hides keeps its own name and price, so its card does
  test('hidden on the list, a service’s card says what its booking form says, and it follows once shown again', async ({ page }) => {
    const { cards, writes } = await mountVisit(page, { offers: [{ ...offer('o1', 'Leak repair', '$95', 0), is_visible: false }] });
    const row = page.locator('[data-offering="o1"]'), open = async () => { await go(page, 'offerings'); if (!(await row.locator('.editor').count())) await row.locator('.dish').click(); };
    await open();
    await row.locator('[data-k="name"]').fill('Leak fixing');
    await row.locator('[data-k="price_text"]').fill('$105');
    await row.locator('[data-act="save"]').click();
    await expect(row.locator('.dish')).toContainText('Leak fixing');
    await settled(page);
    expect(writes(), 'renamed and re-priced while hidden: the card stays').toBe(0);
    await go(page, 'bookings');
    await service(page, 0, { 'Price (optional)': '110' });
    await expect(page.getByText('Saved. ' + SAYS)).toBeVisible();
    await expect.poll(() => cards()?.[0]).toEqual({ heading: 'Leak repair', text: '1 hour · $110' });
    const ready = await page.evaluate(async () => { const made = [{ type: 'cards', id: 'bookable', cards: [] as any[] }]; await (0, eval)('dcFillBookable')(made); return made[0].cards; });
    expect(ready[0], 'and so does a Book a visit page added now').toEqual({ heading: 'Leak repair', text: '1 hour · $110' });
    await open();
    await row.locator('[data-act="vis"]').click();
    await expect.poll(() => cards()?.[0]).toEqual({ heading: 'Leak fixing', text: '1 hour · $105' });
    await open();
    await row.locator('[data-act="vis"]').click();
    await expect.poll(() => cards()?.[0]).toEqual({ heading: 'Leak repair', text: '1 hour · $110' });
  });

  test('a card with its name but other words is said, in Bookings and on the list', async ({ page }) => {
    const LOOK = 'Its card on “Book a visit” says something else. Look there.', { writes } = await mountVisit(page, { cards: [{ heading: 'Leak repair', text: '45 minutes · $95' }] });
    await go(page, 'bookings');
    await service(page, 0, { 'Duration (minutes)': '120' });
    await expect(page.getByText('Saved. ' + LOOK)).toBeVisible();
    await go(page, 'offerings');
    await page.locator('[data-offering="o1"] .dish').click();
    await page.locator('[data-offering="o1"] [data-k="price_text"]').fill('$105');
    await page.locator('[data-offering="o1"] [data-act="save"]').click();
    await expect(page.getByText(LOOK, { exact: true })).toBeVisible();
    await settled(page);
    expect(writes()).toBe(0);
  });

  test('a card in a section the studio locked: a client is told who can change it', async ({ page }) => {
    await mountVisit(page);
    await page.route('**/functions/v1/presence/settings**', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"section_locked","message":"Your studio locked “What you can book”."}' }) : r.fallback()));
    await go(page, 'bookings');
    await service(page, 0, { 'Duration (minutes)': '90' });
    await expect(page.getByText('Saved. Its card on “Book a visit” still says the old words. Your studio locked a section there. Ask them to change it.')).toBeVisible();
  });

  test('a health practice’s site never shows these cards, so nothing is written and nothing is promised', async ({ page }) => {
    const { writes } = await mountVisit(page, { settings: { health_practice: true } });
    await go(page, 'bookings');
    await service(page, 0, { 'Duration (minutes)': '90' });
    await expect(page.locator('.dds-toast, .toast').getByText('Saved', { exact: true })).toBeVisible();
    await settled(page);
    expect(writes()).toBe(0);
  });
});

test.describe('builder 889: what is done to a page’s place waits on the publish list, with the button', () => {
  const LIVE = { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, netlify_site_id: 'abc' }, live: { is_live: true, published: true }, identity: { business_name: 'Fern Hill Gardens' }, location: {} };
  const PAGES: Block[] = [{ slug: 'our-promise', title: 'Our promise', blocks: [] }, { slug: 'lost', title: 'Lost', blocks: [] }];
  // the server's own list, read against the site as it opened
  async function site(page: Page, live: Block = { blocks: BLOCKS, pages: PAGES }) {
    const draft: Block = structuredClone(live);
    const content = (settings: Block) => ({ identity: { business_name: 'Fern Hill Gardens' }, settings }) as any;
    await mountCanvas(page, { settings: { ...draft, section_meta: META }, beforeGoto: async (p) => {
      await p.route(/\/functions\/v1\/presence\/site(\?|$)/, (r) => fulfil(r, LIVE));
      await p.route('**/functions/v1/presence/settings**', (r) => { if (r.request().method() === 'PUT') Object.assign(draft, r.request().postDataJSON()); return r.fallback(); });
      await p.route('**/functions/v1/presence/pages/refs**', (r) => fulfil(r, {}));
      await p.route('**/functions/v1/presence/pages/duplicate', (r) => { draft.pages = [...draft.pages, { ...draft.pages[1], slug: 'lost-copy', title: 'Lost copy' }]; return fulfil(r, { slug: 'lost-copy', title: 'Lost copy', pages: draft.pages }); });
      await p.route('**/functions/v1/presence/changes**', (r) => { const { count, changes } = describeChanges(content(structuredClone(draft)), content(structuredClone(live))); return fulfil(r, { count, first_publish: false, blockers: 0, warnings: 0, draft_hash: 'h', changes }); });
    } });
  }
  const waits = async (page: Page, sentence: string) => {
    await expect(page.locator('#btnPublish')).toHaveText('Publish 1 change');   // by itself, with nothing else pressed
    await page.locator('#dcBtnPublish').click();
    await expect(page.locator('#ritualWrap .jrow')).toHaveText([new RegExp(sentence)]);
    await expect(page.locator('#ritActions').getByRole('button', { name: 'Publish this change' })).toBeVisible();
  };
  const pane = async (page: Page, id: string) => { await page.locator('#dcPageSwitch').click(); await page.locator(id).click(); };

  test('hidden from the menu, from the page’s own menu', async ({ page }) => {
    await site(page);
    await pageMenu(page, 'Our promise', 'Hide from menu');
    await expect(page.locator('.dds-toast, .toast').getByText('Hidden from the menu. It still opens by its link. Publish to apply.')).toBeVisible();
    await waits(page, '“Our promise” is hidden from your menu\\.');
  });
  // the second read of PR 739: put back as it is live, nothing waits, so nothing says "Publish to apply"
  test('hidden and shown again, it promises nothing; hidden on the live site, it does', async ({ page }) => {
    const says = (words: string) => page.locator('.dds-toast, .toast').getByText(words, { exact: true });
    await site(page, { blocks: BLOCKS, pages: [PAGES[0], { ...PAGES[1], hideNav: true }] });
    await pageMenu(page, 'Our promise', 'Hide from menu');
    await expect(page.locator('#btnPublish')).toHaveText('Publish 1 change');
    await pageMenu(page, 'Our promise', 'Show in menu');
    await expect(says('Shown in the menu.')).toBeVisible();
    await expect(page.locator('#btnPublish')).toHaveText('Publish');
    await pageMenu(page, 'Lost', 'Show in menu');
    await expect(says('Shown in the menu. Publish to apply.')).toBeVisible();
    await expect(page.locator('#btnPublish')).toHaveText('Publish 1 change');
  });
  // the second read: words typed while a page was being copied, that couldn't be saved, held the count back too
  test('a page copied while words on this one couldn’t be saved is counted all the same', async ({ page }) => {
    await site(page);
    await page.route('**/functions/v1/presence/pages/duplicate', async (r) => {
      await page.evaluate(() => (0, eval)('BLOCKS_WORK[0] = { ...BLOCKS_WORK[0], title: "Typed meanwhile" }'));
      return r.fallback();
    });
    await page.route('**/functions/v1/presence/settings**', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"write_failed","message":"That didn’t save."}' }) : r.fallback()));
    await pageMenu(page, 'Lost', 'Duplicate page');
    await expect(page.locator('#dcWhisper')).toHaveText(/^Not saved/);
    await expect(page.locator('#btnPublish')).toHaveText('Publish 1 change');
  });
  test('picked to stand in for the privacy page', async ({ page }) => {
    await site(page);
    await pane(page, '#pcLegal');
    await page.locator('#pcLegalSeg-privacy').getByRole('button', { name: 'One of my pages' }).click();
    await waits(page, '“Our promise” takes the place of your privacy page\\.');
  });
  test('picked for the links that lead nowhere', async ({ page }) => {
    await site(page);
    await pane(page, '#pcNotFound');
    await page.locator('.pc-nf-seg button', { hasText: 'One of my pages' }).click();
    await waits(page, '“Our promise” shows when someone opens an address that isn’t there\\.');
  });
  // the page's other menu items end in the same words, "publish", and lit nothing either
  for (const [item, more, sentence] of [
    ['Rename', async (p: Page) => { await p.locator('dialog[open] input').fill('What we promise'); await p.locator('dialog[open]').getByRole('button', { name: 'Next' }).click(); await p.locator('dialog[open]').getByRole('button', { name: 'Save' }).click(); }, 'What we promise'],
    ['Duplicate page', null, 'New page: “Lost copy”\\.'],
    ['Delete page', (p: Page) => p.locator('dialog[open]').getByRole('button', { name: 'Delete page' }).click(), 'The page “Our promise” is removed\\.'],
  ] as const) test(`${item} lights it too`, async ({ page }) => {
    await site(page);
    await pageMenu(page, 'Our promise', item);
    if (more) await more(page);
    await waits(page, sentence);
  });
});

// the second read of PR 739: Paste gave a form a new id, so one cut and put straight back stopped the live form's messages
test.describe('builder 857: a form cut and put back', () => {
  const form = { type: 'form', id: 'contact', title: 'Contact us', kind: 'contact', fields: [{ key: 'name', label: 'Your name', type: 'text' }, { key: 'email', label: 'Email', type: 'email' }] };
  const blocks: Block[] = [{ type: 'title', title: 'Our story' }, form], html = PAGE_HTML(section('title', 0, '<h2 data-dds-field="title">Our story</h2>') + section('form', 1, '<h2 data-dds-field="title">Contact us</h2>', 'form:contact'));
  const does = (page: Page, what: string) => page.evaluate((w) => { (0, eval)(w); }, what);
  test('is the same form, so nothing waits to be published; a second one is a new form', async ({ page }) => {
    const settings: Block = { blocks, pages: [{ slug: 'team', title: 'Our team', blocks: [] }], section_meta: metaOf(['title', 'form:contact']) };
    const { puts } = await mountCanvas(page, { html, settings, beforeGoto: (p) => p.route('**/functions/v1/presence/settings**', (r) => { if (r.request().method() === 'PUT') Object.assign(settings, r.request().postDataJSON()); return r.fallback(); }) });   // each save is kept, as the server does
    const ids = () => lastBlocks(puts)?.map((b) => b.id || b.type), team = () => ([...puts].reverse().find((p) => Array.isArray(p.pages))?.pages as Block[] | undefined)?.[0].blocks.map((b: Block) => b.id);
    await does(page, 'dcCutBlock(1)');
    await expect.poll(ids).toEqual(['title']);
    await does(page, 'dcPasteAt(1)');
    await expect.poll(ids).toEqual(['title', 'contact']);
    const words = (b: unknown) => ({ identity: { business_name: 'Fern Hill Gardens' }, settings: { blocks: b } }) as any;
    expect(describeChanges(words(lastBlocks(puts)), words(blocks)).count).toBe(0);
    await does(page, 'dcPasteAt(2)');
    await expect.poll(ids).toEqual(['title', 'contact', 'form_contact']);
    // cut here and put on another page, it is still itself, and what is left on Home keeps its own
    await does(page, 'dcCutBlock(1)');
    await expect.poll(ids).toEqual(['title', 'form_contact']);
    await page.evaluate(() => (window as any).dcSwitchPage('team'));
    await does(page, 'dcPasteAt(0)');
    await expect.poll(team).toEqual(['contact']);
    await does(page, 'dcPasteAt(1)');
    await expect.poll(team).toEqual(['contact', 'form_contact_2']);   // the one on Home has the next name
  });
});
