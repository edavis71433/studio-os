import { test, expect, Route, Page } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 519: find and buy a domain, and look after one kept at Name.com, on the Domain &
// email sheet. Shapes are routes/domain_shop.ts's. Until the studio's Name.com account is set up,
// "I need to get one" stays as it was. Fixtures from domain-sheet.spec.ts.
const PRESENCE_API = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/media': { data: [] }, '/settings': { data: {} }, '/health': { data: {} }, '/notes': { data: [] },
  // GET /changes returns an OBJECT (routes/room.ts handleChanges) — renderRecent
  // reads data.changes.length, so an array-shaped fixture throws in the page.
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'e2e-draft-hash' } },
  '/moments': { data: [] },
  // routes newer page code calls on boot / #design — real shapes from the routes:
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: ['accent', 'accent_soft', 'accent_dark', 'soft', 'ink', 'bg', 'radius', 'font_display', 'font_body', 'spacing_scale', 'font_scale'], can_edit_css: false, updated_at: null, updated_by: null } },
  '/schedule': { data: { scheduled: [] } },
  '/content-library': { data: [] },
};
const ctx = (features: string[]) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: features.includes('business_moments') ? 'studio_os' : 'cms_only',
  edition_name: features.includes('business_moments') ? 'Studio OS' : 'CMS', edition_features: features,
  is_agency: false, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} });


const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const FOUNDATIONS = (records: unknown[] = []) => ({ data: {
  domain: { name: 'bistro.example', sentence: 'Your address is bistro.example.' },
  dns: { record_count: records.length, records, sentence: records.length ? `${records.length} records answer for bistro.example right now.` : 'Nothing to read yet.' },
  ssl: { state: 'pending', sentence: 'The security certificate is being arranged.' },
  email: { has_mail: false, spf: false, dmarc: false, sentence: 'No email runs on this domain — nothing to protect.' },
  hosting: { managed: true, sentence: 'Hosted here.' },
} });
const BASE = { ...PRESENCE_API, '/portal/context': ctx(ALL_FEATURES), '/foundations': FOUNDATIONS(), '/foundations/plans': { data: [] }, '/launch': { data: { launched: false, sentence: 'Getting there.', items: [] } } };
const NONE = { ...BASE, '/foundations/domain': { data: null }, '/foundations/records': { data: { runs: false, why: 'no_domain', domain: null } } };
const RESULTS = { data: { sandbox: true, results: [
  { domain: 'maple-lawn.com', available: true, premium: false, price_cents: 1799, renewal_cents: 2099, cost_cents: 1299, markup_cents: 500, why: null },
  { domain: 'taken-lawn.com', available: false, premium: false, price_cents: null, renewal_cents: null, why: 'Taken.' },
] } };
async function shop(page: Page, setUp: boolean) {
  const sent: Array<{ method: string; path: string; body: unknown }> = [];
  await pinClock(page);
  await installApp(page, { api: { ...NONE, '/domains/shop/price': { data: { markup_cents: 500, set_up: setUp, sandbox: true } }, '/domains/shop/mine': { data: { registered: false, set_up: setUp } } } });
  await page.route(/\/functions\/v1\/presence\/domains\/shop(\?|\/buy$|\/transfer$|\/price$)/, (route: Route) => {
    const r = route.request(), u = new URL(r.url()), path = u.pathname.replace(/^.*\/presence/, '');
    if (r.method() === 'GET' && path === '/domains/shop') return route.fulfill(json(RESULTS));
    if (r.method() === 'GET') return route.fallback();
    sent.push({ method: r.method(), path, body: r.postDataJSON() });
    if (path === '/domains/shop/buy') return route.fulfill(json({ data: { domain: 'maple-lawn.com', bought: true, years: 1, connected: { ok: true } } }));
    if (path === '/domains/shop/transfer') return route.fulfill(json({ data: { ok: true, domain: 'old-bakery.com', status: 'pending', words: 'Waiting for the company it is leaving to let it go. That takes up to 5 days.' } }));
    return route.fulfill(json({ data: { markup_cents: 700 } }));
  });
  await page.goto('/presence.html#domain');
  await settled(page);   // the sheet draws itself again as its reads come in; press on the last drawing
  await page.getByRole('button', { name: 'I need to get one' }).click();
  return sent;
}

