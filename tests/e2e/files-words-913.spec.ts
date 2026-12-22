import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, pressButton, touchScreen } from './helpers/app';
import { pinClock } from './helpers/clock';
import { API, META, BLOCKS } from './helpers/editor';

// ── A photo on the site's Files page (builder item 913) ──────────────────────────────
// Its words stay inside its square: two lines of the description and, in a few words, where it is at work, never
// written over the "On your site" label. Pressed, the photo opens with the whole of it: every place, and its buttons
// (logo, big photo on Home, sharing picture, site icon, description, focus, Open in Files). They stood below the square,
// which cuts off what doesn't fit, so nobody could press one.
// Hermetic: made-up photos, and a small pretend server that keeps what is saved.

const PHOTO = (color: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="${color}"/><circle cx="600" cy="400" r="260" fill="#ffffff" fill-opacity=".35"/></svg>`);
const HOME = 'the Photo gallery section “From our Instagram” on your Home page', WORK = 'the Photo gallery section “Photos (test)” on your “Our work” page', SPOT = 'the Spotlight section “Spring” on your “Our work” page';
const id = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const HEDGES = 'A winding path between tall green hedges, with soft light, perfect for a quiet walk on a summer evening after work.';
type Photo = { id: string; alt_text: string; used_by: string[] | null; color: string; mime?: string; focal_x?: number; focal_y?: number };
const photos = (): Photo[] => [
  { id: id(1), alt_text: HEDGES, used_by: [HOME, WORK], color: '#3e5a3a' },
  { id: id(2), alt_text: 'Vibrant foliage of many kinds of trees and shrubs under a bright sky.', used_by: [WORK, SPOT], color: '#6d8b3d' },
  { id: id(3), alt_text: 'The front gate', used_by: ['your cover photo'], color: '#a48a63' },
  { id: id(4), alt_text: 'A stone bench', used_by: [], color: '#8a8f98' },
  { id: id(5), alt_text: 'Averyveryveryveryveryveryverylongfilenamewithoutonesinglespaceinit_2026_12_01_final_v2', used_by: ['your logo (on every page)', HOME, 'service “Lawn care”'], color: '#54708a' },
];
type World = { media: Photo[]; settings: Record<string, unknown>; sent: Array<{ save: string; body: Record<string, unknown> }> };
async function openFiles(page: Page, change: (media: Photo[]) => void = () => {}, library = true): Promise<World> {
  const w: World = { media: photos(), settings: { blocks: BLOCKS, section_meta: META, pages: [] }, sent: [] };
  change(w.media);
  await installApp(page, { api: { ...API, '/assets/health': { data: { findings: [] } }, '/assets/collections': { data: [] } } as never });
  const answer = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  const full = (m: Photo) => ({ mime: 'image/jpeg', ...m, kind: m.mime ? 'document' : 'image', width: 1200, height: 800, created_at: '2026-12-01T00:00:00Z', thumb: PHOTO(m.color) });
  await page.route(/\/functions\/v1\/presence\/(media|settings|assets)(\/[0-9a-f-]{36}(\/suggest)?)?(\?.*)?$/, (route: Route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/presence/, ''), [, what, at, act] = path.split('/');
    if (req.method() === 'GET') {
      if (what === 'settings') return answer(route, { data: w.settings });
      if (what === 'media') return answer(route, { data: w.media.map(full) });
      if (!library) return route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"read_failed"}' });
      return answer(route, { data: { assets: w.media.map((m) => ({ id: m.id, name: m.alt_text, kind: 'image', thumb: PHOTO(m.color), in_use: !!m.used_by?.length, state: 'live', bytes: 90_000, created_at: '2026-12-01T00:00:00Z' })) } });
    }
    const body = (req.postDataJSON() || {}) as Record<string, unknown>; w.sent.push({ save: `${req.method()} ${path}`, body });
    if (act === 'suggest') return answer(route, { data: { proposal: { alt: 'A bench of pale stone under an oak', tags: ['bench', 'garden'], caption: 'A place to sit' } } });
    if (what === 'settings') { w.settings = { ...w.settings, ...body }; return answer(route, { data: w.settings }); }
    const m = w.media.find((x) => x.id === at); if (m && what === 'media') Object.assign(m, body);
    return answer(route, { data: { ok: true } });
  });
  await page.goto('/presence.html#media');
  await expect(page.locator('#flBar')).toBeVisible({ visible: library });
  await expect(page.locator('#mediaGrid .mcell')).toHaveCount(5);
  return w;
}
const square = (page: Page, n: number) => page.locator('#mediaGrid .mcell').nth(n - 1);
const opened = (page: Page) => page.locator('dialog[open]');
const saved = (w: World, save: string) => w.sent.filter((s) => s.save === save).map((s) => s.body);
/** Opens a photo the way a person does: a press in the middle of its square. */
async function openPhoto(page: Page, n: number) {
  await pressButton(square(page, n).getByRole('button', { name: /^Open photograph/ }));
  await expect(opened(page)).toBeVisible();
}
/** Each square's words as a person sees them: every line's top and foot, cut where a box cuts them, and the label's foot. */
const wordsIn = (page: Page, grid: string) => page.locator(`${grid} .mcell`).evaluateAll((cells) => cells.map((cell) => {
  const lines = (kind: (n: Text) => boolean) => {
    const seen: Array<{ top: number; bottom: number }> = [], walk = document.createTreeWalker(cell.querySelector('.alt')!, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      if (!kind(n)) continue;
      const r = document.createRange(); r.selectNodeContents(n);
      for (const b of Array.from(r.getClientRects())) {
        let { top, bottom } = b;
        for (let p: HTMLElement | null = n.parentElement; p; p = p === cell ? null : p.parentElement) if (getComputedStyle(p).overflowY !== 'visible') { const c = p.getBoundingClientRect(); top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom); }
        if (bottom - top > 3 && !seen.some((s) => Math.abs(s.top - top) < 3)) seen.push({ top, bottom });
      }
    }
    return seen;
  };
  const box = cell.getBoundingClientRect(), badge = cell.querySelector('.badge')?.getBoundingClientRect() || null;
  const used = lines((n) => !!n.parentElement!.closest('.usedline')), about = lines((n) => !n.parentElement!.closest('.usedline')), all = [...about, ...used];
  return { about: about.length, used: used.length, words: (cell.querySelector('.usedline') || { textContent: null }).textContent,
    inside: all.every((l) => l.top >= box.top - 1 && l.bottom <= box.bottom + 1), clearOfLabel: !badge || all.every((l) => l.top >= badge.bottom || l.bottom <= badge.top) };
}));

/** How far each square's label stands from the button beside it (the × on Files, Edit in the chooser); less than nothing is under it. */
const besideLabel = (page: Page, grid: string) => page.locator(`${grid} .mcell`).evaluateAll((cells) => cells.flatMap((cell) => {
  const label = cell.querySelector('.badge')?.getBoundingClientRect(), button = (cell.querySelector('.del') || cell.parentElement!.querySelector(':scope > .medit'))?.getBoundingClientRect();
  return label && button ? [Math.floor(button.left - label.right)] : [];
}));

test.beforeEach(async ({ page }) => {
  await pinClock(page, '2026-12-22T18:00:00Z');   // the photos hold dates (builder item 421), before any page.goto
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as unknown as { __errors: string[] }).__errors = errors;
});
test.afterEach(async ({ page }) => { expect((page as unknown as { __errors: string[] }).__errors).toEqual([]); });

test.describe('a photo’s words on Files', () => {
  test('two lines of the description and where it is at work, in its square and clear of the label', { tag: '@layout' }, async ({ page }) => {
    await openFiles(page);
    const seen = await wordsIn(page, '#mediaGrid');
    expect(seen.map((s) => [s.inside, s.clearOfLabel]), 'inside the square, and never over “On your site”').toEqual(Array(5).fill([true, true]));
    expect(seen.map((s) => s.about), 'lines of the description').toEqual([2, 2, 1, 1, 2]);
    expect(seen.map((s) => s.used), 'lines that say where').toEqual([1, 1, 1, 0, 1]);
    expect(seen.map((s) => s.words)).toEqual(['On 2 pages', 'On your “Our work” page', 'Your cover photo', null, 'In 3 places']);
  });

  test('the same in the photo chooser, where one press still picks', { tag: '@layout' }, async ({ page }) => {
    const w = await openFiles(page);
    await page.evaluate(() => (window as unknown as { chooseLogo: () => void }).chooseLogo());
    await expect(page.locator('#pickerGrid .mcell')).toHaveCount(5);
    const seen = await wordsIn(page, '#pickerGrid');
    expect(seen.map((s) => [s.inside, s.clearOfLabel])).toEqual(Array(5).fill([true, true]));
    expect(seen.map((s) => s.words)).toEqual(['On 2 pages', 'On your “Our work” page', 'Your cover photo', null, 'In 3 places']);
    await pressButton(page.locator('#pickerGrid .mcell').nth(3));
    await expect.poll(() => saved(w, 'PUT /settings')).toEqual([{ logo_media_id: id(4) }]);
  });

  test('“On your site” stands clear of the button beside it, on a small phone and on every iPad', { tag: '@layout' }, async ({ page }) => {
    await openFiles(page);
    const shy = async (grid: string) => {
      const out: string[] = [];
      for (const width of [360, 390, 744, 810, 1024, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const gaps = await besideLabel(page, grid);
        expect(gaps.length, `labels beside a button at ${width}`).toBe(4);
        if (Math.min(...gaps) < 0) out.push(`${width} wide: ${Math.min(...gaps)}`);
      }
      return out;
    };
    expect(await shy('#mediaGrid'), 'Files').toEqual([]);
    await page.evaluate(() => (window as unknown as { chooseLogo: () => void }).chooseLogo());
    await expect(page.locator('#pickerGrid .mcell')).toHaveCount(5);
    expect(await shy('#pickerGrid'), 'the chooser').toEqual([]);
  });
});

test.describe('a photo opened on Files', () => {
  test('says every place, and each of its buttons can be pressed', { tag: ['@layout', '@touch'] }, async ({ page }) => {
    await openFiles(page);
    await openPhoto(page, 1);
    const d = opened(page);
    await expect(d).toContainText(HEDGES);
    await expect(d.getByRole('listitem')).toHaveText(['The Photo gallery section “From our Instagram” on your Home page', 'The Photo gallery section “Photos (test)” on your “Our work” page']);
    await expect(d.getByRole('link', { name: 'Open in Files' })).toHaveAttribute('href', `/files.html?focus=${id(1)}`);
    for (const name of ['Set as logo', 'Set as hero image', 'Use when shared', 'Use as site icon', 'Edit description', '✦ Suggest with AI', 'Set focus', 'Open in Files']) {
      const b = d.locator('button, a').filter({ hasText: new RegExp(`^${name}$`) });
      await b.scrollIntoViewIfNeeded();
      const hit = await b.evaluate((n) => { const r = n.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { there: at === n || n.contains(at), high: Math.round(r.height) }; });
      expect(hit.there, `${name} is where a press lands`).toBe(true);
      expect(hit.high, `${name} is big enough`).toBeGreaterThanOrEqual(touchScreen() ? 44 : 28);
    }
    await pressButton(d.getByRole('button', { name: 'Close' }));
    await expect(opened(page)).toHaveCount(0);
    await openPhoto(page, 4);
    await expect(opened(page)).toContainText('Not used on your site yet.');
  });

  // builder item 927: the server sends no list when one of the places couldn't be read
  test('a PDF among them, as when Files can’t list its library, has no photo’s buttons to press', async ({ page }) => {
    await openFiles(page, (media) => { media[3] = { ...media[3], alt_text: 'Price list', mime: 'application/pdf' }; }, false);
    await expect(square(page, 4)).toHaveText('PDFPrice list');
    await expect(page.getByRole('button', { name: /^Open photograph/ }), 'the four photos open, the PDF doesn’t').toHaveCount(4);
    await expect(square(page, 4).getByRole('button', { name: /^Open photograph/ })).toHaveCount(0);
  });

  test('when it couldn’t be checked where a photo is used, the photo says that, not that nothing uses it', async ({ page }) => {
    await openFiles(page, (media) => { media[3].used_by = null; });
    await openPhoto(page, 4);
    await expect(opened(page)).toContainText('We couldn’t check where it’s used just now.');
    await expect(opened(page)).not.toContainText('Not used on your site');
  });

  test('Set as logo sets it, closes the photo and says so; opened again it says it is the logo', { tag: '@touch' }, async ({ page }) => {
    const w = await openFiles(page);
    await openPhoto(page, 4);
    await pressButton(opened(page).getByRole('button', { name: 'Set as logo' }));
    await expect(opened(page)).toHaveCount(0);
    await expect(page.locator('.dds-toast').getByText('Logo set — publish to apply')).toBeVisible();
    expect(saved(w, 'PUT /settings')).toEqual([{ logo_media_id: id(4) }]);
    await openPhoto(page, 4);
    await expect(opened(page).getByRole('button', { name: 'Logo ✓' })).toBeVisible();
  });

  test('Edit description: Enter saves the new words, Escape leaves them and the photo stays open', async ({ page }) => {
    const w = await openFiles(page);
    await openPhoto(page, 4);
    const field = opened(page).getByLabel('Photo description');
    await pressButton(opened(page).getByRole('button', { name: 'Edit description' }));
    await field.fill('Words nobody wants to keep');
    await field.press('Escape');
    await expect(field).toHaveCount(0);
    await expect(opened(page)).toBeVisible();
    expect(saved(w, `PUT /media/${id(4)}`)).toEqual([]);
    await pressButton(opened(page).getByRole('button', { name: 'Edit description' }));
    await expect(field).toHaveValue('A stone bench');
    await field.fill('A stone bench under the old oak');
    await field.press('Enter');
    await expect(opened(page)).toHaveCount(0);
    expect(saved(w, `PUT /media/${id(4)}`)).toEqual([{ alt_text: 'A stone bench under the old oak' }]);
    await expect(square(page, 4).locator('.alt')).toHaveText('A stone bench under the old oak');
  });

  test('Suggest with AI and Set focus work from the opened photo', { tag: '@touch' }, async ({ page }) => {
    const w = await openFiles(page);
    await openPhoto(page, 4);
    await pressButton(opened(page).getByRole('button', { name: '✦ Suggest with AI' }));
    await expect(opened(page).getByLabel('Description (alt text)')).toHaveValue('A bench of pale stone under an oak');
    await pressButton(opened(page).getByRole('button', { name: 'Accept' }));
    await expect(opened(page)).toHaveCount(0);
    expect(saved(w, `PUT /media/${id(4)}`)).toEqual([{ alt_text: 'A bench of pale stone under an oak' }]);
    expect(saved(w, `PATCH /assets/${id(4)}`)).toEqual([{ tags: ['bench', 'garden'], caption: 'A place to sit' }]);
    await expect(square(page, 4).locator('.alt')).toHaveText('A bench of pale stone under an oak');
    await openPhoto(page, 4);
    await pressButton(opened(page).getByRole('button', { name: 'Set focus' }));
    const spot = opened(page).getByRole('button', { name: 'Focus point: Top right' }), size = (await spot.boundingBox())!;
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(touchScreen() ? 44 : 24);
    await pressButton(spot);
    await expect(opened(page)).toHaveCount(0);
    expect(saved(w, `PUT /media/${id(4)}`).pop()).toEqual({ focal_x: 100, focal_y: 0 });
  });

  test('from the keyboard: Enter opens it, Escape closes it, and the photo keeps the focus, also after a save', async ({ page }) => {
    const w = await openFiles(page);
    const open = square(page, 3).getByRole('button', { name: /^Open photograph/ });
    await open.focus(); await page.keyboard.press('Enter');
    await expect(opened(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(opened(page)).toHaveCount(0);
    await expect(open).toBeFocused();
    await page.keyboard.press('Enter');
    await opened(page).getByRole('button', { name: 'Use when shared' }).focus(); await page.keyboard.press('Enter');
    await expect(opened(page)).toHaveCount(0);
    expect(saved(w, 'PUT /settings')).toEqual([{ og_media_id: id(3) }]);
    await expect(open).toBeFocused();   // the squares were drawn again under it
  });
});
