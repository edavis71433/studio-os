import { test, expect, type Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';
import { trackerScript } from '../../supabase/functions/presence/lib/visits';

// Builder item 377: "Don't count my visits on this device", on a hosted site's ⋯ menu on Sites. It
// opens the site with ?dds-nocount=1, and the site's own counter (lib/visits.ts) keeps that browser
// out of its numbers from then on, with one small note in that browser for that site only. A
// visitor gets nothing kept. A site on its own host has no counter of ours, so no item. Every name
// and address here is made up; the site's pages are answered here, so nothing leaves this machine.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-06T18:00:00Z'); });
const base = { edition: 'presence', state: 'live', state_words: 'Live', domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'renews', at: '2027-01-01T00:00:00Z' } },
  team: [], tags: [], published_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-05T00:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null };
const NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: NAV, plan_key: 'agency', upsell: null } };

test('377: a hosted site’s menu offers to stop counting this device’s visits; a site on its own host doesn’t', async ({ page }) => {
  await installApp(page, { api: {
    '/portal/context': ctx,
    '/agency/sites': { data: [{ ...base, site_id: 's1', name: 'Bistro Nine', address: 'https://bistro.example/' }, { ...base, site_id: 's2', name: 'Garage Ten', edition: 'monitor', state: 'elsewhere', state_words: 'Hosted elsewhere', address: 'https://garage.example' }], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 },
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
  } as never });
  await page.goto('/sites.html');
  await page.locator('.scard[data-site="s1"] [data-menu="s1"]').click();
  const item = page.getByRole('menuitem', { name: 'Don’t count my visits on this device' });
  await expect(item).toHaveAttribute('href', 'https://bistro.example/?dds-nocount=1');
  await expect(item).toHaveAttribute('target', '_blank');
  // builder item 657 (Dec 12 live check): a click fired by a script opened no tab, as a browser opens a
  // new tab only from a person's own press. A real press opens the site once, at the address that keeps
  // the note (the site is answered here, so nothing leaves this machine).
  await page.context().route('https://bistro.example/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html lang="en"><head><title>Bistro Nine</title></head><body></body></html>' }));
  const [tab] = await Promise.all([page.context().waitForEvent('page'), item.click()]);
  await tab.waitForLoadState('domcontentloaded');
  expect(tab.url()).toBe('https://bistro.example/?dds-nocount=1');
  await tab.close();
  await page.keyboard.press('Escape');
  await page.locator('.scard[data-site="s2"] [data-menu="s2"]').click();
  await expect(page.getByRole('menuitem', { name: 'Don’t count my visits on this device' })).toHaveCount(0);
});

test('377: on the site, the press keeps one note and leaves the address clean; later visits aren’t sent; ?dds-nocount=0 counts again', async ({ page }) => {
  const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Menu</title></head><body><main><h1>Menu</h1></main>${trackerScript(SITE, 'https://db.example.supabase.co/functions/v1/presence')}</body></html>`;
  // what the counter sends is noted here, never sent
  await page.addInitScript(() => {
    const w = window as unknown as { __sent: unknown[] };
    w.__sent = [];
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (_u: string, body: string) => { w.__sent.push(JSON.parse(body)); return true; } });
  });
  await page.route('https://bistro.example/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html', body: PAGE }));
  const sent = () => page.evaluate(() => (window as unknown as { __sent: unknown[] }).__sent.length);
  const kept = () => page.evaluate(() => ({ note: localStorage.getItem('dds-nocount'), keys: localStorage.length }));
  const address = () => page.evaluate(() => location.pathname + location.search + location.hash);

  await page.goto('https://bistro.example/menu/');
  expect(await sent()).toBe(1);
  expect(await kept()).toEqual({ note: null, keys: 0 });   // a visitor: counted, nothing kept

  await page.goto('https://bistro.example/menu/?dds-nocount=1');
  expect(await sent()).toBe(0);
  expect(await kept()).toEqual({ note: '1', keys: 1 });    // the owner's press: one note, this site only
  expect(await address()).toBe('/menu/');                   // the flag left the address bar

  await page.goto('https://bistro.example/hours/?utm_source=flyer#today');
  expect(await sent()).toBe(0);                             // that browser's later visits aren't counted

  await page.goto('https://bistro.example/menu/?utm_source=flyer&dds-nocount=0');
  expect(await sent()).toBe(1);                             // counted again
  expect(await kept()).toEqual({ note: null, keys: 0 });
  expect(await address()).toBe('/menu/?utm_source=flyer');
});
