import { test, expect } from '@playwright/test';
import { installApp } from './helpers/app';

// Builder item 360: the Health Center said "how every site is doing" and named no site. Its front
// is now one row per website (GET /admin/health-sites, lib/health_sites.ts); the plumbing is the
// second tab, "Behind the scenes", in plain words with a link on every "Needs a look".
const F = (state: string, words: string, href?: string) => ({ state, words, ...(href ? { href } : {}) });
const ROWS = { data: { rows: [
  { site_id: 's1', name: 'Cedar Dental', address: 'https://cedar-dental.example/', watched: false, attention: 1,
    online: F('ok', 'Live, checked every 15 minutes'), speed: F('ok', 'Fast for most visitors'), padlock: F('ok', 'On, renews by itself before Feb 1'),
    domain: F('attention', 'cedar-dental.example: Expires in 4 days', '/domains.html'), publish: F('ok', 'Dec 4'), google: F('ok', '42 clicks from Google search in November') },
  { site_id: 's2', name: 'Oak & Iron', address: 'https://oak-and-iron.example/', watched: true, attention: 0,
    online: F('ok', 'Answering'), speed: F('unknown', 'No visits measured yet'), padlock: F('ok', 'On: it answers securely'),
    domain: F('ok', 'oak-and-iron.example'), publish: F('off', 'Hosted elsewhere'), google: F('off', 'Search Console not connected') },
], drafts: 2, month_label: 'November', partial: false } };
const HC = { data: { overall: 'attention', areas: [
  { key: 'cron', label: 'Timed jobs', state: 'attention', detail: 'The 15-minute job last ran 3 hours ago. It should run every 15 minutes, so check it is still switched on.' },
  { key: 'usage', label: 'Usage', state: 'ok', detail: '2 sites live.' },
  { key: 'errors', label: 'Errors', state: 'ok', detail: 'No recent failures.' },
] } };

test('the front is one row per website, the ones that need a look first; the plumbing waits on its own tab', async ({ page }) => {
  await installApp(page, { api: { '/admin/health-center': HC, '/admin/health-sites': ROWS } });
  await page.goto('/admin-health.html');
  const sites = page.getByRole('tab', { name: 'Sites' }), behind = page.getByRole('tab', { name: /Behind the scenes/ });
  await expect(sites).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#behind')).toBeHidden();
  await expect(page.locator('.hs-sum')).toHaveText('2 websites: 1 needs a look.');
  await expect(page.locator('#sites')).toContainText('2 drafts that were never published are left out.');
  const first = page.locator('#sites tbody tr').first();
  await expect(first.locator('.hs-name b')).toHaveText('Cedar Dental');
  await expect(first.locator('.hs-name a')).toHaveAttribute('href', 'https://cedar-dental.example/');
  const dom = first.locator('[data-fact="domain"]');
  await expect(dom.getByRole('link', { name: 'cedar-dental.example: Expires in 4 days' })).toHaveAttribute('href', '/domains.html');
  await expect(dom.locator('.sr')).toHaveText('Needs a look: ');
  const oak = page.locator('#sites tbody tr[data-site="s2"]');
  await expect(oak).toContainText('Hosted elsewhere');   // builder item 657: the one live rule's word, never "On their own host"
  await expect(oak).not.toContainText('own host');
  await expect(oak.locator('[data-fact="google"]')).toHaveText('Search Console not connected');
  // the second tab says how many need a look behind the scenes, and opens with its own address
  await expect(behind.locator('.tcount')).toHaveText('1');
  await behind.click();
  await expect(page.locator('#behind')).toBeVisible();
  await expect(page.locator('#sites')).toBeHidden();
  expect(new URL(page.url()).hash).toBe('#behind');
  const cron = page.locator('.card.area', { hasText: 'Timed jobs' });
  await expect(cron.getByRole('link', { name: 'Timed jobs at Supabase' })).toHaveAttribute('href', /\/project\/qksstlqzbhesadrrofgn\/integrations\/cron\/jobs$/);
  await expect(cron.getByRole('link', { name: 'Timed jobs at Supabase' })).toHaveAttribute('target', '_blank');
  await expect(cron.locator('.pill')).toHaveText('Needs a look');
  expect(await cron.locator('.pill').evaluate((el) => getComputedStyle(el).textTransform)).toBe('none');   // it read "Needs A Look"
  // the arrow keys move between the two tabs
  await behind.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(sites).toBeFocused();
  await expect(page.locator('#sites')).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
});

test('#behind opens the plumbing directly, and a refresh keeps the tab', async ({ page }) => {
  await installApp(page, { api: { '/admin/health-center': HC, '/admin/health-sites': ROWS } });
  await page.goto('/admin-health.html#behind');
  await expect(page.getByRole('tab', { name: /Behind the scenes/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.card.area', { hasText: 'Usage' })).toBeVisible();
  await page.locator('#refreshBtn').evaluate((b: HTMLButtonElement) => b.click());
  await expect(page.locator('#behind')).toBeVisible();
  await expect(page.locator('.card.area', { hasText: 'Usage' })).toBeVisible();
});

test('before the server has the list, the front says when it comes, and the plumbing still works', async ({ page }) => {
  await installApp(page, { api: { '/admin/health-center': HC } });
  await page.route(/\/functions\/v1\/presence\/admin\/health-sites$/, (r) => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) }));
  await page.goto('/admin-health.html');
  await expect(page.locator('#sites')).toContainText('The list of websites arrives with the next release.');
  await page.getByRole('tab', { name: /Behind the scenes/ }).click();
  await expect(page.locator('.card.area', { hasText: 'Timed jobs' })).toBeVisible();
});

test('on a phone each website is a card of labelled answers, and nothing scrolls sideways', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'the phone layout');
  await installApp(page, { api: { '/admin/health-center': HC, '/admin/health-sites': ROWS } });
  await page.goto('/admin-health.html');
  const cell = page.locator('#sites tbody tr').first().locator('[data-fact="online"]');
  await expect(cell).toBeVisible();
  expect(await cell.evaluate((td) => getComputedStyle(td, '::before').content)).toBe('"Online"');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // the two tabs are full-size taps
  for (const name of ['Sites', /Behind the scenes/]) expect((await page.getByRole('tab', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
