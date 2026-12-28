import { test, expect, type Page, type Download } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { headerAction } from './helpers/page-header';

// Sales item 445: Download and Print on Contacts hold everyone in the view, or nothing. The list is read a page at a
// time, and a page that couldn't be read left people out of the file while it said “Downloaded 100 contacts as a
// spreadsheet.” Now that is said, with Try again. Every name below is made up.
const cid = (n: number) => `cccccccc-4450-4000-8000-${String(n).padStart(12, '0')}`;
const person = (n: number, over: Record<string, unknown> = {}) => ({ id: cid(n), name: `Person ${String(n).padStart(4, '0')}`, email: `p${n}@example.com`, phone: '', company: n % 50 ? '' : 'Harbor Lane', job_title: '', updated_at: '2026-12-20T18:00:00Z', found_via: '', tags: [], ...over });
type Desk = { people: ReturnType<typeof person>[]; asked: number[]; fails: (off: number, q: string) => boolean; hold: Promise<void> | null; partial: boolean };
/** Contacts, a hundred a page and in the order asked for, like the server. */
async function serve(page: Page, many: number): Promise<Desk> {
  const desk: Desk = { people: Array.from({ length: many }, (_, i) => person(i + 1)), asked: [], fails: () => false, hold: null, partial: false };
  await page.route(/\/functions\/v1\/presence\/sales\/contacts(\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const p = new URL(route.request().url()).searchParams, off = Number(p.get('offset')) || 0, q = (p.get('q') || '').toLowerCase();
    desk.asked.push(off);
    if (desk.hold && off) await desk.hold;
    if (desk.fails(off, q)) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed', message: 'We couldn’t load your contacts just now.' }) });
    const all = desk.people.filter((c) => !q || `${c.name} ${c.email} ${c.company}`.toLowerCase().includes(q)).sort((a, b) => (a.name < b.name ? -1 : 1) * (p.get('dir') === 'desc' ? -1 : 1));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: all.slice(off, off + 100), limit: 100, offset: off, total: all.length, ...(desk.partial ? { partial: true } : {}) }) });
  });
  return desk;
}
async function open(page: Page, many: number) {
  await installApp(page);
  const desk = await serve(page, many), files: Download[] = [];
  page.on('download', (d) => files.push(d));
  await page.goto('/contacts.html');
  await expect(page.locator('#listZone [data-open]')).toHaveCount(100);
  return { desk, files };
}
/** The names in the one file saved. The browser hands the file over a moment after the page says so. */
const saved = async (files: Download[]) => {
  await expect.poll(() => files.length).toBe(1);
  return readFileSync(await files[0].path() as string, 'utf8').split('\r\n').filter(Boolean).slice(1).map((l) => l.split(',')[0]);
};
/** The sentence the page says, capitals and all: by plain words, “nothing was downloaded” would pass for “Downloaded”. */
const said = (page: Page, text: string) => page.locator('.dds-toast').filter({ hasText: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
/** Download and Print are in the header's ⋯ on a phone. */
const press = async (page: Page, id: string) => { await (await headerAction(page, id)).click(); };
const NOT_ALL = 'We couldn’t get everyone in this view, so nothing was downloaded.';

test.describe('Contacts: everyone in the view, or nothing (sales item 445)', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-26T20:00:00Z'); });

  test('a page that can’t be read: nothing is downloaded, that is said, and Try again gets everyone @touch', async ({ page }) => {
    const { desk, files } = await open(page, 240);
    desk.fails = (off) => off > 150;   // the third page
    await press(page, '#dlBtn');
    await expect(said(page, NOT_ALL)).toBeVisible();
    await expect(said(page, 'Downloaded')).toHaveCount(0);
    expect(files).toHaveLength(0);
    await expect(page.locator('#moreBtn')).toBeEnabled();   // the list is as it was, and still offers the rest
    desk.fails = () => false;
    await said(page, NOT_ALL).getByRole('button', { name: 'Try again' }).click();
    await expect(said(page, 'Downloaded 240 contacts as a spreadsheet.')).toBeVisible();
    const got = await saved(files);
    expect([got.length, got[0], got[239]]).toEqual([240, 'Person 0001', 'Person 0240']);
    await expect(page.locator('#listZone [data-open]')).toHaveCount(240);   // the list shows them all now too
  });

  test('each try takes the last one’s answer away: never “nothing was downloaded” beside “Downloaded”', async ({ page }) => {
    const { desk, files } = await open(page, 240);
    desk.fails = (off) => off > 150;
    await press(page, '#dlBtn');
    await expect(said(page, NOT_ALL)).toBeVisible();
    const asked = desk.asked.length;
    await press(page, '#dlBtn');
    await expect.poll(() => desk.asked.length).toBeGreaterThan(asked);
    await expect(page.locator('#moreBtn')).toBeEnabled();
    await expect(said(page, NOT_ALL)).toHaveCount(1);
    desk.fails = () => false;
    await press(page, '#dlBtn');
    await expect(said(page, 'Downloaded 240 contacts as a spreadsheet.')).toBeVisible();
    await expect(said(page, NOT_ALL)).toHaveCount(0);
    expect(await saved(files)).toHaveLength(240);
  });

  test('Print says the same, and prints nothing', async ({ page }) => {
    const { desk } = await open(page, 240);
    await page.evaluate(() => { const w = window as unknown as { __prints: number; print: () => void }; w.__prints = 0; w.print = () => { w.__prints += 1; }; });
    desk.fails = (off) => off > 0;
    await press(page, '#printBtn');
    await expect(said(page, 'We couldn’t get everyone in this view, so nothing was printed.')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __prints: number }).__prints)).toBe(0);
    await expect(page.locator('#ddsPrint')).toHaveCount(0);
  });

  test('more than a thousand people are all in the file', async ({ page }) => {
    const { files } = await open(page, 1230);
    await press(page, '#dlBtn');
    await expect(said(page, 'Downloaded 1230 contacts as a spreadsheet.')).toBeVisible({ timeout: 20_000 });
    expect(new Set(await saved(files)).size).toBe(1230);
  });

  test('somebody deleted elsewhere since the list was drawn: nobody else is missing from the file', async ({ page }) => {
    const { desk, files } = await open(page, 240);
    desk.people = desk.people.filter((c) => !['Person 0005', 'Person 0006'].includes(c.name));   // on another device
    await press(page, '#dlBtn');
    await expect(said(page, 'Downloaded 238 contacts as a spreadsheet.')).toBeVisible();
    const got = await saved(files);
    expect(got).toEqual(desk.people.map((c) => c.name));
  });

  // The pages are read one after another. With one fewer before them, the next page began one person later: that one was in no
  // page, the one deleted was in the first, and the count still came out right.
  for (const [what, change] of [
    ['deleted', (d: Desk) => { d.people = d.people.filter((c) => c.name !== 'Person 0005'); }],
    ['added', (d: Desk) => { d.people = [...d.people, person(900, { name: 'Aaron New' })]; }],
  ] as [string, (d: Desk) => void][]) test(`somebody ${what} elsewhere while the pages are being read: nothing is saved short, and Try again gets everyone`, async ({ page }) => {
    const { desk, files } = await open(page, 240);
    let go = () => { /* set below */ };
    desk.hold = new Promise<void>((r) => { go = r; });
    await press(page, '#dlBtn');
    await expect.poll(() => desk.asked.filter((off) => off > 0).length).toBe(1);
    change(desk); go();
    await expect(said(page, NOT_ALL)).toBeVisible();
    expect(files).toHaveLength(0);
    await said(page, NOT_ALL).getByRole('button', { name: 'Try again' }).click();
    await expect(said(page, `Downloaded ${desk.people.length} contacts as a spreadsheet.`)).toBeVisible();
    expect(await saved(files)).toEqual(desk.people.map((c) => c.name).sort());
  });

  test('the list read again meanwhile, as after a save: the file never puts the older one back', async ({ page }) => {
    const { desk, files } = await open(page, 240);
    let go = () => { /* set below */ };
    desk.hold = new Promise<void>((r) => { go = r; });
    await press(page, '#dlBtn');
    await expect.poll(() => desk.asked.filter((off) => off > 0).length).toBe(1);
    desk.people = desk.people.map((c) => (c.name === 'Person 0001' ? { ...c, name: 'Person 0001 Put Right' } : c));
    await page.evaluate(() => (window as unknown as { load: () => Promise<void> }).load());
    await expect(page.getByText('Person 0001 Put Right').first()).toBeVisible();
    go();
    await expect(said(page, NOT_ALL)).toBeVisible();
    expect(files).toHaveLength(0);
    await expect(page.getByText('Person 0001 Put Right').first()).toBeVisible();
  });

  test('an answer the server says isn’t everyone is never saved as everyone', async ({ page }) => {
    const { desk, files } = await open(page, 240);
    desk.partial = true;
    await press(page, '#dlBtn');
    await expect(said(page, NOT_ALL)).toBeVisible();
    expect(files).toHaveLength(0);
  });

  test('a search that couldn’t reach everyone is asked for again, never saved as the few on the page', async ({ page }) => {
    const { desk, files } = await open(page, 240);
    desk.fails = (_off, q) => !!q;
    await page.locator('#q').fill('harbor');
    await expect(page.locator('#listZone [data-open]')).toHaveCount(2);   // of the hundred on the page
    await expect.poll(() => desk.asked.length).toBe(2);
    await press(page, '#dlBtn');
    await expect(said(page, NOT_ALL)).toBeVisible();
    expect(files).toHaveLength(0);
    desk.fails = () => false;
    await press(page, '#dlBtn');
    await expect(said(page, 'Downloaded 4 contacts as a spreadsheet.')).toBeVisible();
    expect(await saved(files)).toEqual(['Person 0050', 'Person 0100', 'Person 0150', 'Person 0200']);
  });

  test('a search typed while everyone was being read: nothing half is saved, and a second press meanwhile is answered', async ({ page }) => {
    const { desk, files } = await open(page, 240);
    let go = () => { /* set below */ };
    desk.hold = new Promise<void>((r) => { go = r; });
    await press(page, '#dlBtn');
    await expect.poll(() => desk.asked.filter((off) => off > 0).length).toBe(1);
    await press(page, '#dlBtn');
    await expect(said(page, 'Your contacts are still loading. Try again in a moment.')).toBeVisible();
    await page.locator('#q').fill('person 02');
    await expect.poll(() => desk.asked.filter((off) => !off).length).toBe(3);   // the list, the file, the search
    go();
    await expect(said(page, NOT_ALL)).toBeVisible();
    expect(files).toHaveLength(0);
  });
});
