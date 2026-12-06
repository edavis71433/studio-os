import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, OWNER_SESSION, STUDIO_NAV } from './helpers/app';
import { AGENCY_API } from './tap-targets-98.fixtures';
import { RECORD_98, RECORD_98_CLIENT } from './tap-targets-98.phone-tablet-walk';

// ── Builder items 612 and 613, from the phone pass of Nov 30 (P06, P13, P14) ──
// 612 tips got in the way: on the customer record the tip about private notes sat over the More menu,
//     the reply box and Send, fixed above the tab bar; and the six-step welcome tour started again on
//     each new phone or browser, because whether it was seen was kept in the browser alone. A tip now
//     steps aside while a menu is open, sits in the page on a phone, and "seen" is kept on the account
//     (the sign-in's user_metadata.dds_seen) as well as in the browser.
// 613 on a phone the bell's panel ran down over the tab bar and covered all of it but Home.

const phone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 760;

// The sign-in library's stand-in, with the account notes a real sign-in carries and updateUser, which
// records what it was asked to keep (window.__e2eUpdates). Served after installApp's own, so it wins.
const STUB = `
window.__e2eUpdates = [];
window.supabase = { createClient: function () { return { auth: {
  getSession: async function () { return { data: { session: window.__E2E_SESSION || null } }; },
  getUser: async function () { return { data: { user: (window.__E2E_SESSION || {}).user || null } }; },
  onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
  signOut: async function () { window.__E2E_SESSION = null; return { error: null }; },
  updateUser: async function (attrs) { window.__e2eUpdates.push(JSON.parse(JSON.stringify(attrs))); var u = (window.__E2E_SESSION || {}).user || {}; u.user_metadata = Object.assign({}, u.user_metadata || {}, (attrs && attrs.data) || {}); return { data: { user: u }, error: null }; },
} }; } };`;
async function signedInWith(page: Page, api: Record<string, unknown>, seen: string[] | null) {
  const user = { ...OWNER_SESSION.user, user_metadata: seen ? { dds_seen: seen } : {} };
  await installApp(page, { api: api as never, session: { ...OWNER_SESSION, user } });
  await page.route(/\/vendor\/supabase-js/, (route: Route) => route.fulfill({ contentType: 'application/javascript', body: STUB }));
  // a new phone: this browser has seen nothing (installApp marks the tour seen for every test)
  await page.addInitScript(() => { try { for (const k of Object.keys(localStorage)) if (k.startsWith('dds-toured:') || k === 'dds-hints') localStorage.removeItem(k); } catch { /* */ } });
}
const updates = (page: Page) => page.evaluate(() => (window as unknown as { __e2eUpdates: Array<{ data?: { dds_seen?: string[] } }> }).__e2eUpdates);

