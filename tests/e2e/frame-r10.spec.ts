import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV, CLIENT_NAV, MENU_CHOICES, settled } from './helpers/app';

// Round ten, frame-r10 (Dec 2026; the Dec 15 ease-of-use review, REVIEW.md in its reports folder;
// drawn in Figma PC6veAy1hwHicCZCP5SS47, Eric's yes the same day):
//   builder 799  the studio's menu under headings (frame 1:2), a labelled Ask for help above
//                Settings, a phone's bar Home · Inbox · Create · Ask · Menu (2:310) and its Menu as
//                tiles with Settings on the first screen (2:367); Prospects a tab on Pipeline and
//                Client portal a tab on Customers; Your menu hides every area but Home and Settings
//   builder 800  inside a client: Home (not Overview) and Customer details (not Record)
//   builder 804  search answers everyday words, and ends with Ask for help
//   builder 801  Create's Invite someone asks who, then opens the place that already does it
// The menus here are lib/navigation.ts buildNav's own (helpers/nav-fixtures.json). Ask for help opens
// window.ddsHelp.open(question) from /ask-help.js (ask-r10); until that file exists the press opens
// the "How do I…?" panel, which these tests check both ways.

const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const studio = (extra: Record<string, unknown> = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 3, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null, ...extra,
} });
const inClient = () => studio({ nav: CLIENT_NAV, scope: { site_id: CLIENT, name: 'Joe’s Plumbing' } });
const API = { '/identity': { data: { business_name: 'Bright Studio' } }, '/settings': { data: {} } };
const isPhone = (page: Page) => (page.viewportSize()?.width || 0) < 761;
// what the bar shows, in order: each place's word (the count on Inbox left off)
const barWords = (page: Page) => page.locator('#dds-mbar > a, #dds-mbar > button').evaluateAll((els) => els.map((e) => (e.querySelector('.mlbl')?.firstChild?.textContent || e.textContent || '').trim()));
// ask-help.js as ask-r10 ships it: window.ddsHelp = { open(question) } (the coordinator's seam; window.ddsAsk
// stays shell-kit.js's prompt box)
async function withAskHelper(page: Page) {
  await page.route('**/ask-help.js*', (route) => route.fulfill({ contentType: 'application/javascript', body: 'window.ddsHelp = { open: function (q) { window.__askedFor = String(q); } };' }));
}
const askedFor = (page: Page) => page.evaluate(() => (window as unknown as { __askedFor?: string }).__askedFor);

