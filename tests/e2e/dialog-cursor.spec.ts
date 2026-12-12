import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// A dialog puts the cursor in its first box once, as it opens (test-reliability, Dec 6 2026).
// New deal, New contact and their Save & New moved the cursor to the first box 20 ms later,
// on a timer. Someone already in a later box by then lost their place, and what they typed
// next went into the first box. On a busy phone the timer comes later still. It was also
// the browser suite's biggest flake: a test filling Name or Phone right after opening had
// its words land in Title (deals-nov29, sales-routes-212, sales-fixes-nov22, pipeline-fixes,
// contact-fields-89: 41 flaky runs on GitHub from Dec 3 to Dec 6). Every name is made up.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const PIPE = {
  '/sales/deals': { data: [] },
  '/sales/summary': { data: { total: 0, open: { count: 0, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [] } },
  '/sales/contacts': { data: [] },
  '/sales/templates': { data: [] }, '/sales/services': { data: [] },
  '/sales/receivables': { data: { items: [], total_cents: 0 } },
  '/identity': { data: { business_name: 'Example Studio' } },
};

/** Opens the dialog the way a click does, and at that same moment the person is in a later box.
 *  Returns where the cursor was as it opened, and where it is a little later. */
async function openThenMove(page: Page, opener: string, later: string) {
  return page.evaluate(async ({ opener, later }) => {
    (document.querySelector(opener) as HTMLElement).click();
    const first = document.activeElement && document.activeElement.id;
    (document.getElementById(later) as HTMLElement).focus();
    await new Promise((r) => setTimeout(r, 150));
    return { first, later: document.activeElement && document.activeElement.id };
  }, { opener, later });
}
/** Presses Save & New, and the moment the "ready for the next one" note shows, the person goes
 *  on to a later box. Returns where the cursor was then, and where it is a little later. */
async function saveNewThenMove(page: Page, button: string, later: string) {
  return page.evaluate(async ({ button, later }) => {
    const noted = new Promise<void>((resolve) => {
      new MutationObserver((_, mo) => { if (document.querySelector('.dds-toast')) { mo.disconnect(); resolve(); } }).observe(document.body, { childList: true, subtree: true });
    });
    (document.getElementById(button) as HTMLButtonElement).click();
    await noted;
    const first = document.activeElement && document.activeElement.id;
    (document.getElementById(later) as HTMLElement).focus();
    await new Promise((r) => setTimeout(r, 150));
    return { first, later: document.activeElement && document.activeElement.id };
  }, { button, later });
}

test.describe('a dialog puts the cursor in its first box once', () => {
  test('New deal: in Title as it opens, and it stays in Phone once the person is there', async ({ page }) => {
    await installApp(page, { api: PIPE });
    const deals: unknown[] = [];
    await page.route(/\/functions\/v1\/presence\/sales\/deals(\?.*)?$/, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      deals.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'dddddddd-1111-4111-8111-dddddddddddd' } }) });
    });
    await page.goto('/pipeline.html');
    await expect(page.locator('#newDeal')).toBeVisible();
    expect(await openThenMove(page, '#newDeal', 'f-phone')).toEqual({ first: 'f-title', later: 'f-phone' });

    // Save & New clears the form and puts the cursor in Title for the next deal, once
    await page.locator('#f-title').fill('Kitchen remodel');
    expect(await saveNewThenMove(page, 'f-again', 'f-name')).toEqual({ first: 'f-title', later: 'f-name' });
    await expect(page.locator('.dds-toast', { hasText: '“Kitchen remodel” added — ready for the next one.' })).toBeVisible();
    expect(deals).toEqual([{ title: 'Kitchen remodel', contact_id: null }]);
  });

  test('New contact: in Name as it opens, and it stays in Email once the person is there', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX } });
    const posts: unknown[] = [];
    await page.route(/\/functions\/v1\/presence\/sales\/contacts(\?.*)?$/, (route) => {
      const r = route.request();
      if (r.method() === 'POST') { const b = r.postDataJSON(); posts.push(b); return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'new-' + posts.length, ...b } }) }); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [], total: 0, limit: 100, offset: 0 }) });
    });
    await page.goto('/contacts.html');
    await expect(page.locator('#new')).toBeVisible();
    expect(await openThenMove(page, '#new', 'c-email')).toEqual({ first: 'c-name', later: 'c-email' });

    await page.locator('#c-name').fill('Ana Ruiz');
    expect(await saveNewThenMove(page, 'c-again', 'c-email')).toEqual({ first: 'c-name', later: 'c-email' });
    await expect(page.getByText('Ana Ruiz added — ready for the next one.')).toBeVisible();
    expect(posts).toHaveLength(1);
  });
});
