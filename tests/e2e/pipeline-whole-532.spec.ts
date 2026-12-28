import { test, expect, type Page, type Download } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { headerAction } from './helpers/page-header';

// Sales item 532: Download and Print on Pipeline hold every deal in the view, or nothing, as Contacts does since 445. The
// list is read a page at a time, and a page that couldn't be read left deals out of the file while it said “Downloaded 100
// deals as a spreadsheet.” Every name below is made up.
const did = (n: number) => `dddddddd-5320-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n: number) => `cccccccc-5320-4000-8000-${String(n).padStart(12, '0')}`;
const pad = (n: number) => String(n).padStart(4, '0');
const deal = (n: number, over: Record<string, unknown> = {}) => ({ id: did(n), title: `Deal ${pad(n)}`, stage: n % 2 ? 'lead' : 'proposal', source: 'manual', expected_value_cents: 10000, expected_close: null, contact_id: cid(n), converted_client_id: null, assigned_to: null, updated_at: new Date(Date.parse('2026-12-20T18:00:00Z') - n * 60_000).toISOString(), created_at: '2026-12-01T18:00:00Z', next_step: null, next_step_at: null, found_via: null, ...over });
type Row = ReturnType<typeof deal>;
type Desk = { deals: Row[]; asked: number[]; names: number; fails: (off: number, p: URLSearchParams) => boolean; namesFail: boolean; hold: Promise<void> | null };
/** Pipeline, a hundred a page, newest change first, like the server. */
async function serve(page: Page, many: number, over: (n: number) => Record<string, unknown> = () => ({})): Promise<Desk> {
  const desk: Desk = { deals: Array.from({ length: many }, (_, i) => deal(i + 1, over(i + 1))), asked: [], names: 0, fails: () => false, namesFail: false, hold: null };
  const down = { status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed', message: 'We couldn’t load your pipeline just now.' }) };
  await page.route(/\/functions\/v1\/presence\/sales\/deals(\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const p = new URL(route.request().url()).searchParams, off = Number(p.get('offset')) || 0, q = (p.get('q') || '').toLowerCase(), limit = Number(p.get('limit')) || 25;
    desk.asked.push(off);
    if (desk.hold && off) await desk.hold;
    if (desk.fails(off, p)) return route.fulfill(down);
    const all = desk.deals.filter((d) => (!p.get('stage') || d.stage === p.get('stage')) && (p.get('open') !== '1' || !['won', 'lost'].includes(d.stage)) && (!q || `${d.title} person ${d.title.slice(5)}`.toLowerCase().includes(q)))
      .sort((a, b) => (a.updated_at > b.updated_at ? -1 : 1));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: all.slice(off, off + limit), limit, offset: off }) });
  });
  await page.route(/\/functions\/v1\/presence\/sales\/contacts\?/, async (route) => {
    const p = new URL(route.request().url()).searchParams, ids = (p.get('ids') || '').split(',').filter(Boolean);
    desk.names += 1;
    if (desk.namesFail && ids.length) return route.fulfill(down);
    const people = desk.deals.filter((d) => (ids.length ? ids.includes(d.contact_id) : true)).slice(0, 100).map((d) => ({ id: d.contact_id, name: `Person ${d.title.slice(5)}`, email: `p${d.title.slice(5)}@example.com`, company: '' }));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: people, limit: 100, offset: 0, total: desk.deals.length }) });
  });
  return desk;
}
async function open(page: Page, many: number, view = 'list', over?: (n: number) => Record<string, unknown>) {
  await installApp(page);
  await page.addInitScript((v) => { localStorage.setItem('dds-display:pipeline', v); }, view);
  const desk = await serve(page, many, over), files: Download[] = [];
  page.on('download', (d) => files.push(d));
  await page.goto('/pipeline.html');
  return { desk, files };
}
const cards = (page: Page) => page.locator('#list .card');
/** The rows of the one file saved. The browser hands the file over a moment after the page says so. */
const saved = async (files: Download[]) => {
  await expect.poll(() => files.length).toBe(1);
  return readFileSync(await files[0].path() as string, 'utf8').split('\r\n').filter(Boolean).slice(1).map((l) => l.split(','));
};
/** The sentence the page says, capitals and all: by plain words, “nothing was downloaded” would pass for “Downloaded”. */
const said = (page: Page, text: string) => page.locator('.dds-toast').filter({ hasText: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
/** Download and Print are in the header's ⋯ on a phone. */
const press = async (page: Page, id: string) => { await (await headerAction(page, id)).click(); };
const NOT_ALL = 'We couldn’t get every deal in this view, so nothing was downloaded.';

test.describe('Pipeline: every deal in the view, or nothing (sales item 532)', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-26T20:00:00Z'); });

  test('a page that can’t be read: nothing is downloaded, that is said, and Try again gets every deal @touch', async ({ page }) => {
    const { desk, files } = await open(page, 240);
    await expect(cards(page)).toHaveCount(100);
    desk.fails = (off) => off > 150;   // the third page
    await press(page, '#dlBtn');
    await expect(said(page, NOT_ALL)).toBeVisible();
    await expect(said(page, 'Downloaded')).toHaveCount(0);
    expect(files).toHaveLength(0);
    await expect(page.locator('#listMore')).toBeEnabled();   // the list is as it was, and still offers the rest
    desk.fails = () => false;
    await said(page, NOT_ALL).getByRole('button', { name: 'Try again' }).click();
    await expect(said(page, 'Downloaded 240 deals as a spreadsheet.')).toBeVisible();
    const got = await saved(files);
    expect([got.length, got[0].slice(0, 2), got[239].slice(0, 2)]).toEqual([240, ['Deal 0001', 'Person 0001'], ['Deal 0240', 'Person 0240']]);
    await expect(cards(page)).toHaveCount(240);   // the list shows them all now too
  });

  test('Print says the same, and prints nothing', async ({ page }) => {
    const { desk } = await open(page, 240);
    await expect(cards(page)).toHaveCount(100);
    await page.evaluate(() => { const w = window as unknown as { __prints: number; print: () => void }; w.__prints = 0; w.print = () => { w.__prints += 1; }; });
    desk.fails = (off) => off > 0;
    await press(page, '#printBtn');
    await expect(said(page, 'We couldn’t get every deal in this view, so nothing was printed.')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __prints: number }).__prints)).toBe(0);
    await expect(page.locator('#ddsPrint')).toHaveCount(0);
  });

  test('more than a thousand deals are all in the file, from the table and from the board', async ({ page }) => {
    const { files } = await open(page, 1230, 'table');
    await expect(page.locator('#table tbody .dds-rowgo')).toHaveCount(100);
    await press(page, '#dlBtn');
    await expect(said(page, 'Downloaded 1230 deals as a spreadsheet.')).toBeVisible({ timeout: 30_000 });
    expect(new Set((await saved(files)).map((r) => r[0])).size).toBe(1230);
    files.length = 0;
    await page.getByRole('button', { name: 'Board' }).first().click();
    await expect(page.locator('#board .bcard').first()).toBeVisible();
    await press(page, '#dlBtn');
    await expect.poll(async () => (files.length ? (await saved(files)).length : 0), { timeout: 30_000 }).toBe(1230);
  });

  for (const [what, change] of [
    ['removed', (d: Desk) => { d.deals = d.deals.filter((x) => x.title !== 'Deal 0005'); }],
    ['worked on', (d: Desk) => { d.deals = d.deals.map((x) => (x.title === 'Deal 0190' ? { ...x, updated_at: '2026-12-26T19:59:00Z' } : x)); }],
  ] as [string, (d: Desk) => void][]) test(`a deal ${what} elsewhere while the pages are being read: nothing is saved short, and Try again gets every deal`, async ({ page }) => {
    const { desk, files } = await open(page, 240);
    await expect(cards(page)).toHaveCount(100);
    let go = () => { /* set below */ };
    desk.hold = new Promise<void>((r) => { go = r; });
    await press(page, '#dlBtn');
    await expect.poll(() => desk.asked.filter((off) => off > 0).length).toBe(1);
    change(desk); go();
    await expect(said(page, NOT_ALL)).toBeVisible();
    expect(files).toHaveLength(0);
    await said(page, NOT_ALL).getByRole('button', { name: 'Try again' }).click();
    await expect(said(page, `Downloaded ${desk.deals.length} deals as a spreadsheet.`)).toBeVisible();
    expect((await saved(files)).map((r) => r[0]).sort()).toEqual(desk.deals.map((d) => d.title).sort());
  });

  test('a search that finds more than a hundred deals: all of them are in the file, also by a person’s name', async ({ page }) => {
    const { files } = await open(page, 240);
    await expect(cards(page)).toHaveCount(100);
    await page.locator('#dealSearch').fill('person 0');
    await expect(page.getByText('Showing the first 100 deals that match.')).toBeVisible();
    await press(page, '#dlBtn');
    await expect(said(page, 'Downloaded 240 deals as a spreadsheet.')).toBeVisible();
    expect(await saved(files)).toHaveLength(240);
  });

  test('a search that couldn’t reach every deal is never saved as the few on the page', async ({ page }) => {
    const { desk, files } = await open(page, 240);
    await expect(cards(page)).toHaveCount(100);
    desk.fails = (off, p) => !!p.get('q') || off > 0;
    await page.locator('#dealSearch').fill('person 01');
    await expect(cards(page)).toHaveCount(1);   // of the hundred on the page: Person 0100
    await expect.poll(() => desk.asked.length).toBe(2);
    await press(page, '#dlBtn');
    await expect(said(page, NOT_ALL)).toBeVisible();
    expect(files).toHaveLength(0);
    desk.fails = () => false; desk.namesFail = true;   // the deals come, and who they are for doesn't: by a person's name, deals would be missing
    await press(page, '#dlBtn');
    await expect(said(page, NOT_ALL)).toBeVisible();
    await expect(said(page, NOT_ALL)).toHaveCount(1);   // each try takes the last one's answer away
    expect(files).toHaveLength(0);
    desk.namesFail = false;
    await press(page, '#dlBtn');
    await expect(said(page, 'Downloaded 100 deals as a spreadsheet.')).toBeVisible();
    await expect(said(page, NOT_ALL)).toHaveCount(0);   // never “nothing was downloaded” beside “Downloaded”
    expect((await saved(files)).map((r) => r[0])).toEqual(Array.from({ length: 100 }, (_, i) => `Deal ${pad(100 + i)}`));
  });

  test('a list that couldn’t be opened at all is never saved as an empty one, or as the one before it', async ({ page }) => {
    const { desk, files } = await open(page, 40);
    await expect(cards(page)).toHaveCount(40);
    desk.fails = () => true;
    await page.locator('#filters .chip[data-stage="proposal"]').click();
    await expect(page.locator('#list').getByText(/couldn’t load/)).toBeVisible();
    await press(page, '#dlBtn');
    await expect(said(page, NOT_ALL)).toBeVisible();
    expect(files).toHaveLength(0);
    desk.fails = () => false;
    await press(page, '#dlBtn');
    await expect(said(page, 'Downloaded 20 deals as a spreadsheet.')).toBeVisible();
    await expect(cards(page)).toHaveCount(20);
  });

  test('nothing is read again when the whole view is already there', async ({ page }) => {
    const { desk, files } = await open(page, 40);
    await expect(cards(page)).toHaveCount(40);
    const before = desk.asked.length;
    await press(page, '#dlBtn');
    await expect(said(page, 'Downloaded 40 deals as a spreadsheet.')).toBeVisible();
    expect([(await saved(files)).length, desk.asked.length]).toEqual([40, before]);
  });
});
