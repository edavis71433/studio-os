import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, animationsDone, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 818: the small slips from the Dec 20 2026 live checks, the pages' halves. The code behind the
// others is tests/presence/small_slips_818_test.mjs, and a deal's Start building is money-signature-212.spec.ts.
//   3  a client's Home said "one thing needs you" over a Do next with two Needs you rows
//   6  Your menu put Files and Analytics under More, a heading the menu beside it doesn't have
//   7  the last invoice's menu opened below the table and was cut off
//   8  the client portal's Ask found nothing for "where do I see unpaid invoices"
// Every name is made up. The clock is pinned to Sunday Dec 20 2026.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-20T18:00:00Z'); });

const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const isPhone = (page: Page) => (page.viewportSize()?.width || 0) < 761;
const STUDIO = (over: Record<string, unknown> = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null, ...over,
} });
const violations = async (page: Page, where: string) => {
  await animationsDone(page);
  return (await new AxeBuilder({ page }).include(where).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations;
};

// ── 3. the line under Home, inside a client ──
const HOME_ROW = (key: string, title: string) => ({ key, source: 'needs', title, sub: 'Today', verb: 'Open', href: '/inbox.html', home: true });
const OWN_ROW = { key: 'health:no_contact', source: 'health', title: 'No phone or email on the site', sub: 'Business details', verb: 'Fix', href: `/presence.html?client=${CLIENT}#health` };
async function clientHome(page: Page, doNext: unknown, o: { hold?: Promise<void>; status?: number } = {}) {
  await installApp(page, { api: {
    '/portal/context': STUDIO({ attention_count: 1, scope: { site_id: CLIENT, name: 'Harbor Labs' } }),
    '/crm/record': { data: { identity: { customer_site_id: CLIENT } } },
    '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], client_messages: [], enquiries: [] } },
    '/moments': { data: [1, 2, 3].map((n) => ({ id: `m${n}`, headline: `A small idea ${n}`, summary: 'Worth a look when there is a minute.', moment_type: 'opportunity', dismissable: true })) },
  } as never });
  await page.route(/\/functions\/v1\/presence\/agency\/sites(\/|$|\?)/, (route) => route.fulfill(json({ data: [{ site_id: CLIENT, name: 'Harbor Labs' }], partial: false })));
  await page.route(/\/functions\/v1\/presence\/agency\/sites\/[^/]+\/do-next(\?|$)/, async (route) => { if (o.hold) await o.hold; return route.fulfill(json(doNext, o.status || 200)); });
  await page.goto(`/today.html?client=${CLIENT}`);
}

test.describe('818: a client’s Home counts what its Do next shows', () => {
  test('two Needs you rows: “2 things need you”, never the client’s own bell count', async ({ page }) => {
    let answer: () => void = () => {};
    const hold = new Promise<void>((r) => { answer = r; });
    await clientHome(page, { data: { items: [HOME_ROW('message:1', 'Sent you a message'), HOME_ROW('publish:1', 'Changes are sitting unpublished'), OWN_ROW], more: 0, needs: 2, decided: [] } }, { hold });
    const line = page.locator('#sub');
    await expect(line).toContainText('3 more worth a look');
    await expect(line).not.toContainText('needs you');   // not known yet, so nothing is said of it
    answer();
    await expect(page.locator('#do-next .dn-tag.needs')).toHaveCount(2);
    await expect(line).toHaveText(/ Sunday, December 20 · 2 things need you · 3 more worth a look\.$/);
  });

  test('none of Home’s rows for this client: nothing is said to need you', async ({ page }) => {
    await clientHome(page, { data: { items: [OWN_ROW], more: 0, needs: 0, decided: [] } });
    await expect(page.locator('#do-next .dn-list li')).toHaveCount(1);
    await expect(page.locator('#sub')).toHaveText(/ Sunday, December 20 · 3 more worth a look\.$/);
  });

  test('a list that couldn’t be read: the site’s own count, as before', async ({ page }) => {
    await clientHome(page, { error: 'read_failed' }, { status: 502 });
    await expect(page.locator('#sub')).toContainText('one thing needs you');
    await expect(page.locator('#do-next')).toHaveCount(0);
  });
});

// ── 6. Your menu ──
const CHOICES = [['todos', 'To-dos', ''], ['customers', 'Customers', 'clients'], ['pipeline', 'Pipeline', 'sales'], ['files_all', 'Files', 'more'], ['analytics', 'Analytics', 'more']]
  .map(([key, label, group]) => ({ key, label, what: `What ${label} is for.`, ...(group ? { group } : {}) }));
async function yourMenu(page: Page) {
  await installApp(page, { api: { '/identity': { data: { business_name: 'Bright Studio' } }, '/settings': { data: {} }, '/portal/context': STUDIO(), '/agency/nav': { data: { hidden: [], choices: CHOICES, can_edit: true } } } as never });
  await page.goto('/settings.html#menu');
  await expect(page.locator('#menu .swrow')).toHaveCount(5);
  return page.locator('#menu .mgrp.more');
}
test.describe('818: Your menu has the menu’s own headings', () => {
  test('beside the sidebar the last group is a gap with no word; a phone’s Menu says More, and so does this', { tag: '@layout' }, async ({ page }) => {
    const more = await yourMenu(page);
    const word = await more.locator('span').boundingBox();
    if (isPhone(page)) {
      expect(word!.width).toBeGreaterThan(20);
    } else {
      expect(word!.width).toBeLessThanOrEqual(1);   // still there for a screen reader, as the menu names the group
      await expect(page.locator('.dds-nav .ngh')).toHaveText(['Clients', 'Sales']);   // what the menu itself draws
    }
    await expect(page.getByRole('heading', { name: 'More', exact: true })).toHaveCount(1);
    expect(await more.evaluate((e) => getComputedStyle(e).borderTopWidth)).not.toBe('0px');   // its line stays
  });
});

// ── 7. the last invoice's menu ──
const IV = (n: number) => `eeeeeeee-8180-4000-8000-00000000000${n}`;
const inv = (n: number, over: Record<string, unknown> = {}) => ({ id: IV(n), number_label: `#009${n}`, title: `Job ${n}`, amount_cents: 70000, due_date: '2027-01-02', issued_at: '2026-12-18T10:00:00Z', pay_url: `https://pay.example/${n}`, processing: false, deal_id: 'dddddddd-8180-4000-8000-000000000001', business: 'Harbor Yoga', person: 'Sam Ortiz', first: 'Sam', has_email: true, returned: [], paid_at: null, paid_method: '', payment_for: null, refunded_cents: 0, status: 'open', state: 'upcoming', not_sent: false, has_link: true, went_out: true, ...over });
async function invoices(page: Page, n: number) {
  await installApp(page, { api: { '/portal/context': STUDIO(), '/sales/invoices': { data: { today: '2026-12-20', partial: false, items: Array.from({ length: n }, (_, i) => inv(i + 1)), repeating: [] } } } as never });
  await page.goto('/invoices.html');
  return page.getByRole('button', { name: `More for invoice #009${n}` }).locator('visible=true');
}
// every row of the open menu can be pressed: the middle of each is that row, not the page over or behind it
const reachable = (page: Page) => page.locator('.mlist').evaluate((m) => [...m.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return at === b; }));

