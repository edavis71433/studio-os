import { test, expect, type Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 361: the real clients' sites stay on their own platforms, and their Sites cards
// read "Hosted elsewhere · No address yet" beside a Health score of 76. The card now takes the
// address itself (POST /agency/sites/:id/address), and shows no numbers until there is something
// to measure. Fixtures follow buildSites() in agency/sites.ts, as studio-sites.spec.ts does.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-06T18:00:00Z'); });
const site = (over: Record<string, unknown>) => ({
  site_id: '', name: '', edition: 'monitor', state: 'elsewhere', state_words: 'Hosted elsewhere', address: '', domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence_monitor', words: 'Watch', status: 'active', term: '', renews: { kind: 'none', at: null } },
  team: [{ who: 'owner@studio.example', email: 'owner@studio.example', side: 'studio', role: 'Owner', me: true, invited: false }],
  tags: [], published_at: null, updated_at: '2026-10-05T00:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null,
  ...over,
});
const PINE = site({ site_id: 's1', name: 'Pine & Pour' });
const NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: NAV, plan_key: 'agency', upsell: null } };
const NUMBERS = { data: { s1: { visitors: null, visitors_why: 'no_counter', search: null, search_why: 'not_connected', health: { score: 76, prior: null, to_look_at: 4, day: '2026-12-06', prior_day: null }, health_why: null } },
  month: '2026-11', prior_month: '2026-10', month_label: 'November', prior_label: 'October', partial: false, visits_label: 'last 30 days', visits_prior_label: 'the 30 days before', visits_days: 30, drops: {} };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

test('361: a site on its own host takes its address from its card, and shows no numbers until then', async ({ page }) => {
  const sent: unknown[] = [];
  let rows = [PINE];
  await installApp(page, { api: {
    '/portal/context': ctx,
    '/agency/sites': (() => ({ data: rows, partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 })) as never,
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
    '/agency/site-numbers': NUMBERS as never,
  } });
  await page.route(/\/functions\/v1\/presence\/agency\/sites\/s1\/address$/, async (route: Route) => {
    const body = route.request().postDataJSON(); sent.push(body);
    if (body.address === 'nope') return route.fulfill(json({ error: 'bad_address', message: 'Type their website’s address, like pineandpour.com.' }, 400));
    rows = [{ ...PINE, address: 'https://pineandpour.example', domain: 'pineandpour.example' }];
    return route.fulfill(json({ data: { site_id: 's1', domain: 'pineandpour.example', address: 'https://pineandpour.example' } }));
  });
  await page.goto('/sites.html');
  const card = page.locator('.scard[data-site="s1"]');
  await expect(card.locator('.saddr')).toContainText('No address yet');
  await settled(page);
  await expect(card.locator('[data-nums="s1"]')).toBeHidden();   // no Health 76 beside "No address yet"
  await card.getByRole('button', { name: 'Add their address' }).click();
  const dlg = page.locator('#addrDlg');
  await expect(dlg.locator('#addrHead')).toHaveText('Pine & Pour’s website address');
  await dlg.locator('#addrIn').fill('nope');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg.locator('#addrErr')).toHaveText('Type their website’s address, like pineandpour.com.');
  await dlg.locator('#addrIn').fill('pineandpour.example');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('.dds-toast')).toContainText('Saved. pineandpour.example is watched from now on.');
  await expect(card.locator('.saddr a')).toHaveText('pineandpour.example');
  await expect(card.getByRole('button', { name: 'Add their address' })).toHaveCount(0);
  await expect(card.locator('[data-nums="s1"]')).toBeVisible();   // something to measure now
  expect(sent).toEqual([{ address: 'nope' }, { address: 'pineandpour.example' }]);
});

