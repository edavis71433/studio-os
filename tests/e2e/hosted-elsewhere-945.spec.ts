import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 945 (the Dec 22 grades): a website on somebody else's host has one address, and two places to type it. Typed
// on the customer's page, only their search numbers had it. Now both do the same, and both say so: it is checked, its
// domain is watched, and before that runs out the client is emailed too. One that was typed there before that was said
// reminds the studio alone, until somebody presses Remind them too on Domains. What the server does with it is driven in
// tests/presence/one_address_945_test.mjs; this is what the pages say and send. Fake names only.
const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', CID = 'cccccccc-1111-4111-8111-cccccccccccc', NAME = 'Harbor Bakery', DOMAIN = 'harborbakery.example';
const context = (over: Record<string, unknown> = {}) => ({ data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null, ...over } });
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page must not scroll sideways').toBeLessThanOrEqual(1);
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const PANEL = { domain: DOMAIN, site_id: CLIENT, name: NAME, own: false, status: 'expiring', status_words: 'Expires in 12 days', tone: 'warn', days_left: 12, provider: 'GoDaddy.com, LLC', expires_at: '2027-01-03T20:00:00Z', expires_on: '2027-01-03',
  checked_at: '2026-12-22T12:00:00Z', record: 'ok', padlock_until: null, checks: [], padlock_blocked: '', forward_checks: [], dns_host: '', lock: true, warnings: [], registered_at: null, renews: 'unknown', renews_confirmed_at: null, access: null, mail_words: null, hosted: false,
  dns_host_full: 'GoDaddy', where: { registrar: 'GoDaddy.com, LLC', dns_host: 'GoDaddy', records_at: null, renew_at: { company: 'GoDaddy', sign_in: 'https://sso.godaddy.com/', path: 'Renewals & Billing' } },
  forwards: [], mail: null, history: [{ at: '2026-12-22T12:00:00Z', words: '15-day reminder sent to you' }], statuses: [], all_checks: [], records: [], notes: {}, access_companies: [], can_manage: true };
const ONLY = { ...PANEL, studio_only: true };
const openPanel = async (page: Page, panel: unknown) => {
  await pinClock(page, '2026-12-22T20:00:00Z');
  await installApp(page, { api: { '/portal/context': context(), '/agency/domains': { data: { domains: [PANEL], builtin: [] }, partial: false }, [`/agency/domains/${CLIENT}`]: { data: panel } } } as never);
  await page.goto(`/domains.html?domain=${CLIENT}`);                           // as the studio's email links to it
  await expect(page.locator('#dpRegH')).toBeVisible();
  return page.locator('#dpanel');
};

test.describe('945: Domains, for an address that was only on the customer’s record', () => {
  test('its panel says only the studio is reminded, and one press has the client reminded too @layout @touch', async ({ page }) => {
    const panel = await openPanel(page, ONLY), sent: unknown[] = [];
    let answer = json({ error: 'write_failed', message: 'That didn’t save. Try again in a moment.' }, 502);
    await page.route(new RegExp(`/functions/v1/presence/agency/sites/${CLIENT}/address$`), async (r) => { sent.push([r.request().method(), r.request().postDataJSON()]); await r.fulfill(answer); });
    const only = panel.locator('#dpOnly');
    await expect(only).toContainText('Only your studio is reminded before this domain runs out. Its address was saved on the client’s record, so they haven’t been emailed about it.');
    const press = only.getByRole('button', { name: 'Remind them too' });
    await noSideScroll(page);
    // it didn't save: said, and it can be pressed again
    await press.click();
    await expect(panel.locator('#dpMsg')).toHaveText('That didn’t save. Try again in a moment.');
    await expect(press).toBeEnabled();
    await expect(only).toBeVisible();
    // saved: what happens next, and the note is gone
    answer = json({ data: { site_id: CLIENT, domain: DOMAIN, address: `https://${DOMAIN}` } });
    await press.click();
    await expect(panel.locator('#dpMsg')).toHaveText('Saved. They’re reminded too from now on. The one that’s due goes to the email on their record in the next 15 minutes or so.');
    await expect(only).toHaveCount(0);
    await expect(panel.locator('#dpCheck')).toBeFocused();
    expect(sent).toEqual([['POST', { address: DOMAIN }], ['POST', { address: DOMAIN }]]);
    await expect(page.locator('p.how')).toContainText('For a website hosted somewhere else, the domain’s details say when only you are reminded.');
  });

  test('someone who may only look reads it, with nothing to press', async ({ page }) => {
    const panel = await openPanel(page, { ...ONLY, can_manage: false });
    await expect(panel.locator('#dpOnly')).toContainText('Only your studio is reminded');
    await expect(panel.locator('#dpOnly').getByRole('button')).toHaveCount(0);
  });

  test('an address whose client is reminded already says nothing about it', async ({ page }) => {
    const panel = await openPanel(page, PANEL);
    await expect(panel.locator('#dpRenewAt')).toBeVisible();
    await expect(panel.locator('#dpOnly')).toHaveCount(0);
  });
});

