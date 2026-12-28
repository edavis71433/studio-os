import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { PAGE_ID, DEAL_ID, editorRead } from './helpers/proposal-page-fixture';

// Builder item 1229: a copy of a client's file is that client's. Files showed it as the studio's own, a proposal for
// somebody else offered it for the cover, and one nobody can tell was called the studio's too. The server says whose
// each is now (tests/presence/originals_1229_test.mjs); here is what the pages do with it. Made-up names only.

const NOW = '2026-12-27T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const id = (n: number) => `dddddddd-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const ELM = 'c5555555-5555-4555-8555-555555555555';
const base = { tags: [], asset_status: 'approved', state: 'approved', created_at: '2026-11-01T00:00:00Z', favorite: false, in_use: false, kind: 'image', mime: 'image/png', bytes: 620000, width: 1600, height: 1100 };
const OWN = { ...base, id: id(1), name: 'Studio front door', alt_text: 'Studio front door' };
const PLAN = { ...base, id: id(2), name: 'Floor plan', alt_text: 'Floor plan', client_id: ELM, client_name: 'Elm Yoga', project_id: 'p1' };
const COPY = { ...base, id: id(3), name: 'Floor plan (copy)', alt_text: 'Floor plan (copy)', client_id: ELM, client_name: 'Elm Yoga', client_private: true };
const LOST = { ...base, id: id(4), name: 'Old sketch (copy)', alt_text: 'Old sketch (copy)', whose_unknown: true };
const detail = (a: Record<string, unknown>) => ({ data: { asset: a, usage: [], usage_complete: true, on_live: false, versions: { has_history: false }, summary: { headline: '' } } });
const nobodyTold = (files: Array<Record<string, unknown>>) => files.map(({ client_id: _c, client_name: _n, whose_unknown: _w, ...a }) => a);
const social = { data: { crops: [], fallback_url: '', focal: '50% 50%', is_share_image: false, is_site_icon: false } };

async function openFiles(page: Page, view: 'grid' | 'table' = 'grid', unread = false) {
  const t = { files: [OWN, PLAN, COPY, LOST] as Array<Record<string, unknown>>, unread };
  if (unread) t.files = nobodyTold(t.files);
  await page.addInitScript((v) => { try { localStorage.setItem('dds-display:files', v); } catch { /* */ } }, view);
  await installApp(page, { api: {
    '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } }, '/assets/match': { data: { match: null } },
    '/assets': (() => ({ data: { assets: t.files.map((a) => ({ ...a })), total: t.files.length, shown: t.files.length, policy: 'immediate', trash: 0, ...(t.unread ? { whose_unread: true } : {}) } })) as never,
    ...Object.fromEntries([OWN, PLAN, COPY, LOST].flatMap((a) => [[`/assets/${a.id}`, detail(a)], [`/assets/${a.id}/social`, social], [`/assets/${a.id}/cards`, { data: { cards: [] } }]])),
  } });
  await page.goto('/files.html');
  await expect(page.locator(`[data-open="${OWN.id}"]`)).toBeVisible();
  return t;
}
const card = (page: Page, key: string) => page.locator(`#rail [data-client="${key}"]`);
const pick = (page: Page, key: string) => card(page, key).evaluate((b) => (b as HTMLElement).click());   // the rail sits in a drawer on a phone