test.describe('818: an invoice row’s menu is whole', () => {
  for (const n of [1, 5]) test(`the last of ${n}: every choice shows and can be pressed`, { tag: '@layout' }, async ({ page }) => {
    const dots = await invoices(page, n);
    await dots.scrollIntoViewIfNeeded();
    await dots.click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    const seen = await reachable(page);
    expect(seen.length).toBeGreaterThanOrEqual(6);
    expect(seen).not.toContain(false);
    await menu.getByRole('menuitem', { name: 'Record a payment' }).click();
    await expect(page.getByRole('dialog', { name: /payment/i })).toBeVisible();
  });

  test('at the foot of the window it opens over its button, and goes with it when the page scrolls', { tag: '@layout' }, async ({ page }) => {
    const dots = await invoices(page, 9);
    await page.evaluate(() => window.scrollTo(0, 0));
    // the button at the window's foot, above the phone's bar
    await dots.evaluate((b) => { const bar = document.getElementById('dds-mbar'), foot = bar && getComputedStyle(bar).display !== 'none' ? bar.offsetHeight : 0; window.scrollBy(0, b.getBoundingClientRect().bottom - (window.innerHeight - foot - 6)); });
    await dots.click();
    const menu = page.locator('.mlist');
    const b = (await dots.boundingBox())!, m = (await menu.boundingBox())!;
    expect(m.y + m.height).toBeLessThanOrEqual(b.y);
    expect(m.y).toBeGreaterThanOrEqual(0);
    expect(await reachable(page)).not.toContain(false);
    await page.evaluate(() => window.scrollBy(0, -40));
    await expect.poll(async () => { const x = (await dots.boundingBox())!, y = (await menu.boundingBox())!; return Math.min(Math.abs(y.y + y.height - x.y), Math.abs(y.y - (x.y + x.height))) <= 5; }).toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(dots).toBeFocused();
  });
});

