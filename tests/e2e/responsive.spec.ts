import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';

// Runs in all three projects (desktop / tablet / mobile). The body must never
// scroll sideways, and the core content must render at every width.

// A roster with the kind of values that actually set a table's minimum width:
// a long company name, a long email, a formatted phone.
const CONTACTS = { data: [
  { id: 'ct-1', name: 'Jordan Ellis', email: 'jordan.ellis@example.com', phone: '(555) 010-2468', company: 'Larkspur Kitchen + Wine Bar', updated_at: new Date(Date.now() - 3 * 86400000).toISOString() },
  { id: 'ct-2', name: 'Marigold Smith', email: 'marigold@smithandcompany.example.com', phone: '(310) 555-0134', company: 'Smith & Co', updated_at: new Date(Date.now() - 9 * 86400000).toISOString() },
] };
const CUSTOMERS = { data: [
  { client_id: 'c-acme', name: 'Acme Bakery', email: 'accounts@acmebakery.example.com', project_id: 'p1', project_name: 'Site refresh', status: 'active', customer_site_id: 'site-acme', open_support: 2, project_count: 1 },
] };

const pinTables = (page: Page) => page.addInitScript(() => {
  try {
    localStorage.setItem('dds-display:contacts', 'table');
    localStorage.setItem('dds-display:customers', 'table');
  } catch { /* storage denied */ }
});

test.describe('Responsive layout', { tag: '@layout' }, () => {
  // ── every page whose .wrap adopted a width tier ────────────────────────────
  // A page that gained width must not have gained a sideways body scroll with
  // it. Eric is on his phone constantly; a horizontal body scroll there is the
  // regression this whole change is most able to cause, so it is asserted for
  // every page touched, in every project (390 / 810 / 1280).
  const TIERED = [
    '/get-started.html', '/sharing.html',           // form
    '/help.html', '/visual-studio.html', '/broadcasts.html',          // focused
    '/connections.html',
    '/today.html', '/crm.html', '/pipeline.html', '/developer.html',  // working
    '/contacts.html', '/customers.html', '/projects.html',            // data
    '/files.html', '/admin-health.html', '/agency.html', '/analytics.html',
  ];
  // the website builder (presence.html) joined the app width on its visual
  // refresh: overview board + the Design canvas, each needing the /site read
  const PRESENCE = {
    '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, custom_domain: 'marlows.example' }, identity: { business_name: 'Marlow’s Kitchen and Wine Bar' }, location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/settings': { data: {} }, '/notes': { data: [] },
    '/health': { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: {
      website: { state: 'live', label: 'Live', detail: 'marlows.example' }, draft: { state: 'changes', label: '2 changes', detail: 'ready to publish' },
      last_publish: { label: 'Sun, Oct 5', detail: 'published by you' }, domain: { label: 'marlows.example', state: 'ok', detail: 'connected' } } } },
    '/changes': { data: { count: 2, first_publish: false, changes: [{ section: 'business', sentence: 'Saturday hours change from 10–4 to 9–5.' }, { section: 'offerings', sentence: '“Download menu (PDF)” joins Mains.', entity_id: 'o1' }], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false, updated_at: null, updated_by: null } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  };
  for (const path of [...TIERED, '/presence.html', '/presence.html#design', '/presence.html#business']) {
    test(`${path} has no horizontal overflow`, async ({ page }) => {
      await pinTables(page);
      await installApp(page, { api: { '/sales/contacts': CONTACTS, '/studio/customers': CUSTOMERS, ...(path.startsWith('/presence') ? PRESENCE : {}) } });
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} scrolls the body sideways`).toBeLessThanOrEqual(1); // sub-pixel rounding tolerance
    });
  }

  test('Today renders its heading and content at this viewport', async ({ page }) => {
    await installApp(page);
    await page.goto('/today.html');
    await expect(page.locator('header h1')).toBeVisible();
    await expect(page.locator('.moment.todo').first()).toBeVisible();
  });
});

// ── the roster tables: the action column is REACHABLE ────────────────────────
// Eric's screenshot: the contacts table scrolling sideways inside a 920px
// column with Delete clipped to "Del". At a normal desktop width the table must
// need no sideways scroll at all, and Delete must be fully inside the visible
// box of its own scroll container.
test.describe('Roster action column', () => {
  test.skip(({ viewport }) => !viewport || viewport.width < 1000, 'desktop widths only');

  for (const [path, action] of [['/contacts.html', 'Delete'], ['/customers.html', 'Their website']] as const) {
    test(`${path} — the table fits and its last action is fully visible`, async ({ page }) => {
      await pinTables(page);
      await installApp(page, { api: { '/sales/contacts': CONTACTS, '/studio/customers': CUSTOMERS } });
      await page.goto(path);
      await page.waitForLoadState('networkidle');

      const scroller = page.locator('.tscroll');
      await expect(scroller).toBeVisible();

      // 1. no sideways scroll inside the container at this width
      const slop = await scroller.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(slop, 'the table still scrolls sideways inside .tscroll').toBeLessThanOrEqual(1);

      // 2. the action is not clipped: its box sits inside the container's box
      const btn = page.locator('tbody tr').first().getByRole('button', { name: action });
      await expect(btn).toBeVisible();
      const fits = await scroller.evaluate((el, sel) => {
        const b = el.querySelector<HTMLElement>(sel)!.getBoundingClientRect();
        const c = el.getBoundingClientRect();
        return b.left >= c.left - 1 && b.right <= c.right + 1;
      }, `tbody tr .rowact${action === 'Delete' ? '.danger' : ''}`);
      expect(fits, `"${action}" is clipped by its scroll container`).toBe(true);
    });
  }

  // sales item 360: the column for what each customer owes took 89px and more, and the table scrolled sideways again. It is
  // at its widest with an amount in cents over a part that is overdue; "couldn’t load" is the test above, which reads none
  test('/customers.html fits with real amounts owed too', async ({ page }) => {
    await pinTables(page);
    const cust = (n: number, name: string) => ({ client_id: `c-${n}`, name, person_name: 'Jordan Ellis', email: 'accounts@acmebakery.example.com', project_id: `p${n}`, status: 'active', customer_site_id: `site-${n}`, open_support: 2, project_count: 1 });
    const owes = (client_id: string, amount_cents: number, state: string) => ({ id: `${client_id}-${amount_cents}`, client_id, amount_cents, state, status: 'open' });
    await installApp(page, { api: {
      '/studio/customers': { data: [cust(1, 'Larkspur Kitchen + Wine Bar'), cust(2, 'Acme Bakery')] },
      '/sales/receivables': { data: { items: [owes('c-1', 1240000, 'overdue'), owes('c-1', 1240050, 'upcoming'), owes('c-2', 1240000, 'upcoming')] } },
    } });
    await page.goto('/customers.html');
    const owed = page.locator('td[data-col="owed"]');
    await expect(owed).toHaveText(['$12,400', '$24,800.50$12,400 overdue']);
    const scroller = page.locator('.tscroll');
    expect(await scroller.evaluate((el) => el.scrollWidth - el.clientWidth), 'the table scrolls sideways inside .tscroll').toBeLessThanOrEqual(1);
    const [box, last] = [await scroller.boundingBox(), await page.locator('tbody tr').first().getByRole('button', { name: 'Their website' }).boundingBox()];
    expect(last!.x + last!.width, 'the last action is clipped').toBeLessThanOrEqual(box!.x + box!.width + 1);
  });
});