test.describe('Files says whose a copy is (builder item 1229)', () => {
  test('one nobody can tell has a place of its own, and isn’t the studio’s', async ({ page }) => {
    await openFiles(page);
    await expect(card(page, 'studio').locator('small')).toHaveText('1 file');
    await expect(card(page, ELM).locator('small')).toHaveText('2 files');
    await expect(card(page, 'unknown').locator('b')).toHaveText('Can’t tell whose');
    await expect(page.locator(`.tile[data-open="${LOST.id}"]`)).toContainText('Can’t tell whose');
    await pick(page, 'studio');
    await expect(page.locator(`.tile[data-open="${OWN.id}"]`)).toBeVisible();
    await expect(page.locator(`.tile[data-open="${LOST.id}"]`)).toHaveCount(0);
    await pick(page, 'unknown');
    await expect(page.locator(`.tile[data-open="${LOST.id}"]`)).toBeVisible();
    await expect(page.locator('.tile[data-open]')).toHaveCount(1);
  });

  test('its panel says so, and it isn’t offered as the studio website’s share picture', async ({ page }) => {
    await openFiles(page);
    await page.locator(`.tile[data-open="${LOST.id}"]`).click();
    await expect(page.locator('#panel')).toContainText('We can’t tell whose this file is. It may be a client’s.');
    await expect(page.locator('#notOwnSite')).toHaveText('We can’t tell whose this is, so it isn’t offered as your studio website’s share picture or icon.');
    await expect(page.locator('#social-slot').getByRole('button', { name: 'Use as share image' })).toHaveCount(0);
    await page.locator('#panel .x').click();
    // the studio's own says nothing of it
    await page.locator(`.tile[data-open="${OWN.id}"]`).click();
    await expect(page.locator('#social-slot').getByRole('button', { name: 'Use as share image' })).toBeVisible();
    await expect(page.locator('#panel')).not.toContainText('tell whose');
  });

  test('a private copy says who it is private to, and not that it is on their record', async ({ page }) => {
    await openFiles(page);
    await pick(page, ELM);
    await page.locator(`.tile[data-open="${COPY.id}"]`).click();
    await expect(page.locator('#f-private-note')).toHaveText('Only shows under Elm Yoga. Never offered when you pick images for a site.');
  });

  test('the list view says it in the Client column, after the clients and before the studio’s own', async ({ page }, info) => {
    await openFiles(page, 'table');
    const cell = (a: { id: string }) => page.locator(`tr[data-open="${a.id}"] td.cli`);
    await expect(cell(LOST)).toHaveText('Can’t tell whose');
    await expect(cell(OWN)).toHaveText('Studio');
    if (info.project.name !== 'desktop-chromium') return;   // the column headings are a computer's
    await page.getByRole('button', { name: 'Client', exact: true }).click();
    await expect.poll(() => page.locator('tr[data-open]').evaluateAll((r) => r.map((x) => x.getAttribute('data-open')))).toEqual([PLAN.id, LOST.id, OWN.id]);
  });

  test('when whose they are can’t be read, none is called the studio’s own', async ({ page }) => {
    const t = await openFiles(page);
    await pick(page, 'studio');
    t.unread = true; t.files = nobodyTold(t.files);
    await page.evaluate(() => (window as unknown as { load: (soft?: boolean) => Promise<void> }).load(true));
    await expect(page.locator('.dds-toast')).toContainText('We couldn’t read whose each file is just now, so all of them are showing. Refresh to try again.');
    await expect(page.locator(`.tile[data-open="${PLAN.id}"]`)).toContainText('Can’t tell whose');
    await expect(page.locator('#rail [data-client="studio"]')).toHaveCount(0);
    t.unread = false; t.files = [OWN, PLAN, COPY, LOST];
    await page.evaluate(() => (window as unknown as { load: (soft?: boolean) => Promise<void> }).load(true));
    await expect(card(page, 'studio').locator('small')).toHaveText('1 file');
  });
  test('…also when it can’t be read as the page is opened', async ({ page }) => {
    const t = await openFiles(page, 'grid', true);
    await expect(page.locator('.dds-toast')).toContainText('We couldn’t read whose each file is just now, so all of them are showing. Refresh to try again.');
    await expect(page.locator(`.tile[data-open="${PLAN.id}"]`)).toContainText('Can’t tell whose');
    await expect(page.locator(`.tile[data-open="${OWN.id}"]`)).toContainText('Can’t tell whose');
    t.unread = false; t.files = [OWN, PLAN, COPY, LOST];
    await page.evaluate(() => (window as unknown as { load: (soft?: boolean) => Promise<void> }).load(true));
    await expect(page.locator(`.tile[data-open="${PLAN.id}"]`)).toContainText('Elm Yoga');
    await expect(page.locator(`.tile[data-open="${OWN.id}"]`)).not.toContainText('Can’t tell whose');
  });
});

