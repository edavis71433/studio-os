import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 303 (Nov 30 proving pass, fix first): from a client's Contacts, "Send an update" opened
// the studio's own composer. It showed the studio's lists under the studio's name, and the list picked
// on the client was gone, so the next press could have emailed the studio's contacts. shell.js
// sendTo() dropped ?client= from the address. These tests answer every read by the business it asks
// for (the x-dds-scope-site header), so a composer opened without the client shows the studio's lists.
const CLIENT = 'aaaaaaaa-3030-4303-8303-aaaaaaaaaaaa';
const STUDIO = 'dddddddd-3030-4303-8303-dddddddddddd';
const LIST = 'bbbbbbbb-3030-4303-8303-bbbbbbbbbbbb';
const PERSON = { id: 'cccccccc-3030-4303-8303-cccccccccccc', name: 'Pat Lee', email: 'pat@maple.example', phone: '', company: '', client_id: null, updated_at: '2026-11-20T00:00:00Z' };
const ctx = (scope: { site_id: string; name: string } | null) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV,
  scope,
} });
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
// each business's own lists: the client's has the list just picked on it; the studio's has its contacts
const SEGS: Record<string, unknown> = {
  [CLIENT]: { data: { segments: [
    { key: 'contacts', label: 'All contacts', description: '', count: 3 },
    { key: `list:${LIST}`, label: 'Picked on Nov 30 · 1 person', description: 'A list you picked · 1 person', count: 1, list: true },
  ] } },
  '': { data: { segments: [
    { key: 'customers', label: 'Your customers', description: '', count: 5 },
    { key: 'contacts', label: 'All contacts', description: '', count: 7 },
  ] } },
};
const NAMES: Record<string, string> = { [CLIENT]: 'Maple Lawn Care', '': 'Bright Studio' };

/** Contacts and the composer, each read answered for the business it names. */
async function serve(page: Page) {
  const seen: string[] = [];
  await pinClock(page);   // the fixtures hold dates (a person's last change, a list picked on Nov 30)
  await installApp(page, { api: { '/sales/contacts': { data: [PERSON] } } });
  await page.route(/\/functions\/v1\/presence\/(portal\/context|identity|broadcasts\/segments|broadcasts|broadcasts\/welcome|agency\/update-templates|broadcasts\/lists)(\?|$)/, (route) => {
    const scope = route.request().headers()['x-dds-scope-site'] || '';
    const who = scope === CLIENT ? CLIENT : '';
    const path = new URL(route.request().url()).pathname.replace(/^.*\/presence/, '');
    seen.push(`${route.request().method()} ${path} ${who ? 'client' : 'studio'}`);
    if (path === '/portal/context') return json(route, ctx(who ? { site_id: CLIENT, name: 'Maple Lawn Care' } : null));
    if (path === '/identity') return json(route, { data: { business_name: NAMES[who], site_id: who || STUDIO } });
    if (path === '/broadcasts/segments') return json(route, SEGS[who]);
    if (path === '/broadcasts') return json(route, { data: { broadcasts: [] } });
    if (path === '/broadcasts/lists') return json(route, { data: { id: LIST, key: `list:${LIST}`, left_out: 0 } }, 201);
    return json(route, { data: {} });
  });
  return seen;
}

test.describe('Send an update stays with the business it started in (sales item 303)', () => {
  test('from a client’s Contacts, Send an update opens that client’s composer with the picked list kept', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'picking rows is the table display');
    const seen = await serve(page);
    await page.goto(`/contacts.html?client=${CLIENT}`);
    await page.locator('#pickAll').check();
    await page.locator('#bulkSend').click();
    // the list is saved on the client, and the composer opens inside the client, the hand-off used once
    await expect(page).toHaveURL(new RegExp(`/broadcasts\\.html\\?client=${CLIENT}$`));
    expect(seen).toContain('POST /broadcasts/lists client');
    await expect(page.locator(`[data-seg="list:${LIST}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#updFrom')).toHaveText('An update from Maple Lawn Care.');
    await expect(page.getByText('Your customers')).toHaveCount(0);   // the studio's lists are nowhere
    expect(seen.filter((s) => s.startsWith('GET /broadcasts/segments'))).not.toContain('GET /broadcasts/segments studio');
    await expect(page.locator('#wrongBiz')).toHaveCount(0);
  });

  test('opened with no client from a client’s page: it says these are the studio’s own lists, picks nothing, and offers the client’s', async ({ page }) => {
    await serve(page);
    await page.goto(`/contacts.html?client=${CLIENT}`);
    await expect(page.locator('#listZone')).toContainText('Pat Lee');
    await page.evaluate((l) => { location.href = '/broadcasts.html?list=' + l; }, LIST);   // the old address, which dropped the client
    await expect(page.locator('#wrongBiz')).toContainText('You came here from a client’s page, but this is Bright Studio’s own Send an update, with Bright Studio’s own lists. A list picked inside a client stays with that client.');
    await expect(page.locator('#wrongInto')).toHaveAttribute('href', `/broadcasts.html?client=${CLIENT}&list=${LIST}`);
    await expect(page.locator('[data-seg][aria-pressed="true"]')).toHaveCount(0);   // nothing picked, so nothing can go
    await expect(page.locator('#updFrom')).toHaveText('An update from Bright Studio.');
  });

  test('a list that isn’t this business’s is said plainly, and nobody is picked', async ({ page }) => {
    await serve(page);
    await page.goto(`/broadcasts.html?list=${LIST}`);
    await expect(page.locator('#wrongBiz')).toContainText('The list you picked isn’t one of Bright Studio’s lists, so nobody is picked.');
    await expect(page.locator('#wrongInto')).toHaveCount(0);
    await expect(page.locator('[data-seg][aria-pressed="true"]')).toHaveCount(0);
  });

  test('at studio level the composer names the studio and nothing is flagged', async ({ page }) => {
    await serve(page);
    await page.goto('/broadcasts.html');
    await expect(page.locator('#updFrom')).toHaveText('An update from Bright Studio.');
    await expect(page.locator('#wrongBiz')).toHaveCount(0);
  });
});