test.describe('find and buy a domain (builder item 519)', () => {
  test('until the studio’s Name.com account is set up, “I need to get one” stays as it was', async ({ page }) => {
    await shop(page, false);
    await expect(page.getByText('Type a name you’d like and we’ll check whether it’s free.')).toBeVisible();
    await expect(page.locator('[data-shop]')).toHaveCount(0);
    await settled(page);
  });

  test('search shows the price a year with the studio’s on top, and buying asks for the owner, then buys and connects', async ({ page }) => {
    const sent = await shop(page, true);
    const panel = page.locator('[data-shop="on"]');
    await expect(panel).toContainText('Find a name, see its price a year, and buy it here.');
    await expect(panel).toContainText('This is Name.com’s sandbox: nothing is really bought or charged.');
    await panel.getByLabel('A name you’d like').fill('maple-lawn');
    await panel.getByRole('button', { name: 'Look' }).click();
    const row = panel.locator('[data-shop-name="maple-lawn.com"]');
    await expect(row).toContainText('$17.99 a year, then $20.99 a year. Name.com’s price is $12.99.');
    await expect(panel.locator('[data-shop-name="taken-lawn.com"]')).toContainText('Taken.');
    await expect(panel.getByLabel('Your price on top, dollars a year')).toHaveValue('5');
    await row.getByRole('button', { name: 'Buy maple-lawn.com' }).click();
    await expect(panel).toContainText('Buy maple-lawn.com for $17.99 a year, then $20.99 a year. It is registered to the business below and renews by itself each year.');
    await expect(panel.locator('[data-shop-total]')).toHaveText('Today: $17.99 for 1 year.');
    await panel.getByLabel('Years').selectOption('3');
    await expect(panel.locator('[data-shop-total]')).toHaveText('Today: $53.97 for 3 years.');
    await panel.getByLabel('Years').selectOption('1');
    await expect(panel.getByLabel('Business name')).toHaveValue('Marlow’s Kitchen');
    for (const [label, value] of [['First name', 'Pat'], ['Last name', 'Lee'], ['Street address', '12 Example Street'], ['Town or city', 'Testville'], ['State', 'CA'], ['ZIP code', '90001'], ['Email', 'pat@maple.example'], ['Phone', '555 123 4567']]) await panel.getByLabel(label, { exact: true }).fill(value);
    await panel.getByRole('button', { name: 'Buy maple-lawn.com' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ method: 'POST', path: '/domains/shop/buy', body: { domain: 'maple-lawn.com', years: 1, privacy: true, expect_cents: 1799, connect: true,
      owner: { country: 'US', firstName: 'Pat', lastName: 'Lee', companyName: 'Marlow’s Kitchen', address1: '12 Example Street', city: 'Testville', state: 'CA', zip: '90001', email: 'pat@maple.example', phone: '555 123 4567' } } });
    await expect(page.locator('.dds-toast', { hasText: 'Bought maple-lawn.com. It’s connected to this site and goes live within an hour.' })).toBeVisible();
    await settled(page);
  });

  // builder item 1064: as every other page writes an amount
  test('a price of $1,000 or more has its comma, for a year and for several', async ({ page }) => {
    await shop(page, true);
    const dear = { data: { sandbox: true, results: [{ ...RESULTS.data.results[0], price_cents: 101299, renewal_cents: 120000 }] } };
    await page.route(/\/functions\/v1\/presence\/domains\/shop(\?|$)/, (route: Route) => route.request().method() === 'GET' ? route.fulfill(json(dear)) : route.fallback());
    const panel = page.locator('[data-shop="on"]');
    await panel.getByLabel('A name you’d like').fill('maple-lawn');
    await panel.getByRole('button', { name: 'Look' }).click();
    const row = panel.locator('[data-shop-name="maple-lawn.com"]');
    await expect(row).toContainText('$1,012.99 a year, then $1,200.00 a year.');
    await row.getByRole('button', { name: 'Buy maple-lawn.com' }).click();
    await expect(panel).toContainText('Buy maple-lawn.com for $1,012.99 a year, then $1,200.00 a year.');
    await panel.getByLabel('Years').selectOption('3');
    await expect(panel.locator('[data-shop-total]')).toHaveText('Today: $3,038.97 for 3 years.');
    await settled(page);
  });

  // builder item 996: "free" and "$" were saved as $0, "5 to 10" as $510, under "Saved. Prices now include it."
  test('the studio’s price on top is read as it was typed, or said beside its box', async ({ page }) => {
    const sent = await shop(page, true);
    const panel = page.locator('[data-shop="on"]'), box = panel.getByLabel('Your price on top, dollars a year'), save = panel.getByRole('button', { name: 'Save your price on top' });
    await panel.getByLabel('A name you’d like').fill('maple-lawn');
    await panel.getByRole('button', { name: 'Look' }).click();
    await expect(box).toHaveValue('5');
    for (const [typed, words] of [['free', 'Write one amount, like 60 or 12.50, or leave it empty for none.'], ['5 to 10', 'Write one amount, like 60 or 12.50, or leave it empty for none.'], ['1,200', 'Write one amount up to $1,000, like 60 or 12.50, or leave it empty for none.']]) {
      await box.fill(typed);
      await save.click();
      await expect(panel.locator('.shop-markup .dds-why')).toHaveText(words);
      await expect(box).toBeFocused();
      expect(sent, typed).toEqual([]);
    }
    for (const [typed, cents] of [['$7.50', 750], ['1,000', 100000], ['', 0]] as const) {
      const n = sent.length;
      await box.fill(typed);
      await expect(panel.locator('.shop-markup .dds-why')).toBeHidden();
      await save.click();
      await expect.poll(() => sent.length, typed).toBe(n + 1);
      expect(sent[n]).toEqual({ method: 'PUT', path: '/domains/shop/price', body: { markup_cents: cents } });
      await expect(box).toHaveValue('5');   // looked up again: what the server says it is
    }
    await settled(page);
  });

  test('a domain at another company moves here with its transfer code', async ({ page }) => {
    const sent = await shop(page, true);
    const move = page.getByRole('form', { name: 'Move a domain here' });
    await move.getByLabel('The domain to move here').fill('old-bakery.com');
    await move.getByLabel('The transfer code from its company').fill('CODE-9');
    await move.getByRole('button', { name: 'Move it here' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ method: 'POST', path: '/domains/shop/transfer', body: { domain: 'old-bakery.com', auth_code: 'CODE-9' } });
    await expect(page.locator('.dds-toast', { hasText: 'Started moving old-bakery.com here.' })).toBeVisible();
    await settled(page);
  });
});