// builder item 649, live Dec 7: once saved, the address couldn't be changed or taken off
test('649: a saved address can be changed or removed from its card', async ({ page }) => {
  const sent: Array<{ method: string; body: unknown }> = [];
  let rows = [{ ...PINE, address: 'https://pineandpour.example', domain: 'pineandpour.example' }];
  await installApp(page, { api: {
    '/portal/context': ctx,
    '/agency/sites': (() => ({ data: rows, partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 })) as never,
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
    '/agency/site-numbers': NUMBERS as never,
  } });
  await page.route(/\/functions\/v1\/presence\/agency\/sites\/s1\/address$/, async (route: Route) => {
    const method = route.request().method();
    if (method === 'DELETE') { sent.push({ method, body: null }); rows = [PINE]; return route.fulfill(json({ data: { site_id: 's1', domain: null, address: null, removed: 'maple-and-oak.example' } })); }
    const body = route.request().postDataJSON(); sent.push({ method, body });
    rows = [{ ...PINE, address: `https://${body.address}`, domain: body.address }];
    return route.fulfill(json({ data: { site_id: 's1', domain: body.address, address: `https://${body.address}` } }));
  });
  await page.goto('/sites.html');
  const card = page.locator('.scard[data-site="s1"]');
  await expect(card.locator('.saddr a')).toHaveText('pineandpour.example');
  // Change: the saved address is in the box
  await card.getByRole('button', { name: 'Change their address' }).click();
  const dlg = page.locator('#addrDlg');
  await expect(dlg.locator('#addrIn')).toHaveValue('pineandpour.example');
  // its three buttons fit the box, a phone's too
  const box = await dlg.boundingBox(), rmBox = await dlg.getByRole('button', { name: 'Remove the address' }).boundingBox(), go = await dlg.getByRole('button', { name: 'Save' }).boundingBox();
  expect(box && rmBox && go && rmBox.x >= box.x && go.x + go.width <= box.x + box.width + 1).toBe(true);
  expect(await dlg.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
  await dlg.locator('#addrIn').fill('maple-and-oak.example');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg).toBeHidden();
  await expect(card.locator('.saddr a')).toHaveText('maple-and-oak.example');
  // Remove: back to "No address yet", with Add their address
  await card.getByRole('button', { name: 'Change their address' }).click();
  await expect(dlg.locator('#addrIn')).toHaveValue('maple-and-oak.example');
  await dlg.getByRole('button', { name: 'Remove the address' }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByText('Removed. maple-and-oak.example isn’t watched any more.')).toBeVisible();
  await expect(card.locator('.saddr')).toContainText('No address yet');
  await expect(card.getByRole('button', { name: 'Add their address' })).toBeFocused();
  // adding afresh: an empty box, and nothing to remove
  await card.getByRole('button', { name: 'Add their address' }).click();
  await expect(dlg.locator('#addrIn')).toHaveValue('');
  await expect(dlg.getByRole('button', { name: 'Remove the address' })).toBeHidden();
  expect(sent).toEqual([{ method: 'POST', body: { address: 'maple-and-oak.example' } }, { method: 'DELETE', body: null }]);
});

// builder item 867 (night checks, Dec 21): "Change" beside a watched address was the browser's own grey button, and Health
// asked for an address the card already showed to be saved there. The buttons are the page's quiet ones, and the box
// says what Save adds for an address that came with the customer and isn't on the daily renewal watch yet.
test('867: the address buttons look like the page’s own, and the box says what Save adds', async ({ page }, info) => {
  const phone = info.project.name === 'mobile';
  let rows = [{ ...PINE, address: 'https://pineandpour.example', recorded: true }, site({ site_id: 's2', name: 'Cedar Dental' }), site({ site_id: 's3', name: 'Oak Yards', address: 'https://oak-yards.example', domain: 'oak-yards.example', recorded: true })];
  await installApp(page, { api: {
    '/portal/context': ctx,
    '/agency/sites': (() => ({ data: rows, partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 })) as never,
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
    '/agency/site-numbers': NUMBERS as never,
  } });
  await page.goto('/sites.html');
  const change = page.locator('.scard[data-site="s1"]').getByRole('button', { name: 'Change their address' }), add = page.locator('.scard[data-site="s2"]').getByRole('button', { name: 'Add their address' });
  await settled(page);
  for (const b of [change, add]) {
    await expect(b).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(b).toHaveCSS('border-top-width', '0px');
    await expect(b).toHaveCSS('cursor', 'pointer');
    expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(phone ? 44 : 32);
  }
  expect(await change.evaluate((b) => getComputedStyle(b).color)).toBe(await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--p)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }));
  // an address that came with the customer: the card shows it, the renewal watch doesn't have it until it is saved here
  const dlg = page.locator('#addrDlg');
  await change.click();
  await expect(dlg.locator('#addrIn')).toHaveValue('pineandpour.example');
  await expect(dlg.locator('#addrNote')).toHaveText('Their website stays where it is. We check every 15 minutes that it answers with its padlock on, and you hear if it doesn’t. Its domain’s renewal date isn’t watched yet: press Save and it will be.');
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  // one already saved here, and one with none, say what they always did
  for (const b of [page.locator('.scard[data-site="s3"]').getByRole('button', { name: 'Change their address' }), add]) {
    await b.click();
    await expect(dlg.locator('#addrNote')).toHaveText('Their website stays where it is. With its address here, its domain’s renewal date is watched, we check every 15 minutes that it answers with its padlock on, and you hear if it doesn’t.');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
  }
});

test('361: in the table, Health says to add their address first', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the desktop table');
  await installApp(page, { api: {
    '/portal/context': ctx,
    '/agency/sites': { data: [PINE], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 },
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
    '/agency/site-numbers': NUMBERS as never,
  } });
  await page.goto('/sites.html');
  await page.locator('#dispTable').click();
  await expect(page.locator('tr[data-row="s1"] td.num').first()).toContainText('Add their address');
});
