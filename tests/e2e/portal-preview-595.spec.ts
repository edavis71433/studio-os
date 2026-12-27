import { test, expect } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 595 (Dec 6 2026): See a client's portal, per customer.
//  · The picker lists customers with no portal yet (saved, never invited), with Invite on their record.
//  · A client site with no project says so and offers Link to a customer, which links it and then
//    offers See it.
//  · "Last visit 7 days ago", not "Last in 7 days ago".
//  · In a preview opened from the Client portal page, the button says "Back to Client portal".

const S1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', S2 = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', SAVED = 'cccccccc-3333-4333-8333-cccccccccccc';
const CTX_STUDIO = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: true, is_operator: false, sees_full_workspace: true, scope: null, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: [] } };
const OVERVIEW = (linked: boolean) => ({ data: {
  address: 'https://app.example/portal', slug: '', can_edit: true, setup: [],
  counts: { active: 2, joined: 1, waiting: 0, expired: 0, none: 1, recent: 1 },
  clients: [
    { site_id: S1, name: 'Harbor Dental', state: 'joined', invited_at: '2026-11-01T18:00:00Z', seen_at: '2026-11-29T18:00:00Z', linked: true },
    { site_id: S2, name: 'Review Test Shop', state: 'none', invited_at: null, seen_at: null, linked },
  ],
  no_portal: [{ client_id: SAVED, name: 'Saved Customer' }],
} });

test.describe('item 595 — See a client’s portal, per customer', () => {
  test('customers with no portal yet are listed with Invite; a site with no project links, then offers See it', async ({ page }) => {
    await pinClock(page, '2026-12-06T18:00:00Z');
    let linked = false, linkCalls = 0;
    await installApp(page, { api: { '/portal/context': CTX_STUDIO, '/agency/portal/asks': { data: { asks: [], more: false } } } });
    await page.route('**/functions/v1/presence/agency/portal/overview', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OVERVIEW(linked)) }));
    await page.route(`**/functions/v1/presence/agency/portal/sites/${S2}/link`, (r) => { linkCalls++; linked = true; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { site_id: S2, linked: true, project_id: 'p1' } }) }); });
    await page.goto('/client-portal.html');
    await expect(page.locator(`[data-who="${S1}"]`)).toContainText('Last visit 7 days ago');
    await page.getByRole('button', { name: 'See a client’s portal' }).click();
    const pick = page.locator('#pick');
    await expect(pick).toBeVisible();
    const saved = pick.locator(`[data-noportal="${SAVED}"]`);
    await expect(saved).toContainText('Saved Customer');
    await expect(saved).toContainText('No portal yet: it’s made when you invite them');
    await expect(saved.getByRole('link', { name: 'Invite Saved Customer from their record' })).toHaveAttribute('href', `/crm.html?client_id=${SAVED}`);
    await expect(pick.getByText('Not linked to a project yet, so there’s no portal to see')).toBeVisible();
    await pick.getByRole('button', { name: 'Link Review Test Shop to a customer' }).click();
    await expect(page.locator('.dds-toast').last()).toContainText('Review Test Shop is linked. Their portal is ready to see.');
    expect(linkCalls).toBe(1);
    await expect(page.locator('#pick').getByRole('link', { name: 'See Review Test Shop’s portal' })).toHaveAttribute('href', `/client.html?preview=${S2}&back=%2Fclient-portal.html`);
  });

  // builder item 868: a customer waiting in Recently deleted comes back with the link (the server's `restored`), and the page says so
  test('a customer who was in Recently deleted: linking says they are back, by name', async ({ page }) => {
    await pinClock(page, '2026-12-06T18:00:00Z');
    let linked = false;
    await installApp(page, { api: { '/portal/context': CTX_STUDIO, '/agency/portal/asks': { data: { asks: [], more: false } } } });
    await page.route('**/functions/v1/presence/agency/portal/overview', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OVERVIEW(linked)) }));
    await page.route(`**/functions/v1/presence/agency/portal/sites/${S2}/link`, (r) => { linked = true; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { site_id: S2, linked: true, project_id: 'p1', restored: true, name: 'Review & Test Shop' } }) }); });
    await page.goto('/client-portal.html');
    await page.getByRole('button', { name: 'See a client’s portal' }).click();
    await page.locator('#pick').getByRole('button', { name: 'Link Review Test Shop to a customer' }).click();
    await expect(page.locator('.dds-toast').last()).toContainText('Review & Test Shop is back from Recently deleted, and linked. Their portal is ready to see.');
    await expect(page.locator('#pick').getByRole('link', { name: 'See Review Test Shop’s portal' })).toBeVisible();
  });
  test('…and when one of their people couldn’t come back, linking says that too', async ({ page }) => {
    const note = 'One of their people is still in Recently deleted, because somebody else in Contacts has that email now.';
    await installApp(page, { api: { '/portal/context': CTX_STUDIO, '/agency/portal/asks': { data: { asks: [], more: false } } } });
    await page.route('**/functions/v1/presence/agency/portal/overview', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OVERVIEW(false)) }));
    await page.route(`**/functions/v1/presence/agency/portal/sites/${S2}/link`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { site_id: S2, linked: true, project_id: 'p1', restored: true, name: 'Review & Test Shop', people_left: 1, people_note: note } }) }));
    await page.goto('/client-portal.html');
    await page.getByRole('button', { name: 'See a client’s portal' }).click();
    await page.locator('#pick').getByRole('button', { name: 'Link Review Test Shop to a customer' }).click();
    await expect(page.locator('.dds-toast').last()).toContainText(`Review & Test Shop is back from Recently deleted, and linked. Their portal is ready to see. ${note}`);
  });
});