test.describe('945: the two places it is typed say what happens', () => {
  const customer = (website: Record<string, unknown>) => ({ data: { client_id: CID, business_name: NAME, person: { name: 'Maya Ortiz', email: 'maya@harborbakery.example', company: NAME }, website, portal: { state: 'none', email: 'maya@harborbakery.example', invited_at: null, seen_at: null },
    offers: { create_website: website.state === 'none', invite: true, invite_again: false, delete: true, can_manage_sites: true } } });
  const NONE = { state: 'none', site_id: null, address: null, live: false, last_published_at: null, in_trash: false };

  test('the customer’s page: checked, watched and both reminded; an address it can’t take says why @layout @touch', async ({ page }) => {
    let now = customer(NONE);
    await installApp(page, { api: {
      '/portal/context': context(), '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } }, '/sales/stages': { data: { chances: {} } },
      '/crm/record': { data: { identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null }, header: { name: NAME, person: 'Maya Ortiz', company: NAME, email: 'maya@harborbakery.example', phone: '', status: 'customer' }, highlights: {},
        sections: { overview: false, messages: true, deal: false, delivery: false, details: false }, default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [] } },
      [`/sales/customers/${CID}`]: (() => now) as never,
    } });
    await page.route(new RegExp(`/functions/v1/presence/sales/customers/${CID}/website$`), async (r) => {
      if (r.request().postDataJSON().address === 'marlow.example') return r.fulfill(json({ error: 'taken_here', message: 'That address is already on another website here.' }, 409));
      now = customer({ ...NONE, state: 'elsewhere', site_id: CLIENT, address: `https://${DOMAIN}` });
      return r.fulfill(json({ data: { site_id: CLIENT, address: DOMAIN } }));
    });
    await page.goto(`/crm.html?client_id=${CID}`);
    await page.getByRole('button', { name: 'Their site lives somewhere else?' }).click();
    const said = page.locator('#csElseMsg');
    await expect(said).toHaveText('We check it every 15 minutes and watch its domain’s renewal date. Before a domain of their own runs out, we email them and you. Nothing is published, and nothing is sent now.');
    await noSideScroll(page);
    await page.locator('#csAddr').fill('marlow.example');
    await page.getByRole('button', { name: 'Watch it' }).click();
    await expect(said).toHaveText('That address is already on another website here.');
    await page.locator('#csAddr').fill(DOMAIN);
    await page.getByRole('button', { name: 'Watch it' }).click();
    await expect(page.locator('#csWebT')).toHaveText('Hosted elsewhere');
    await expect(page.locator('#custsteps')).toContainText(DOMAIN);
  });

  test('its card on Sites says the same of the reminders @layout @touch', async ({ page }) => {
    const card = { site_id: CLIENT, name: NAME, edition: 'monitor', state: 'elsewhere', state_words: 'Hosted elsewhere', address: '', domain: null, domain_registrar: null, domain_expires_at: null,
      plan: { key: 'presence_monitor', words: 'Watch', status: 'active', term: '', renews: { kind: 'none', at: null } }, team: [{ who: 'owner@studio.example', email: 'owner@studio.example', side: 'studio', role: 'Owner', me: true, invited: false }],
      tags: [], published_at: null, updated_at: '2026-10-05T00:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null };
    await installApp(page, { api: { '/portal/context': context(), '/agency/sites': { data: [card], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 } } as never });
    await page.goto('/sites.html');
    await page.locator(`.scard[data-site="${CLIENT}"]`).getByRole('button', { name: 'Add their address' }).click();
    await expect(page.locator('#addrNote')).toContainText('its domain’s renewal date is watched, we check every 15 minutes that it answers with its padlock on, and you hear if it doesn’t. Before a domain of their own runs out, we email them and you.');
    await noSideScroll(page);
  });
});