test.describe('612: @layout tips and the tour', () => {
  test('the welcome tour finished on another phone or browser doesn’t start again here', async ({ page }) => {
    await signedInWith(page, AGENCY_API, ['tour:business_owner']);
    await page.goto('/agency.html');
    await expect(page.locator('header.dds-ph')).toBeVisible();
    await page.waitForTimeout(1500);   // the tour comes 0.6s after the page knows who is signed in
    await expect(page.locator('.dds-tour-card')).toHaveCount(0);
  });

  test('skipping the tour here keeps it seen on the account, with what this browser had seen', async ({ page }) => {
    await signedInWith(page, AGENCY_API, null);
    await page.goto('/agency.html');
    const card = page.locator('.dds-tour-card');
    await expect(card).toBeVisible();   // a browser and an account that have seen nothing get the tour
    await card.getByRole('button', { name: 'Skip the tour' }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(async () => (await updates(page)).some((u) => (u.data?.dds_seen || []).includes('tour:business_owner'))).toBe(true);
    // the next visit on another phone: the account says seen
    const kept = (await updates(page)).pop()!.data!.dds_seen!;
    await page.context().clearCookies();
    await signedInWith(page, AGENCY_API, kept);
    await page.goto('/agency.html');
    await expect(page.locator('header.dds-ph')).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.locator('.dds-tour-card')).toHaveCount(0);
  });

  test('a tip seen on another phone or browser stays away here; one never seen comes up', async ({ page }) => {
    await signedInWith(page, RECORD_98, ['tour:business_owner', 'hint:crm-notes']);
    await page.goto(`/crm.html?client=${RECORD_98_CLIENT}`);
    await expect(page.locator('#act-invoice')).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.locator('.dds-hint.show')).toHaveCount(0);
    await signedInWith(page, RECORD_98, ['tour:business_owner']);
    await page.goto(`/crm.html?client=${RECORD_98_CLIENT}`);
    await expect(page.locator('.dds-hint.show')).toContainText('Notes here stay private');
  });

  test('a tip steps aside while a menu is open, and on a phone it sits in the page, not over the foot', async ({ page }) => {
    await signedInWith(page, RECORD_98, ['tour:business_owner']);
    await page.goto(`/crm.html?client=${RECORD_98_CLIENT}`);
    const tip = page.locator('.dds-hint.show');
    await expect(tip).toContainText('Notes here stay private');
    if (phone(page)) {
      expect(await tip.evaluate((el) => getComputedStyle(el).position)).toBe('static');
      const below = await tip.evaluate((el) => { const m = document.getElementById('main')!; return el.getBoundingClientRect().bottom <= m.getBoundingClientRect().top + 1; });
      expect(below).toBe(true);   // at the top of the record, above its content
    }
    await page.locator('#act-more').click();
    await expect(page.locator('#act-more')).toHaveAttribute('aria-expanded', 'true');
    await expect(tip).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('#act-more')).toHaveAttribute('aria-expanded', 'false');
    await expect(tip).toBeVisible();
  });

  test('on a computer, the sidebar’s open section is no menu: the tip still shows beside it', async ({ page }) => {
    test.skip(phone(page), 'the sidebar is a wider screen’s');
    const nav = (STUDIO_NAV as Array<{ key: string; items: Array<Record<string, unknown>> }>).map((s) => s.key === 'customers' ? { ...s, items: s.items.map((i) => ({ ...i, hidden: false })) } : s);
    const ctx = (RECORD_98 as Record<string, { data: Record<string, unknown> }>)['/portal/context'];
    await signedInWith(page, { ...RECORD_98, '/portal/context': { data: { ...(ctx ? ctx.data : {}), nav } } }, ['tour:business_owner']);
    await page.goto(`/crm.html?client=${RECORD_98_CLIENT}`);
    await expect(page.locator('.dds-nav .sec.open > .it[aria-expanded="true"]')).toHaveCount(1);   // the section you are in starts open
    await expect(page.locator('.dds-hint.show')).toBeVisible();
  });
});

test.describe('613: the bell on a phone', () => {
  test('the bell’s panel ends above the tab bar, and scrolls within its room', async ({ page }) => {
    test.skip(!phone(page), 'a phone: the tab bar is a phone’s');
    const needs = AGENCY_API['/agency/needs-you'] as { data: { rows: Array<Record<string, unknown>> } & Record<string, unknown> };
    const many = Array.from({ length: 24 }, (_, i) => ({ ...needs.data.rows[i % needs.data.rows.length], key: `enquiry:e${i}`, kind: 'enquiry', name: `Made-up business ${i + 1}`, what: `new enquiry from person ${i + 1}` }));
    await installApp(page, { api: { ...AGENCY_API, '/agency/needs-you': { data: { ...needs.data, rows: many, total: many.length } } } as never });
    await page.goto('/agency.html');
    await expect(page.locator('#dds-mbar')).toBeVisible();
    await page.locator('#dds-bell').click();
    const pop = page.locator('.dds-bell-pop.open');
    await expect(pop.locator('.row').nth(5)).toBeVisible();
    const m = await pop.evaluate((el) => ({ foot: el.getBoundingClientRect().bottom, bar: document.getElementById('dds-mbar')!.getBoundingClientRect().top, scrolls: el.scrollHeight > el.clientHeight + 1 }));
    expect(m.foot).toBeLessThanOrEqual(m.bar);
    expect(m.scrolls).toBe(true);
    // Home, the + and every tab can still be pressed while it is open
    const tabs = await page.locator('#dds-mbar a, #dds-mbar button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && e.contains(hit); }));
    expect(tabs.length).toBeGreaterThan(2);
    expect(tabs.every(Boolean)).toBe(true);
  });
});
