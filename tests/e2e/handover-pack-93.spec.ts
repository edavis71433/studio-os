import { test, expect, type Route } from '@playwright/test';
import { installApp, settled, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// Sales item 93: a hand-over pack for a client who leaves. On a customer's record, More
// → Hand-over pack downloads one zip (asked on the customer's own site) or emails the
// owner that it waits in their portal; the portal's Help tab lets the owner download
// it themselves. Drawn in Figma first (page "Sales 94 · 105 · 93 · 120", part 5).
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all', 'export'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const RECORD = { data: {
  identity: { client_id: 'c-juniper', customer_site_id: 'site-juniper', project_id: null, deal_id: null, contact_id: null },
  header: { name: 'Juniper Floral Co.', person: 'Ivy Chen', email: 'ivy@juniper.example', status: 'customer' },
  highlights: {}, sections: { overview: true, details: true }, default_tab: 'details', canonical: { key: 'client', value: 'site-juniper' },
} };
const ZIP = { status: 200, headers: { 'Content-Type': 'application/zip', 'Access-Control-Expose-Headers': 'Content-Disposition', 'Content-Disposition': 'attachment; filename="hand-over-pack-juniper-floral-co-2026-11-12.zip"' }, body: 'PK' };

test.describe('sales item 93 — the hand-over pack', () => {
  test('the record: More → Hand-over pack says what is in it and downloads it on the customer\'s site', async ({ page }) => {
    const asked: Array<{ method: string; path: string; scope: string | null }> = [];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [] } } } });
    await page.route(/\/functions\/v1\/presence\/handover\/(pack|notify)$/, (route: Route) => {
      const r = route.request(); const path = new URL(r.url()).pathname.replace(/^.*\/presence/, '');
      asked.push({ method: r.method(), path, scope: r.headers()['x-dds-scope-site'] || null });
      return path === '/handover/pack' ? route.fulfill(ZIP) : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { sent: true, to: 'ivy@juniper.example' } }) });
    });
    await page.goto('/crm.html?client=site-juniper');
    await page.locator('#act-more').click();
    await page.locator('#act-handover').click();
    const dlg = page.getByRole('dialog', { name: 'Hand-over pack for Juniper Floral Co.' });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('listitem')).toHaveCount(6);
    await expect(dlg).toContainText('Making it changes nothing');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    const dl = page.waitForEvent('download');
    await dlg.getByRole('button', { name: 'Download the pack' }).click();
    expect((await dl).suggestedFilename()).toBe('hand-over-pack-juniper-floral-co-2026-11-12.zip');
    await expect(dlg).toBeHidden();
    // asked on the customer's own site, never the studio's
    expect(asked).toEqual([{ method: 'GET', path: '/handover/pack', scope: 'site-juniper' }]);
  });

  test('the record: Email them a link asks the server once, on the customer\'s site, and says who it went to', async ({ page }) => {
    const asked: Array<{ method: string; scope: string | null }> = [];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [] } } } });
    await page.route(/\/functions\/v1\/presence\/handover\/notify$/, (route: Route) => {
      asked.push({ method: route.request().method(), scope: route.request().headers()['x-dds-scope-site'] || null });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { sent: true, to: 'ivy@juniper.example' } }) });
    });
    await page.goto('/crm.html?client=site-juniper');
    await page.locator('#act-more').click();
    await page.locator('#act-handover').click();
    await page.getByRole('dialog', { name: 'Hand-over pack for Juniper Floral Co.' }).getByRole('button', { name: 'Email them a link' }).click();
    await expect(page.getByText('Sent to ivy@juniper.example. They download it from Account in their portal.')).toBeVisible();
    expect(asked).toEqual([{ method: 'POST', scope: 'site-juniper' }]);
  });

  test('the record: a pack that couldn\'t be made says why and stays open', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [] } } } });
    await page.route(/\/functions\/v1\/presence\/handover\/pack$/, (route: Route) => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed', message: 'We couldn’t gather everything for the pack just now, so nothing was downloaded. Try again in a moment.' }) }));
    await page.goto('/crm.html?client=site-juniper');
    await page.locator('#act-more').click();
    await page.locator('#act-handover').click();
    const dlg = page.getByRole('dialog', { name: 'Hand-over pack for Juniper Floral Co.' });
    await dlg.getByRole('button', { name: 'Download the pack' }).click();
    await expect(dlg.getByRole('alert')).toHaveText('We couldn’t gather everything for the pack just now, so nothing was downloaded. Try again in a moment.');
    await expect(dlg.getByRole('button', { name: 'Download the pack' })).toBeEnabled();
  });

  // its box is a file of its own (handover-pack.js), so the page stays light: nobody waits for it, and nobody is left on nothing
  test('the record: the box is fetched as More opens, by the keyboard too, and gives the keyboard back to More', async ({ page }) => {
    const fetched: string[] = [];
    page.on('request', (r) => { if (/handover-pack\.js/.test(r.url())) fetched.push(r.url()); });
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [] } } } });
    await page.goto('/crm.html?client=site-juniper');
    const more = page.locator('#act-more'), dlg = page.getByRole('dialog', { name: 'Hand-over pack for Juniper Floral Co.' });
    await expect(more).toBeVisible();
    await settled(page);
    expect(fetched).toEqual([]);
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#act-handover')).toBeVisible();
    await expect.poll(() => fetched.length).toBe(1);
    await page.locator('#act-handover').focus();
    await page.keyboard.press('Enter');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('heading', { name: 'Hand-over pack for Juniper Floral Co.' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await expect(more).toBeFocused();
    // a second time it is there already
    await page.keyboard.press('Enter');
    await page.locator('#act-handover').focus();
    await page.keyboard.press('Enter');
    await expect(dlg).toBeVisible();
    expect(fetched).toHaveLength(1);
  });

  for (const [why, answer] of [['the connection drops', (route: Route) => route.abort()], ['another page comes in its place', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Sign in to the Wi-Fi</title>' })]] as Array<[string, (r: Route) => Promise<void>]>) {
    test(`the record: when the box’s file doesn’t come (${why}), a press says so, and the next one opens it`, async ({ page }) => {
      let lost = true;
      await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [] } } } });
      await page.route(/handover-pack\.js/, (route: Route) => (lost ? answer(route) : route.fallback()));
      await page.goto('/crm.html?client=site-juniper');
      const dlg = page.getByRole('dialog', { name: 'Hand-over pack for Juniper Floral Co.' });
      await page.locator('#act-more').click();
      await page.locator('#act-handover').click();
      await expect(page.getByText('The hand-over pack couldn’t open just now. Check your connection and try again.')).toBeVisible();
      await expect(dlg).toHaveCount(0);
      await expect(page.locator('#act-more')).toBeEnabled();
      lost = false;
      await page.locator('#act-more').click();
      await page.locator('#act-handover').click();
      await expect(dlg).toBeVisible();
      await expect(dlg.getByRole('listitem')).toHaveCount(6);
    });
  }

  // the pack holds no website for a customer whose own is with another host, or who has none: it is never offered as one
  for (const [state, says] of [['elsewhere', 'Making it changes nothing. Their website is with its own host, so its pages aren’t in it.'], ['workspace', 'Making it changes nothing.'], ['ours', 'Making it changes nothing: their site stays live until you pause it.']] as const) {
    test(`the record: what the dialog says is in the pack, for a website that is "${state}"`, async ({ page }) => {
      const site = { state, live: state === 'ours', site_id: 'site-juniper', address: state === 'elsewhere' ? 'https://juniper.example' : null, in_trash: false };
      await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [] } },
        '/sales/customers/c-juniper': { data: { client_id: 'c-juniper', business_name: 'Juniper Floral Co.', website: site, portal: { state: 'none' }, offers: {}, next_job: null } } } });
      await page.goto('/crm.html?client=site-juniper');
      await expect(page.locator('#custsteps')).toContainText(state === 'elsewhere' ? 'Hosted elsewhere' : 'Their website');
      await page.locator('#act-more').click();
      await page.locator('#act-handover').click();
      const dlg = page.getByRole('dialog', { name: 'Hand-over pack for Juniper Floral Co.' });
      await expect(dlg.locator('.hosub')).toHaveText(`Everything they need if they move on, in one download. ${says}`);
      await expect(dlg.getByRole('listitem')).toHaveCount(state === 'ours' ? 6 : 5);
      await expect(dlg.getByText('Their website, ready to host anywhere')).toHaveCount(state === 'ours' ? 1 : 0);
    });
  }

  // whether we host their website comes with a read of its own: until it is there, or when it failed, nothing is promised about one
  test('the record: with the customer not read yet, the dialog promises no website, and says so once it is known', async ({ page }) => {
    let answer: () => void = () => {}; const known = new Promise<void>((ok) => { answer = ok; });
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [] } } } });
    await page.route(/\/functions\/v1\/presence\/sales\/customers\/c-juniper$/, async (route: Route) => {
      await known;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { client_id: 'c-juniper', business_name: 'Juniper Floral Co.', website: { state: 'elsewhere', live: false, site_id: 'site-juniper', address: 'https://juniper.example', in_trash: false }, portal: { state: 'none' }, offers: {}, next_job: null } }) });
    });
    await page.goto('/crm.html?client=site-juniper');
    await page.locator('#act-more').click();
    await page.locator('#act-handover').click();
    const dlg = page.getByRole('dialog', { name: 'Hand-over pack for Juniper Floral Co.' });
    await expect(dlg.locator('.hosub')).toHaveText('Everything they need if they move on, in one download. Making it changes nothing.');
    await expect(dlg.getByText('Their website, ready to host anywhere')).toHaveCount(0);
    await expect(dlg.getByText('Their website, if we host it')).toBeVisible();
    await page.keyboard.press('Escape');
    answer();
    await expect(page.locator('#custsteps')).toContainText('Hosted elsewhere');
    await page.locator('#act-more').click();
    await page.locator('#act-handover').click();
    await expect(dlg.locator('.hosub')).toContainText('Their website is with its own host, so its pages aren’t in it.');
    await expect(dlg.getByText(/^Their website, /)).toHaveCount(0);
  });

  for (const edition of ['presence', 'monitor']) test(`the portal: Help lets the owner download their hand-over pack (${edition === 'monitor' ? 'their website is with its own host' : 'their website is ours'})`, async ({ page }) => {
    const PID = '11111111-1111-4111-8111-111111111111';
    const CTX = { data: { site_role: 'business_owner', edition, edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
      is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false }, client_first_name: 'Ivy' } };
    await installApp(page, { api: {
      '/portal/context': CTX, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
      '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
      [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [] } },
      '/client/billing': { data: { invoices: [] } }, '/client/faq': { data: { html: '', faq: { items: [] } } }, '/client/kit': { data: null }, '/client/support': { data: [] },
    } });
    await page.route(/\/functions\/v1\/presence\/handover\/pack$/, (route: Route) => route.fulfill(ZIP));
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="account"]').click();   // builder 803: the pack is on Account
    const card = page.locator('#packCard');
    await expect(card.getByRole('heading', { name: 'Take everything with you' })).toBeVisible();
    await expect(card).toContainText(edition === 'monitor' ? 'One download with your photos and files, what’s on file about your domain, your customers’ enquiries,' : 'One download with your website as plain files, your photos and files, your domain and its records,');
    const dl = page.waitForEvent('download');
    await card.getByRole('button', { name: 'Download your hand-over pack' }).click();
    expect((await dl).suggestedFilename()).toBe('hand-over-pack-juniper-floral-co-2026-11-12.zip');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});