test.describe('a domain kept at Name.com (builder item 519)', () => {
  const LIVE = { data: { custom_domain: 'maple-lawn.com', health: 'ok', message: '', netlify_subdomain: 'bistro.netlify.app', dns: { ok: true, expected_apex_ip: ['75.2.60.5'], expected_cname: 'bistro.netlify.app' }, ssl: { state: 'issued' }, all_ok: true, checklist: [] } };
  const MINE = { data: { registered: true, domain: 'maple-lawn.com', status: 'active', sandbox: false, expires_at: '2027-12-06T12:00:00Z', autorenew: true, privacy: true, locked: true,
    nameservers: ['ns1.name.com', 'ns2.name.com'], renewal_cents: 2099, owner: { firstName: 'Pat', lastName: 'Lee', companyName: 'Maple Lawn Care', email: 'pat@maple.example' },
    forwards: [{ id: 7, host: 'shop', to: 'https://shop.example.com/', kind: 'redirect' }] } };
  test('its card: when it renews and for how much, the switches, the transfer code, and forwarding', async ({ page }) => {
    const sent: Array<{ method: string; path: string; body: unknown }> = [];
    await pinClock(page);
    await installApp(page, { api: { ...BASE, '/foundations/domain': LIVE, '/domains/shop/mine': MINE, '/foundations/records': { data: { runs: false, why: 'not_here', domain: 'maple-lawn.com' } } } });
    await page.route(/\/functions\/v1\/presence\/domains\/shop\/(settings|auth-code|forwarding|renew)$/, (route: Route) => {
      const r = route.request(); const path = new URL(r.url()).pathname.replace(/^.*\/presence/, '');
      sent.push({ method: r.method(), path, body: r.postDataJSON() });
      if (path.endsWith('auth-code')) return route.fulfill(json({ data: { auth_code: 'AUTH-123', words: 'Give this code to the company the domain is moving to. Turn the transfer lock off first.' } }));
      return route.fulfill(json({ data: { ok: true } }));
    });
    await page.goto('/presence.html#domain');
    await settled(page);
    const card = page.locator('[data-kept="maple-lawn.com"]');
    await expect(card).toContainText('maple-lawn.com is kept at Name.com on your studio’s account.');
    await expect(card).toContainText('Renews on December 6, 2027 for $20.99 a year. Registered to Maple Lawn Care.');
    await card.getByLabel('Auto-renew').click();   // one press (uncheck() presses again once the card redraws from the same answer)
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ method: 'POST', path: '/domains/shop/settings', body: { autorenew: false } });
    await card.getByRole('button', { name: 'Move it to another company' }).click();
    await expect(card.locator('.kept-code')).toContainText('Transfer code: AUTH-123. Give this code to the company the domain is moving to. Turn the transfer lock off first.');
    await card.getByRole('button', { name: 'Stop forwarding shop.maple-lawn.com' }).click();
    await expect.poll(() => sent.length).toBe(3);
    expect(sent[2]).toEqual({ method: 'DELETE', path: '/domains/shop/forwarding', body: { id: 7 } });
    await settled(page);
    // round eight (review L13 #2): Renew sends the date it runs out and the price a year the card
    // showed, so a press made from an old card can't renew a second time
    await card.getByRole('button', { name: 'Renew for a year now' }).click();
    await expect.poll(() => sent.length).toBe(4);
    expect(sent[3]).toEqual({ method: 'POST', path: '/domains/shop/renew', body: { years: 1, expect_expires_at: '2027-12-06T12:00:00Z', expect_cents: 2099 } });
    await settled(page);
  });

  const moving = (transfer: { status: string; words: string; over: boolean }) => ({ data: { registered: true, domain: 'old-bakery.com', status: 'transfer_in', sandbox: false, transfer } });
  const LIVE_OLD = { data: { ...LIVE.data, custom_domain: 'old-bakery.com' } };
  test('a move on its way can be stopped', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: { ...BASE, '/foundations/domain': LIVE_OLD, '/domains/shop/mine': moving({ status: 'pending', words: 'Waiting for the company it is leaving to let it go. That takes up to 5 days.', over: false }), '/foundations/records': { data: { runs: false, why: 'not_here', domain: 'old-bakery.com' } } } });
    await page.goto('/presence.html#domain');
    await settled(page);
    const card = page.locator('[data-kept="old-bakery.com"]');
    await expect(card).toContainText('old-bakery.com is moving to Name.com, on your studio’s account.');
    await expect(card).not.toContainText('is kept at Name.com');
    await expect(card).toContainText('Moving here: Waiting for the company it is leaving to let it go. That takes up to 5 days.');
    await expect(card.getByRole('button', { name: 'Stop the move' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Clear it and start again' })).toHaveCount(0);
  });
  test('a move that ended without arriving says what to do, and clearing it is one press', async ({ page }) => {
    const sent: Array<{ method: string; path: string }> = [];
    await pinClock(page);
    await installApp(page, { api: { ...BASE, '/foundations/domain': LIVE_OLD, '/domains/shop/mine': moving({ status: 'rejected', words: 'The company it is leaving said no. Ask them why, then start again.', over: true }), '/foundations/records': { data: { runs: false, why: 'not_here', domain: 'old-bakery.com' } } } });
    await page.route(/\/functions\/v1\/presence\/domains\/shop\/transfer\/cancel$/, (route: Route) => {
      const r = route.request(); sent.push({ method: r.method(), path: new URL(r.url()).pathname.replace(/^.*\/presence/, '') });
      return route.fulfill(json({ data: { ok: true } }));
    });
    await page.goto('/presence.html#domain');
    await settled(page);
    const card = page.locator('[data-kept="old-bakery.com"]');
    await expect(card).toContainText('Moving here: The company it is leaving said no. Ask them why, then start again.');
    await expect(card.getByRole('button', { name: 'Stop the move' })).toHaveCount(0);
    await card.getByRole('button', { name: 'Clear it and start again' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ method: 'POST', path: '/domains/shop/transfer/cancel' });
    await settled(page);
  });
});
