import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 1010: Replace in Files moves every place that uses a file, and what already went out keeps the one it was
// sent with. This is what the file's panel says of it. The server's side is tests/presence/replace_keeps_1010_test.mjs.
// Every name here is invented.
const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fulfil = (route: Route, data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
const file = (n: number, name: string, metadata: Record<string, unknown> = {}) => ({ id: id(n), name, kind: 'image', mime: 'image/jpeg', alt_text: 'A loaf on a board', metadata: { title: name, ...metadata }, created_at: '2026-12-20T18:00:00Z', tags: [], collection: '', asset_status: 'approved', state: 'approved', favorite: false, in_use: true, bytes: 120000, width: 800, height: 600 });
const OLD = file(1, 'Morning loaf'), NEW = file(9, 'Morning loaf', { replaces: OLD.id });
const PROPOSAL = id(21), DEAL = id(22), PROJECT = id(23), REQUEST = id(24), CLIENT = id(30);
const USES = [
  { surface: 'section', label: 'the Photo gallery section “Our work” on your Home page', live: true },
  { surface: 'email', label: 'the email “Holiday hours” (scheduled)', live: false, site: false },
  { surface: 'portal', label: 'the cover of your client portal', live: false, site: false },
  { surface: 'handover', label: 'the hand-over kit', live: false, site: false },
  { surface: 'cost', label: 'the receipt on the cost “Print run”', live: false, site: false, at: DEAL },
  { surface: 'proposal', label: 'the cover of the proposal “A new website” (already sent)', live: false, site: false, sent: true, at: PROPOSAL },
  { surface: 'message', label: 'an attachment in a project message', live: false, site: false, sent: true, at: PROJECT },
  { surface: 'request', label: 'an attachment in a support request', live: false, site: false, sent: true, at: REQUEST },
];

test.beforeEach(({ page }) => pinClock(page));

async function open(page: Page, usage: unknown[], opts: { client?: string; keeps?: string[]; newer?: string[] } = {}) {
  let list = [OLD];
  const detail = (a: typeof OLD) => ({ asset: a, usage, usage_complete: true, summary: { headline: '' }, versions: a === NEW ? { has_history: true, prior: { id: OLD.id, name: OLD.name } } : { has_history: false, prior: null } });
  await installApp(page, { api: { '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } } } as never });
  await page.route(/\/presence\/assets\?/, (r) => fulfil(r, { assets: list, total: 1, shown: 1, policy: 'immediate' }));
  await page.route('**/functions/v1/presence/media/upload-url', (r) => fulfil(r, { media_id: NEW.id, upload_url: 'https://files.example/put' }));
  await page.route('https://files.example/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.route(/\/presence\/assets\/aaaaaaaa-[^/?]+$/, (r) => fulfil(r, r.request().method() === 'GET' ? detail(r.request().url().endsWith(NEW.id) ? NEW : OLD) : { ok: true }));
  await page.route(`**/functions/v1/presence/assets/${OLD.id}/replace`, (r) => { list = [NEW]; return fulfil(r, { ok: true, pending: false, affects: [], keeps: opts.keeps || [], requires_publish: true }); });
  await page.route(`**/functions/v1/presence/assets/${NEW.id}/rollback`, (r) => { list = [OLD]; return fulfil(r, { ok: true, affects: [], keeps: opts.newer || [], requires_publish: true }); });
  await page.goto('/files.html' + (opts.client ? '?client=' + opts.client : ''));
  await page.locator(`[data-open="${OLD.id}"]`).click();
  await expect(page.locator('#panel .ptitle')).toHaveText('Morning loaf');
  return page.locator('#panel');
}
const pick = (page: Page) => page.locator('#replacer').setInputFiles({ name: 'loaf-2.png', mimeType: 'image/png', buffer: PNG });

test('each place beside the website opens on its own record, and Replace says which ones stay', async ({ page }) => {
  const panel = await open(page, USES, {
    keeps: ['the email “Spring menu” (already sent)', 'the cover of the proposal “A new website” (already sent)', 'an attachment in a project message', 'an attachment in a support request', 'a file sent with the email “Your photos”'],
    newer: ['an attachment in a project message'],
  });
  const goes = (name: RegExp, to: string) => expect(panel.locator('#whereUsed').getByRole('link', { name })).toHaveAttribute('href', to);
  await goes(/Holiday hours/, '/broadcasts.html');
  await goes(/client portal/, '/client-portal.html');
  await goes(/Print run/, `/crm.html?tab=deal&deal=${DEAL}`);
  await goes(/A new website/, `/proposal.html?id=${PROPOSAL}`);
  await goes(/project message/, `/projects.html?project=${PROJECT}`);
  await goes(/support request/, `/projects.html?support=${REQUEST}`);
  // the studio writes the hand-over kit, so its owner reads the place and has no page of theirs to open
  await expect(panel.locator('#whereUsed li', { hasText: 'The hand-over kit' })).toBeVisible();
  await expect(panel.locator('#whereUsed').getByRole('link', { name: /hand-over kit/ })).toHaveCount(0);

  await pick(page);
  const ask = page.locator('dialog[open]');
  await expect(ask).toContainText('This updates it in 5 places. What already went out keeps the file it was sent with.');
  await ask.getByRole('button', { name: 'Replace' }).click();
  await expect(panel.locator('#staysWords')).toHaveText('What already went out keeps the earlier file: the email “Spring menu” (already sent), the cover of the proposal “A new website” (already sent), an attachment in a project message and 2 more.');

  await panel.getByRole('button', { name: 'Undo replace' }).click();
  await expect(ask).toContainText('This puts the earlier file back everywhere this one is used. What already went out stays as it was sent.');
  await ask.getByRole('button', { name: 'Restore' }).click();
  await expect(panel.locator('#staysWords')).toHaveText('What already went out keeps the newer file: an attachment in a project message.');
});

test('with nothing sent, Replace counts the places and says no more', async ({ page }) => {
  const panel = await open(page, USES.slice(0, 2));
  await pick(page);
  const ask = page.locator('dialog[open]');
  await expect(ask).toContainText('This updates it in 2 places.');
  await expect(ask).not.toContainText('already went out');
  await ask.getByRole('button', { name: 'Replace' }).click();
  await expect(panel.getByRole('button', { name: 'Undo replace' })).toBeVisible();
  await expect(panel.locator('#staysWords')).toHaveCount(0);
});

test('in a client’s Files the links stay with that client, and the kit opens from Sites', async ({ page }) => {
  const panel = await open(page, USES, { client: CLIENT });
  const goes = (name: RegExp, to: string) => expect(panel.locator('#whereUsed').getByRole('link', { name })).toHaveAttribute('href', to);
  await goes(/Holiday hours/, `/broadcasts.html?client=${CLIENT}`);
  await goes(/Print run/, `/crm.html?tab=deal&deal=${DEAL}&client=${CLIENT}`);
  await goes(/hand-over kit/, `/sites.html#kit=${CLIENT}`);
});

test('a Designer reads that something outside the website uses it, with no link', async ({ page }) => {
  const panel = await open(page, [USES[0], { surface: 'business', label: 'something outside the website', live: false, site: false }]);
  await expect(panel.locator('#whereUsed li', { hasText: 'Something outside the website' })).toBeVisible();
  await expect(panel.locator('#whereUsed').getByRole('link')).toHaveCount(1);
});