test.describe('The menu, grouped, with Ask for help (builder 799, 800)', () => {
  test('a computer: Home · Inbox · To-dos, then Clients and Sales under their headings, Ask for help above Settings', { tag: '@layout' }, async ({ page }) => {
    test.skip(isPhone(page), 'the sidebar shows from 761px');
    await installApp(page, { api: { ...API, '/portal/context': studio() } });
    await page.goto('/settings.html');
    await expect(page.locator('.dds-nav .sec > .it .lbl')).toHaveText(['Home', 'Inbox', 'To-dos', 'Customers', 'Sites', 'Projects', 'Pipeline', 'Documents', 'Invoices', 'Files', 'Analytics', 'Your website', 'Settings']);
    await expect(page.locator('.dds-nav .ngh')).toHaveText(['Clients', 'Sales']);
    await expect(page.getByRole('group', { name: 'Clients' }).locator('.sec .lbl')).toHaveText(['Customers', 'Sites', 'Projects']);
    await expect(page.getByRole('group', { name: 'Sales' }).locator('.sec .lbl')).toHaveText(['Pipeline', 'Documents', 'Invoices']);
    // nothing called Prospects or Client portal in the menu any more: they are tabs
    await expect(page.locator('.dds-nav')).not.toContainText('Prospects');
    await expect(page.locator('.dds-nav')).not.toContainText('Client portal');
    const ask = page.locator('#dds-ask');
    await expect(ask).toHaveText('Ask for help');
    const a = (await ask.boundingBox())!, s = (await page.locator('.dds-nav .sec > .it[data-href="/settings.html"]').boundingBox())!;
    expect(a.y + a.height).toBeLessThanOrEqual(s.y + 1);   // right above Settings
    await expect(page.locator('#dds-help')).toBeHidden();  // the ? said the same thing beside it
  });

  test('Ask for help opens the helper, and the app’s small prompt still works after it', async ({ page }) => {
    await withAskHelper(page);
    await installApp(page, { api: { ...API, '/portal/context': studio() } });
    await page.goto('/settings.html');
    await page.locator(isPhone(page) ? '#dds-mbar-ask' : '#dds-ask').click();
    await expect.poll(() => askedFor(page)).toBe('');
    expect(await page.evaluate(() => typeof window.ddsAsk === 'function')).toBe(true);
  });

  test('until ask-help.js exists, Ask for help opens the How do I…? panel, ready to type', async ({ page }) => {
    await installApp(page, { api: { ...API, '/portal/context': studio() } });
    await page.goto('/settings.html');
    const btn = page.locator(isPhone(page) ? '#dds-mbar-ask' : '#dds-ask');
    await btn.click();
    const panel = page.getByRole('region', { name: 'Ask for help' });
    await expect(panel).toBeVisible();
    await expect(panel.locator('#dds-help-q')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(btn).toBeFocused();   // back where it was asked from
  });

  test('inside a client: Home and Customer details, never Overview or Record', async ({ page }) => {
    await installApp(page, { api: { ...API, '/portal/context': inClient() } });
    await page.goto(`/settings.html?client=${CLIENT}`);
    if (isPhone(page)) {
      expect(await barWords(page)).toEqual(['Home', 'Messages', 'Create', 'Ask', 'Menu']);
      await page.locator('#dds-mbar-menu').click();
      await expect(page.locator('#dds-drawer a.tile .dl')).toHaveText(['Home', 'Website', 'Customer details', 'Project', 'Messages', 'Files']);
    } else {
      await expect(page.locator('.dds-nav .sec > .it .lbl')).toHaveText(['Home', 'Website', 'Customer details', 'Project', 'Messages', 'Files']);
      await expect(page.locator('.dds-nav .ngh')).toHaveCount(0);   // the client's own short list
      await expect(page.locator('#dds-ask')).toBeVisible();
    }
  });

  test('a phone: the bar is Home · Inbox · Create · Ask · Menu, five even places', { tag: '@layout' }, async ({ page }) => {
    test.skip(!isPhone(page), 'the bottom bar is phones-only');
    await installApp(page, { api: { ...API, '/portal/context': studio() } });
    await page.goto('/settings.html');
    expect(await barWords(page)).toEqual(['Home', 'Inbox', 'Create', 'Ask', 'Menu']);
    await expect(page.locator('#dds-mbar a[data-mbar="inbox"] .mdot')).toHaveText('3');
    await expect(page.locator('#dds-help')).toBeHidden();   // one Ask, the bar's
    const vw = page.viewportSize()!.width;
    const boxes = await Promise.all((await page.locator('#dds-mbar > a, #dds-mbar > button').all()).map((b) => b.boundingBox()));
    for (const box of boxes) { expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(vw + 0.5); expect(box!.height).toBeGreaterThanOrEqual(44); }
    const widths = boxes.map((b) => Math.round(b!.width));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2);
    // every word whole
    const cut = await page.locator('#dds-mbar .mlbl').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
    expect(cut).toEqual([]);
  });

  test('a phone: Menu is tiles under the menu’s headings, Settings on the first screen', { tag: '@layout' }, async ({ page }) => {
    test.skip(!isPhone(page), 'the phone sheet');
    await installApp(page, { api: { ...API, '/portal/context': studio() } });
    await page.goto('/settings.html');
    await page.locator('#dds-mbar-menu').click();
    const sheet = page.locator('#dds-drawer');
    await expect(sheet).toBeVisible();
    await sheet.locator('.dsheet').evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
    await expect(sheet.locator('.g .t')).toHaveText(['Clients', 'Sales', 'More']);
    await expect(sheet.locator('a.tile .dl')).toHaveText(['Home', 'Inbox', 'To-dos', 'Customers', 'Sites', 'Projects', 'Pipeline', 'Documents', 'Invoices', 'Files', 'Analytics', 'Your website', 'Settings']);
    await expect(sheet.getByRole('group', { name: 'More' }).locator('a.tile .dl')).toHaveText(['Files', 'Analytics', 'Your website', 'Settings']);
    // three to a row, each tile a big target, and Settings without scrolling
    const tiles = await sheet.locator('a.tile').all();
    const firstRow = await Promise.all(tiles.slice(0, 3).map((t) => t.boundingBox()));
    expect(new Set(firstRow.map((b) => Math.round(b!.y))).size).toBe(1);
    for (const t of tiles) expect((await t.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const set = (await sheet.getByRole('link', { name: 'Settings' }).boundingBox())!, bar = (await page.locator('#dds-mbar').boundingBox())!;
    expect(set.y + set.height).toBeLessThanOrEqual(bar.y + 1);
    await expect(sheet.locator('a.tile[aria-current="page"] .dl')).toHaveText('Settings');
    await sheet.getByRole('link', { name: 'Invoices' }).click();
    await page.waitForURL(/\/invoices\.html/);
  });

  test('Your menu can hide every area but Home and Settings, under the menu’s headings', async ({ page }) => {
    let saved: unknown = null;
    await installApp(page, { api: { ...API, '/portal/context': studio(),
      // the read and the save, at one address (a plain key answers both): a save sends its list
      '/agency/nav': (sent: { hidden: string[] } | null) => { if (sent) saved = sent; return { data: { hidden: sent ? sent.hidden : [], choices: MENU_CHOICES, can_edit: true } }; },
    } });
    await page.goto('/settings.html#menu');
    const card = page.locator('#menu');
    await expect(card).toBeVisible();
    await expect(card.locator('.swrow b')).toHaveText(['Inbox', 'To-dos', 'Customers', 'Sites', 'Projects', 'Pipeline', 'Documents', 'Invoices', 'Files', 'Analytics', 'Your website']);
    await expect(card.locator('.mgrp')).toHaveText(['Clients', 'Sales', 'More']);
    await card.getByRole('switch', { name: 'To-dos' }).click();
    await expect.poll(() => saved).toEqual({ hidden: ['todos'] });
    await expect(card.getByRole('switch', { name: 'To-dos' })).toHaveAttribute('aria-checked', 'false');
  });

  test('Prospects is a tab on Pipeline, and Client portal a tab on Customers; each lights its place in the menu', async ({ page }) => {
    await installApp(page, { api: { ...API, '/portal/context': studio() } });
    await page.goto('/pipeline.html');
    const tabs = page.getByRole('navigation', { name: 'Pipeline or prospects' });
    await expect(tabs.getByRole('link', { name: 'Pipeline' })).toHaveAttribute('aria-current', 'page');
    await tabs.getByRole('link', { name: 'Prospects' }).click();
    await page.waitForURL(/\/prospects\.html/);
    await expect(page.getByRole('navigation', { name: 'Pipeline or prospects' }).getByRole('link', { name: 'Prospects' })).toHaveAttribute('aria-current', 'page');
    if (!isPhone(page)) await expect(page.locator('.dds-nav .sec.active .lbl')).toHaveText('Pipeline');
    await page.goto('/customers.html');
    await page.getByRole('navigation', { name: 'Your clients’ portal' }).getByRole('link', { name: 'Client portal' }).click();
    await page.waitForURL(/\/client-portal\.html/);
    await expect(page.getByRole('navigation', { name: 'Customers pages' }).getByRole('link', { name: 'Client portal' })).toHaveAttribute('aria-current', 'page');
    if (!isPhone(page)) await expect(page.locator('.dds-nav .sec.active .lbl')).toHaveText('Customers');
  });

  test('an owner’s Pipeline has no Prospects tab: finding studios to pitch is a studio’s', async ({ page }) => {
    await installApp(page);   // a business owner running their own site
    await page.goto('/pipeline.html');
    const tabs = page.getByRole('navigation', { name: 'Pipeline or prospects' });
    await expect(tabs.getByRole('link', { name: 'Pipeline' })).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Prospects' })).toBeHidden();
  });
});

test.describe('Search answers everyday words, and ends with Ask for help (builder 804)', () => {
  const open = async (page: Page) => {
    await installApp(page, { api: { ...API, '/portal/context': studio({ site_live: false }) } });
    await page.goto('/settings.html');
    await page.locator('#dds-search').click();
    return page.locator('.dds-palette input');
  };
  test('“opening hours”, “invite”, “who owes me” and “password” each find their place first', async ({ page }) => {
    const input = await open(page);
    const first = page.locator('.dds-palette .res').first();
    for (const [q, want] of [['opening hours', 'Business details'], ['invite', 'Invite someone'], ['who owes me', 'Who owes you'], ['password', 'Change your password'], ['teammate', 'Team'], ['logo', 'Photos and logo'], ['go live', 'Publish'], ['google', 'Google']] as const) {
      await input.fill(q);
      await expect(first.locator('.rl')).toHaveText(want);
      await expect(first).toHaveClass(/sel/);
    }
  });
  test('every search ends with Ask for help; with nothing found it is the answer, and Enter asks it', async ({ page }) => {
    await withAskHelper(page);
    const input = await open(page);
    await input.fill('opening hours');
    await expect(page.locator('.dds-palette .res').last()).toHaveText(/Ask for help/);
    await input.fill('how do I send a holiday card to everyone');
    await settled(page);
    await expect(page.locator('.dds-palette .none')).toContainText('Nothing matches');
    const ask = page.locator('.dds-palette .res.ask');
    await expect(ask).toHaveClass(/sel/);
    await expect(ask).toContainText('“how do I send a holiday card to everyone”');
    await input.press('Enter');
    await expect.poll(() => askedFor(page)).toBe('how do I send a holiday card to everyone');
    await expect(page.locator('.dds-palette')).toBeHidden();
  });
  test('Invite someone from search opens Create at its question', async ({ page }) => {
    const input = await open(page);
    await input.fill('invite');
    await input.press('Enter');
    await expect(page.locator('#dds-cr')).toBeVisible();
    await expect(page.locator('#dds-cr #dds-cr-title')).toHaveText('Invite someone');
  });
});

test.describe('Create › Invite someone (builder 801)', () => {
  const PORTAL = { data: {
    clients: [{ site_id: CLIENT, name: 'Joe’s Plumbing', state: 'none' }, { site_id: 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', name: 'Harbor Bakery', state: 'joined' }],
    no_portal: [{ client_id: 'cccccccc-1111-4111-8111-cccccccccccc', name: 'Quill Books' }],
    can_edit: true,
  } };
  const openInvite = async (page: Page, ctx = studio()) => {
    await installApp(page, { api: { ...API, '/portal/context': ctx, '/agency/portal/overview': PORTAL } });
    await page.goto('/settings.html');
    await page.locator(isPhone(page) ? '#dds-mbar-create' : '#dds-create').click();
    await page.locator('#dds-cr .cr-item[data-kind="invite"]').click();
    await expect(page.locator('#dds-cr #dds-cr-title')).toHaveText('Invite someone');
  };
  test('it asks who: a teammate, a client to their portal, someone at a client’s business', async ({ page }) => {
    await openInvite(page);
    await expect(page.locator('#dds-cr .cr-item b')).toHaveText(['Someone on your team', 'A client, to their portal', 'Someone at a client’s business']);
    await page.locator('#dds-cr [data-invite="team"]').click();
    await page.waitForURL(/\/settings\.html#team$/);
  });
  test('a client, to their portal: which client, then their page with the invite open', async ({ page }) => {
    await openInvite(page);
    await page.locator('#dds-cr [data-invite="portal"]').click();
    await expect(page.locator('#dds-cr #dds-cr-title')).toHaveText('Which client?');
    const rows = page.locator('#dds-cr .cr-opt-row');
    await expect(rows.locator('b')).toHaveText(['Joe’s Plumbing', 'Harbor Bakery', 'Quill Books']);
    await expect(rows.locator('small')).toHaveText(['Not invited yet', 'In their portal', 'Not invited yet']);
    await page.locator('#cr-inv-find').fill('quill');
    await expect(rows).toHaveCount(1);
    await rows.first().click();
    await page.waitForURL(/\/crm\.html\?client_id=cccccccc-1111-4111-8111-cccccccccccc&invite=1$/);
  });
  test('someone at a client’s business: their Sharing & access, which asks which client', async ({ page }) => {
    await openInvite(page);
    await page.locator('#dds-cr [data-invite="business"]').click();
    await page.waitForURL(/\/sharing\.html$/);
  });
  test('inside a client, both open straight on that client', async ({ page }) => {
    await openInvite(page, inClient());
    await expect(page.locator('#dds-cr #cr-inv-q')).toContainText('Joe’s Plumbing');
    await page.locator('#dds-cr [data-invite="portal"]').click();
    await page.waitForURL(new RegExp(`/crm\\.html\\?client=${CLIENT}&invite=1$`));
  });
});

test.describe('The new frame reads right (axe, light and dark)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`menu, Ask for help, search and Invite someone: no serious findings, ${scheme}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name === 'tablet', 'a computer and a phone');
      await page.emulateMedia({ colorScheme: scheme });
      await installApp(page, { api: { ...API, '/portal/context': studio(), '/agency/portal/overview': { data: { clients: [], no_portal: [], can_edit: true } } } });
      await page.goto('/settings.html');
      const check = async (where: string[], what: string) => {
        let axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']);
        for (const w of where) axe = axe.include(w);
        const r = await axe.analyze();
        const bad = r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(bad.map((v) => `${scheme} ${what} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      };
      if (isPhone(page)) {
        await check(['#dds-mbar'], 'bar');
        await page.locator('#dds-mbar-menu').click();
        await page.locator('#dds-drawer .dsheet').evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
        await check(['#dds-drawer'], 'menu tiles');
        await page.locator('#dds-mbar-menu').click();
      } else {
        await check(['#dds-shell'], 'sidebar');
      }
      await page.locator(isPhone(page) ? '#dds-mbar-ask' : '#dds-ask').click();
      await expect(page.getByRole('region', { name: 'Ask for help' })).toBeVisible();
      await check(['.dds-pop.open'], 'ask panel');
      await page.keyboard.press('Escape');
      await page.locator('#dds-search').click();
      await page.locator('.dds-palette input').fill('zxqv opening');
      await expect(page.locator('.dds-palette .res.ask')).toBeVisible();
      await check(['.dds-palette'], 'search');
      await page.keyboard.press('Escape');
      await page.locator(isPhone(page) ? '#dds-mbar-create' : '#dds-create').click();
      await page.locator('#dds-cr .cr-item[data-kind="invite"]').click();
      await expect(page.locator('#dds-cr #dds-cr-title')).toHaveText('Invite someone');
      await check(['#dds-cr'], 'invite someone');
    });
  }
});