const READ = `GET /sales/proposals/${PAGE_ID}/page`, SAVE = `PUT /sales/proposals/${PAGE_ID}/page`;
const DOT = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const pic = (a: Record<string, unknown>) => ({ ...a, thumb: 'https://qksstlqzbhesadrrofgn.supabase.co/storage/v1/object/sign/presence-media/x.jpg?token=t' });
async function openCover(page: Page, body: Record<string, unknown>) {
  await page.route('**/storage/v1/object/**', (r) => r.fulfill({ status: 200, contentType: 'image/gif', body: DOT }));
  const saves: Array<{ page: { cover: { photo_id: string } } }> = [];
  await installApp(page, { api: {
    [READ]: editorRead(),
    [SAVE]: (sent: { page: { cover: { title: string; photo_id: string } } }) => { saves.push(sent); return { data: { id: PAGE_ID, title: sent.page.cover.title, status: 'draft' } }; },
    'GET /assets': { data: body },
  } });
  await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
  await expect(page.locator('.pp')).toBeVisible();
  await page.getByRole('button', { name: 'Add a photo' }).click();
  return saves;
}
test.describe('A proposal’s cover photo (builder item 1229)', () => {
  test('another client’s copy stays out; one nobody can tell comes last and says so', async ({ page }) => {
    const saves = await openCover(page, { assets: [pic(LOST), pic({ ...COPY, client_private: undefined }), pic(OWN)] });
    const tiles = page.locator('#phGrid [data-ph]'), say = page.locator('#phSay');
    await expect(tiles).toHaveCount(2);
    expect(await tiles.evaluateAll((b) => b.map((x) => x.getAttribute('data-ph')))).toEqual([OWN.id, LOST.id]);
    await expect(tiles.nth(1)).toContainText('Can’t tell whose');
    const lost = page.getByRole('button', { name: 'Old sketch (copy). We can’t tell whose this is' });
    await lost.click();
    await expect(say).toHaveText('We can’t tell whose this photo is. It may be another client’s, so use it only if you know it isn’t.');
    const seen = await new AxeBuilder({ page }).include('.ed-dlg').analyze();
    expect(seen.violations.map((v) => v.id)).toEqual([]);
    await page.getByRole('button', { name: 'Studio front door' }).click();
    await expect(say).toHaveText('');
    await lost.click();
    await page.getByRole('button', { name: 'Use this photo' }).click();
    await expect.poll(() => saves.at(-1)?.page.cover.photo_id, { timeout: 8000 }).toBe(LOST.id);
  });

  test('when whose they are can’t be read, no photo is offered, and it says why', async ({ page }) => {
    await openCover(page, { assets: [pic(OWN), pic({ ...PLAN, client_id: undefined, client_name: undefined })], whose_unread: true });
    await expect(page.locator('#phGrid')).toHaveText('We couldn’t tell whose your photos are just now, so they aren’t shown. Close this and try again, or upload one.');
    await expect(page.locator('#phGrid [data-ph]')).toHaveCount(0);
    await expect(page.locator('#phUp')).toBeVisible();
    // one uploaded now is the studio's own: it shows, chosen, and the line stays true
    await page.route(/\/functions\/v1\/presence\/media\/upload-url/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { media_id: OWN.id, upload_url: 'http://127.0.0.1:4173/__e2e_put__', storage_path: 'presence-media/x.png' } }) }));
    await page.route(/__e2e_put__/, (r) => r.fulfill({ status: 200, body: '' }));
    await page.route(new RegExp('/functions/v1/presence/assets/' + OWN.id + '$'), (r) => (r.request().method() === 'PATCH' ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) }) : r.fallback()));
    await page.setInputFiles('#phFile', [{ name: 'front-door.gif', mimeType: 'image/png', buffer: DOT }]);
    await expect(page.locator('#phGrid [data-ph]')).toHaveCount(1);
    await expect(page.locator('#phGrid')).toContainText('We couldn’t tell whose your other photos are just now');
    await expect(page.locator('#phUse')).toBeEnabled();
  });
});
