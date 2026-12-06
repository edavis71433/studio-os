import { test, expect, Page, Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 596 (the Nov 30 test, Files): an upload with a client picked went to the studio's own
// files and nothing new showed; Put back from the Trash left the library and its counts as they were
// until a reload; a new name typed and not saved went without a word when Delete was pressed; the
// Trash band said 0.6 KB beside a row's 665 B; and a client's file offered to become the studio
// website's share picture and icon. The fixtures follow routes/assets.ts, as files-trash-218 does.

const NOW = '2026-12-06T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const id = (n: number) => `dddddddd-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const CLIENT = 'c5555555-5555-4555-8555-555555555555';
const base = { tags: [], asset_status: 'approved', state: 'approved', created_at: '2026-11-01T00:00:00Z', favorite: false, in_use: false, kind: 'image', mime: 'image/png', bytes: 620000, width: 1600, height: 1100 };
const OWN = { ...base, id: id(1), name: 'Studio logo', alt_text: 'The studio logo' };
const THEIRS = { ...base, id: id(2), name: 'Maple Lane lawn', alt_text: 'A lawn', client_id: CLIENT, client_name: 'Maple Lane' };
const BACK = { ...base, id: id(3), name: 'Walk test file', alt_text: 'A green square', bytes: 665 };
const IN_TRASH = { id: BACK.id, name: BACK.name, kind: 'image', bytes: 665, folder: '', trashed_at: '2026-12-06T17:00:00Z', goes_at: '2027-01-05T17:00:00Z', days_left: 30, by: 'Eric', live: false, kept_live: false, thumb: null };
const NEW = { ...base, id: id(4), name: 'new-photo', alt_text: 'new-photo', created_at: '2026-12-06T18:00:00Z' };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const detail = (a: Record<string, unknown>) => ({ data: { asset: a, usage: [], usage_complete: true, on_live: false, versions: { has_history: false }, summary: { headline: '' } } });

/** Files with a small pretend server that remembers a put back and an upload. */
async function openFiles(page: Page) {
  const st = { back: false, uploaded: false };
  const writes: string[] = [];
  await page.addInitScript(() => { try { localStorage.setItem('dds-display:files', 'grid'); } catch { /* */ } });
  await installApp(page, { api: {
    '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } },
    '/assets/match': { data: { match: null } },
    '/assets/trash': (() => ({ data: { files: st.back ? [] : [IN_TRASH], days: 30, available: true } })) as never,
    '/assets': (() => {
      const assets = [OWN, THEIRS, ...(st.back ? [BACK] : []), ...(st.uploaded ? [NEW] : [])];
      return { data: { assets, total: assets.length, shown: assets.length, policy: 'immediate', trash: st.back ? 0 : 1 } };
    }) as never,
    [`/assets/${OWN.id}`]: detail(OWN), [`/assets/${THEIRS.id}`]: detail(THEIRS),
    [`/assets/${OWN.id}/social`]: { data: { crops: [], fallback_url: '', focal: '50% 50%', is_share_image: false, is_site_icon: false } },
    [`/assets/${THEIRS.id}/social`]: { data: { crops: [], fallback_url: '', focal: '50% 50%', is_share_image: false, is_site_icon: false } },
    [`/assets/${OWN.id}/cards`]: { data: { cards: [] } }, [`/assets/${THEIRS.id}/cards`]: { data: { cards: [] } },
  } });
  await page.route(/\/functions\/v1\/presence\/assets\/[0-9a-f-]{36}\/put-back$/, async (route: Route) => { writes.push('put-back'); st.back = true; await route.fulfill(json({ data: { ok: true } })); });
  await page.route(/\/functions\/v1\/presence\/media\/upload-url/, (route: Route) => { writes.push('upload-url'); return route.fulfill(json({ data: { media_id: NEW.id, upload_url: 'http://127.0.0.1:4173/__e2e_put__', storage_path: 'presence-media/x.png' } })); });
  await page.route(/__e2e_put__/, (route: Route) => { st.uploaded = true; return route.fulfill({ status: 200, body: '' }); });
  await page.route(new RegExp('/functions/v1/presence/assets/' + NEW.id + '$'), (route: Route) => route.request().method() === 'PATCH' ? route.fulfill(json({ data: { ok: true } })) : route.fallback());
  await page.goto('/files.html');
  await expect(page.locator(`.tile[data-open="${OWN.id}"]`)).toBeVisible();
  return { st, writes };
}
const client = (page: Page, key: string) => page.locator(`#rail [data-client="${key}"]`);
// the rail sits in a drawer on a phone; its buttons are pressed as a person would after opening it
const pick = (page: Page, key: string) => client(page, key).evaluate((b) => (b as HTMLElement).click());

test.describe('Files, Dec 6 (builder item 596)', () => {
  test('an upload with a client picked says where it went, and Studio shows it', async ({ page }) => {
    const t = await openFiles(page);
    await pick(page, CLIENT);
    await expect(client(page, CLIENT)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator(`.tile[data-open="${OWN.id}"]`)).toHaveCount(0);
    await page.setInputFiles('#picker', [{ name: 'new-photo.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]) }]);
    await expect(page.locator('.dds-toast')).toContainText('Uploaded 1 file. It went to your studio’s own files, not Maple Lane’s, so Studio is showing.');
    await expect(client(page, 'studio')).toHaveAttribute('aria-current', 'true');
    await expect(page.locator(`.tile[data-open="${NEW.id}"]`)).toBeVisible();
    expect(t.writes).toEqual(['upload-url']);
  });

  test('Put back from the Trash: the library and its counts follow at once, however the Trash is left', async ({ page }) => {
    await openFiles(page);
    await page.locator('#filters [data-col="trash"]').click();
    await expect(page.locator('.tband h2')).toHaveText('Trash');
    // one size format: the band says what the row says
    await expect(page.locator('.tband p')).toContainText('1 file · 665 B.');
    await expect(page.locator(`.trow[data-trash="${BACK.id}"] .ts`)).toContainText('665 B');
    await page.locator(`[data-putback="${BACK.id}"]`).click();
    await expect(page.locator('.dds-toast')).toContainText('“Walk test file” is back in Files.');
    await expect(page.locator('#filters [data-col="all"] .n')).toHaveText('3');   // the counts follow while the Trash is open
    await expect(page.locator('#tq')).toBeFocused();                               // and focus stays where it went
    // leaving through the client list shows it, as a reload would
    await pick(page, 'studio');
    await expect(page.locator(`.tile[data-open="${BACK.id}"]`)).toBeVisible();
    await expect(client(page, 'studio').locator('small')).toHaveText('2 files');
  });

  test('Delete says so when a new name was typed and not saved', async ({ page }) => {
    await openFiles(page);
    await page.locator(`.tile[data-open="${OWN.id}"]`).click();
    await page.locator('#f-name').fill('Studio logo, round');
    await page.locator('#panel [data-needs="delete"]').click();
    const q = page.locator('dialog.tq');
    await expect(q).toContainText('Move “Studio logo” to the Trash?');
    await expect(q).toContainText('The new name you typed, “Studio logo, round”, isn’t saved. It goes as “Studio logo”.');
    await q.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('#f-name')).toHaveValue('Studio logo, round');   // nothing lost by asking
    // nothing typed: nothing said
    await page.locator('#f-name').fill('Studio logo');
    await page.locator('#panel [data-needs="delete"]').click();
    await expect(q).not.toContainText('isn’t saved');
    await q.getByRole('button', { name: 'Cancel' }).click();
  });

  test('the studio website’s share picture and icon are offered for the studio’s own files only', async ({ page }) => {
    await openFiles(page);
    await page.locator(`.tile[data-open="${OWN.id}"]`).click();
    const slot = page.locator('#social-slot');
    await expect(slot.getByRole('button', { name: 'Use as share image' })).toBeVisible();
    await expect(slot.getByRole('button', { name: 'Use as site icon' })).toBeVisible();
    await page.locator('#panel .x').click();
    await page.locator(`.tile[data-open="${THEIRS.id}"]`).click();
    await expect(slot.locator('#notOwnSite')).toHaveText('This is Maple Lane’s, so it isn’t offered as your studio website’s share picture or icon.');
    await expect(slot.getByRole('button', { name: 'Use as share image' })).toHaveCount(0);
    await expect(slot.getByRole('button', { name: 'Use as site icon' })).toHaveCount(0);
  });
});