// ── 8. the client portal's Ask ──
const PORTAL_API = {
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false,
    sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [{ key: 'client', label: 'Your updates', items: [{ key: 'feed', label: 'Updates', href: '/client.html' }] }] } },
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: [] }, '/client/support': { data: [] }, '/client/documents': { data: { documents: [] } },
  '/client/billing': { data: { invoices: [], summary: { open_count: 0, paid_count: 0 } } }, '/client/faq': { data: { html: '', faq: { items: [] } } },
};
async function portalAsk(page: Page) {
  await installApp(page, { api: PORTAL_API as never });
  await page.goto('/client.html');
  await page.locator('#tabnav [data-tab="ask"]').click();
  await expect(page.locator('#faqBody .faq-item')).toHaveCount(7);
  return page.getByRole('searchbox', { name: 'Search help' });
}
test.describe('818: the portal’s Ask finds an answer in everyday words', () => {
  test('“where do I see unpaid invoices” finds how to pay one; nothing typed shows them all; no answer says so', async ({ page }) => {
    const box = await portalAsk(page), shown = page.locator('#faqBody .faq-item:visible summary');
    for (const [typed, answer] of [['where do I see unpaid invoices', 'How do I pay an invoice?'], ['send my logo', 'How do I send my studio a file?'], ['change my opening hours', 'How do I ask for a change to my website?']]) {
      await box.fill(typed);
      await expect(shown).toHaveText([answer]);
      await expect(page.locator('#faqNone')).toBeHidden();
    }
    await box.fill('');
    await expect(shown).toHaveCount(7);
    await box.fill('zebra');
    await expect(shown).toHaveCount(0);
    await expect(page.locator('#faqNone')).toHaveText('No answers match that. Try other words, or message your studio below.');
  });
});

// ── the changed views, light and dark, with axe ──
for (const scheme of ['light', 'dark'] as const) test.describe(`818: axe, ${scheme}`, () => {
  test.use({ colorScheme: scheme });
  test('the invoice menu', async ({ page }) => {
    await (await invoices(page, 2)).click();
    await expect(page.getByRole('menuitem', { name: 'Record a payment' })).toBeVisible();
    expect(await violations(page, '.mlist')).toEqual([]);
  });
  test('Your menu', async ({ page }) => { await yourMenu(page); expect(await violations(page, '#menu')).toEqual([]); });
  test('the portal’s Ask, with an answer found and with none', async ({ page }) => {
    const box = await portalAsk(page);
    await box.fill('unpaid invoices');
    expect(await violations(page, '#main')).toEqual([]);
    await box.fill('zebra');
    expect(await violations(page, '#main')).toEqual([]);
  });
});
