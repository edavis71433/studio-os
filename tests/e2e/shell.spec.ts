import { test, expect } from '@playwright/test';
import { installApp, STUDIO_NAV, STUDIO_LEVEL_NAV, CLIENT_NAV, ALL_FEATURES } from './helpers/app';
import { installIosFocusSemantics } from './helpers/ios-focus';

// ── slice 7 fixtures: a nav whose Customers section is multi-item (the real
// buildNav shape) so the context bar renders it as label + dropdown caret.
const CRM_NAV = [
  { key: 'today', label: 'Today', items: [{ key: 'today', label: 'Today', href: '/today.html' }] },
  { key: 'website', label: 'Website', items: [
    { key: 'content', label: 'Website', href: '/presence.html' },
    { key: 'business_info', label: 'Business info', href: '/presence.html#business' },
  ] },
  { key: 'customers', label: 'Customers', items: [
    { key: 'customers', label: 'Customers', href: '/customers.html' },
    { key: 'contacts', label: 'Contacts', href: '/contacts.html' },
    { key: 'pipeline', label: 'Pipeline', href: '/pipeline.html' },
    { key: 'broadcasts', label: 'Broadcasts', href: '/broadcasts.html' },
  ] },
  { key: 'inbox', label: 'Inbox', items: [{ key: 'inbox', label: 'Inbox', href: '/inbox.html' }] },
  { key: 'settings', label: 'Settings', utility: true, items: [{ key: 'settings', label: 'Settings', href: '/settings.html' }] },
];
const crmCtx = () => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'view_all'], landing: '/today.html', attention_count: 0, nav: CRM_NAV,
} });

// ── a nav as long as Eric's real one ─────────────────────────────────────────
// The phone sheet scrolls with this one, so its LAST row (Help) is only
// reachable after scrolling — which is exactly where #dds-mbar used to sit on
// top of it and eat the tap.
const LONG_NAV = [
  ...STUDIO_NAV.slice(0, -1),
  { key: 'work', label: 'Work', items: [
    { key: 'schedule', label: 'Schedule', href: '/presence.html#schedule' },
    { key: 'projects', label: 'Projects', href: '/projects.html' },
    { key: 'pipeline', label: 'Pipeline', href: '/pipeline.html' },
    { key: 'broadcasts', label: 'Broadcasts', href: '/broadcasts.html' },
  ] },
  { key: 'help', label: 'Help', utility: true, items: [{ key: 'help', label: 'Help', href: '/help.html' }] },   // a drawn Help row stays last
];
const longNavCtx = () => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'view_all'], landing: '/today.html', attention_count: 2, nav: LONG_NAV,
} });

// The one application shell (shell.js) — on every signed-in page. It draws nav,
// the ⌘K palette, the unified notification bell + attention badge, and profile.
test.describe('App shell', () => {
  test('signed-in: brand, nav sections, search, attention badge, profile', async ({ page }) => {
    await installApp(page);
    await page.goto('/today.html');
    const shell = page.locator('#dds-shell');
    await expect(shell.locator('.dds-brand')).toContainText('Studio OS');
    await expect(shell.locator('.dds-nav')).toContainText('Website');
    await expect(shell.locator('.dds-nav')).toContainText('Customers');
    await expect(shell.locator('.dds-nav')).toContainText('Inbox');
    await expect(page.locator('#dds-search')).toContainText('Search');
    // the attention badge reflects context.attention_count (2)
    await expect(page.locator('#dds-bell .dot')).toHaveText('2');
    await expect(page.locator('#dds-profile')).toBeVisible();
  });

  test('bell opens the unified feed — notices first, then approvals (Phase FLOW/OS)', async ({ page }) => {
    await installApp(page);
    await page.goto('/today.html');
    await page.locator('#dds-bell').click();
    const pop = page.locator('.dds-pop');
    await expect(pop).toContainText('Needs a look');
    await expect(pop).toContainText('A quote request is waiting for a reply'); // the notice
    await expect(pop).toContainText('Waiting for approval');                    // the pending approval
  });

  test('⌘K command palette opens, filters, and targets the right destination', async ({ page }) => {
    await installApp(page);
    await page.goto('/today.html');
    // the ⌘K listener is wired when the shell renders (after /portal/context) —
    // wait for the shell's search control before pressing, or the key is lost.
    await expect(page.locator('#dds-search')).toBeVisible();
    await page.keyboard.press('Control+k');
    const pal = page.locator('.dds-palette');
    await expect(pal).toBeVisible();
    await pal.locator('input').fill('Design');
    await expect(pal.locator('.res.sel')).toHaveAttribute('href', '/presence.html#design');
  });

  // Oct 2026 audit, gap 3: website-health.html is retired and the Health check is
  // a card on the Website overview — the Website item's desc keeps the word
  // findable without a new menu entry.
  test('⌘K "health" finds Website (its desc names the health check)', async ({ page }) => {
    await installApp(page);
    await page.goto('/today.html');
    await expect(page.locator('#dds-search')).toBeVisible();
    await page.keyboard.press('Control+k');
    const pal = page.locator('.dds-palette');
    await pal.locator('input').fill('health');
    await expect(pal.locator('.res:not(.ask)')).toHaveCount(1);   // builder item 804: then Ask for help, last
    await expect(pal.locator('.res.sel')).toHaveAttribute('href', '/presence.html');
    await expect(pal.locator('.res.sel')).toContainText('Website');
  });

  // Oct 2026 studio audit, change 4: an agency at studio level can FIND onboarding —
  // buildNav puts "Add a customer" (→ /agency.html#add) in the Customers group, and
  // the palette matches its label ("add") and its description ("client").
  test('⌘K finds "Add a customer" by "add" and by "client" and targets /agency.html#add', async ({ page }) => {
    const nav = CRM_NAV.map((s) => s.key !== 'customers' ? s : { ...s, items: [
      { key: 'customers', label: 'Customers', href: '/customers.html' },
      { key: 'add_client', label: 'Add a customer', href: '/agency.html#add', desc: 'Set up a new client — their workspace, their site and their invitation.', hidden: true },
      ...s.items.slice(1),
    ] });
    await installApp(page, { api: { '/portal/context': { data: { ...crmCtx().data, is_agency: true, landing: '/agency.html', nav } } } });
    // a studio's Home is Customers: Today hands a studio on there (sales review item 23), and a ⌘K
    // pressed during that move was lost with the page it was pressed on (8 times on GitHub, Dec 2026)
    await page.goto('/agency.html');
    await expect(page.locator('#dds-search')).toBeVisible();
    await page.keyboard.press('Control+k');
    const pal = page.locator('.dds-palette');
    await expect(pal).toBeVisible();
    await pal.locator('input').fill('add');
    const hit = pal.locator('.res', { hasText: 'Add a customer' });
    await expect(hit).toHaveAttribute('href', '/agency.html#add');
    await expect(hit).toContainText('Customers');                                      // the row shows label + group; the desc is for matching
    await pal.locator('input').fill('client');                                         // …which is how "client" finds it
    await expect(pal.locator('.res', { hasText: 'Add a customer' })).toHaveAttribute('href', '/agency.html#add');
    // Oct 2026 nav cut: a hidden entry is ⌘K-only — the menu never draws it (the button on Customers/Home owns it)
    await page.keyboard.press('Escape');
    await expect(page.locator('.dds-nav')).not.toContainText('Add a customer');
  });

  test('profile menu exposes sign out', async ({ page }) => {
    await installApp(page);
    await page.goto('/today.html');
    await page.locator('#dds-profile').click();
    await expect(page.locator('.dds-pop')).toContainText('Sign out');
  });

  test('Architecture v1.0 + the Oct 2026 cut: outcomes in the primary group; utilities at the foot of the sidebar and in the account menu; ⌘K-only items are never drawn', async ({ page }, testInfo) => {
    await installApp(page);
    await page.goto('/today.html');
    const primary = page.locator('#dds-shell .dds-nav > .sec');
    await expect(primary).toHaveText(['Today', 'Website', 'Customers', 'Pipeline', 'Projects', 'Inbox', 'Files', 'Analytics']);   // every outcome a PLAIN item
    await expect(page.locator('#dds-shell .dds-nav > .sec', { hasText: 'Settings' })).toHaveCount(0);   // utilities are NOT in the primary group
    const util = page.locator('#dds-shell .dds-nav .dds-util .sec');
    await expect(util).toHaveText(['Settings']);                                                    // …they sit under the rule (Connections + Help are ⌘K-only)
    if (testInfo.project.name !== 'mobile') await expect(util.first()).toBeVisible();              // drawn in the sidebar; the top-bar layout keeps them in the account menu
    for (const gone of ['Contacts', 'Broadcasts', 'Visual Studio', 'Business info', 'Connections', 'Help']) {
      await expect(page.locator('#dds-shell .dds-nav')).not.toContainText(gone);
    }
    await expect(page.locator('#dds-settings')).toHaveCount(0);                                   // the gear went with the cut
    // builder item 799: help is the labelled Ask for help above Settings beside the sidebar (a phone's is on its bar)
    if (testInfo.project.name !== 'mobile') { await expect(page.locator('#dds-ask')).toBeVisible(); await expect(page.locator('#dds-help')).toBeHidden(); }
    await page.locator('#dds-profile').click();
    const pop = page.locator('.dds-pop');
    await expect(pop).toContainText('Settings');             // the account menu lists the drawn utilities…
    await expect(pop).not.toContainText('Connections');      // …never the ⌘K-only ones
    await expect(pop.locator('a.row', { hasText: /^Help$/ })).toHaveCount(0);
    // …and ⌘K reaches every one of them
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    const pal = page.locator('.dds-palette');
    for (const [q, href] of [['visual', '/visual-studio.html'], ['contacts', '/contacts.html'], ['broadcast', '/broadcasts.html'], ['connections', '/connections.html'], ['help', '/help.html'], ['sharing', '/sharing.html']]) {
      await pal.locator('input').fill(q);
      await expect(pal.locator('.res.sel')).toHaveAttribute('href', href);
    }
  });

  // ── Oct 2026 nav cut: the three menus ──────────────────────────────────────
  // builder item 799 (Dec 2026, Figma PC6veAy1hwHicCZCP5SS47 frame 1:2): eleven places, Clients and Sales under headings
  test('studio level: Home · Inbox · To-dos; Clients; Sales; Files · Analytics, then Your website · Ask for help · Settings', async ({ page }, testInfo) => {
    await installApp(page, { api: { '/portal/context': { data: { ...crmCtx().data, is_agency: true, landing: '/agency.html', nav: STUDIO_LEVEL_NAV } } } });
    await page.goto('/agency.html');
    await expect(page.locator('#dds-shell .dds-nav > .sec, #dds-shell .dds-nav > .ngroup > .sec')).toHaveText(['Home', 'Inbox', 'To-dos', 'Customers', 'Sites', 'Projects', 'Pipeline', 'Documents', 'Invoices', 'Files', 'Analytics']);
    await expect(page.locator('#dds-shell .dds-nav .dds-util .sec')).toHaveText(['Your website', 'Settings']);
    expect(await page.locator('#dds-shell .dds-nav .dds-util > *').evaluateAll((els) => els.map((e) => e.id || e.textContent))).toEqual(['Your website', 'dds-ask', 'Settings']);
    await expect(page.locator('#dds-shell .dds-nav .sec > button[data-sec]')).toHaveCount(0);   // no carets anywhere — every item is a plain link
    await expect(page.locator('.dds-nav .sec.active > a[data-href="/agency.html"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#dds-ctxbar')).toHaveCount(0);                                     // no client card at studio level
    if (testInfo.project.name === 'mobile') {
      // builder item 799: a studio's phone bar is Home · Inbox · Create · Ask · Menu, and Menu holds
      // every place as tiles, Pipeline and Customers included (phone-bar-menu-165.spec.ts, frame-r10.spec.ts)
      const mbar = page.locator('#dds-mbar');
      await expect(mbar.locator('a[href^="/agency"]')).toContainText('Home');
      await expect(mbar.locator('a[href^="/inbox"]')).toContainText('Inbox');
      await expect(mbar.locator('a[href^="/pipeline"]')).toHaveCount(0);
      await expect(mbar.locator('a[href^="/customers"]')).toHaveCount(0);
      await expect(mbar.locator('#dds-mbar-create')).toBeVisible();
      await expect(mbar.locator('#dds-mbar-ask')).toBeVisible();
      await expect(page.locator('#dds-waffle')).toBeHidden();
      await mbar.locator('#dds-mbar-menu').click();
      await expect(page.locator('#dds-drawer a.tile')).toHaveText(['Home', 'Inbox', 'To-dos', 'Customers', 'Sites', 'Projects', 'Pipeline', 'Documents', 'Invoices', 'Files', 'Analytics', 'Your website', 'Settings']);
    }
    // a hidden child page still lights its owner: Prospects is a tab on Pipeline (builder item 799)
    await page.goto('/prospects.html');
    await expect(page.locator('.dds-nav .sec.active > a[data-href="/pipeline.html"]')).toHaveCount(1);
    await expect(page.locator('.dds-nav .sec.active')).toHaveCount(1);
    await expect(page.locator('.dds-nav .sec.active > a')).not.toHaveAttribute('aria-current', 'page');   // honest: you are not ON Pipeline
  });

  // builder item 800: their first page is Home (it was Overview) and their record Customer details (it was Record)
  test('inside a client: the card on top, then Home · Website · Customer details · Project · Messages · Files; studio-wide items hide', async ({ page }, testInfo) => {
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    await installApp(page, { api: { '/portal/context': { data: { ...crmCtx().data, is_agency: true, landing: '/agency.html', nav: CLIENT_NAV, scope: { site_id: CLIENT, name: 'Joe’s Plumbing' } } } } });
    await page.goto(`/today.html?client=${CLIENT}`);
    const items = page.locator('#dds-shell .dds-nav > .sec');
    await expect(items).toHaveText(['Home', 'Website', 'Customer details', 'Project', 'Messages', 'Files']);
    await expect(page.locator('#dds-shell .dds-nav .dds-util .sec')).toHaveCount(0);              // no place under a rule while scoped…
    await expect(page.locator('#dds-shell .dds-nav .dds-util #dds-ask')).toHaveCount(1);          // …only Ask for help (builder item 799)
    for (const gone of ['Pipeline', 'Customers', 'Analytics', 'Studio home', 'Settings', 'Overview', 'Record']) await expect(page.locator('#dds-shell .dds-nav')).not.toContainText(gone);
    // every item carries the client
    expect(await items.locator('> a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual([
      `/today.html?client=${CLIENT}`, `/presence.html?client=${CLIENT}`, `/crm.html?client=${CLIENT}`,
      `/projects.html?client=${CLIENT}`, `/inbox.html?client=${CLIENT}`, `/files.html?client=${CLIENT}`,
    ]);
    await expect(page.locator('.dds-nav .sec.active > a[data-href="/today.html"]')).toHaveAttribute('aria-current', 'page');
    // the card: who, and the way out
    const card = page.locator('#dds-ctxbar');
    await expect(card).toBeVisible();
    await expect(card.locator('.av')).toHaveText('JP');
    await expect(card).toContainText('Joe’s Plumbing');
    await expect(card.locator('a')).toHaveText(['Back to studio']);   // item 96: the two both opened Home
    if (testInfo.project.name !== 'mobile') {
      // ABOVE the client's menu in the sidebar
      const cardBox = (await card.boundingBox())!;
      const navBox = (await page.locator('#dds-shell .dds-nav').boundingBox())!;
      expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(navBox.y + 1);
    } else {
      // the bottom bar follows the client's list too
      const mbar = page.locator('#dds-mbar');
      await expect(mbar.locator('a').first()).toHaveText('Home');
      await expect(mbar.locator('a').first()).toHaveAttribute('href', `/today.html?client=${CLIENT}`);
      await expect(mbar.locator('a[href^="/inbox"]')).toContainText('Messages');
      await mbar.locator('#dds-mbar-menu').click();
      await expect(page.locator('#dds-drawer a.tile')).toHaveText(['Home', 'Website', 'Customer details', 'Project', 'Messages', 'Files']);
      await expect(page.locator('#dds-drawer a.tile', { hasText: 'Website' })).toHaveAttribute('href', `/presence.html?client=${CLIENT}`);   // their website, one tap in Menu
    }
    // ⌘K still reaches the studio-wide places
    await page.keyboard.press('Control+k');
    const pal = page.locator('.dds-palette');
    await pal.locator('input').fill('pipeline');
    await expect(pal.locator('.res.sel')).toHaveAttribute('href', `/pipeline.html?client=${CLIENT}`);
    await pal.locator('input').fill('all customers');
    await expect(pal.locator('.res.sel')).toHaveAttribute('href', `/customers.html?client=${CLIENT}`);
  });

  test('no attention → no badge', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': { data: {
      site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
      edition_features: ['website', 'business_moments', 'connected', 'ai', 'relationship', 'client_portal', 'reports'],
      is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'view_all'],
      landing: '/today.html', attention_count: 0,
      nav: [{ key: 'today', label: 'Today', items: [{ key: 'today', label: 'Today', href: '/today.html' }] }],
    } } } });
    await page.goto('/today.html');
    await expect(page.locator('#dds-bell')).toBeVisible();
    await expect(page.locator('#dds-bell .dot')).toHaveCount(0);
  });

  test('signed-out: shell degrades to brand + sign-in, no nav or search', async ({ page }) => {
    await installApp(page, { session: null });
    await page.goto('/today.html');
    await expect(page.locator('#dds-shell .dds-brand')).toContainText('Studio OS');
    await expect(page.locator('.dds-nav')).toHaveCount(0);
    await expect(page.locator('#dds-search')).toHaveCount(0);
    await expect(page.locator('#dds-waffle')).toHaveCount(0); // no Menu signed out
  });
});

// ── Slice 7 — the Lightning context bar ──────────────────────────────────────
test.describe('Context bar (slice 7)', () => {
  // builder item 428: the sidebar's Menu listed the same places again; beside the sidebar there is none
  test('beside the sidebar there is no Menu button: the sidebar is the whole list', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the sidebar shows ≥761px; the phone’s Menu is covered below');
    await installApp(page);
    await page.goto('/today.html');
    await expect(page.locator('.dds-nav')).toBeVisible();
    await expect(page.locator('#dds-waffle')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toHaveCount(0);
    // every place the Menu listed is right there in the sidebar, each a real link
    await expect(page.locator('.dds-nav .sec > .it .lbl')).toHaveText(['Today', 'Website', 'Customers', 'Pipeline', 'Projects', 'Inbox', 'Files', 'Analytics', 'Settings']);
    for (const label of ['Today', 'Website', 'Customers', 'Pipeline', 'Projects', 'Inbox', 'Files', 'Analytics', 'Settings']) {
      await expect(page.locator('.dds-nav').getByRole('link', { name: label, exact: true })).toHaveAttribute('href', /.+/);
    }
  });

  test('the Menu’s links carry the operator drill-in scope', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'one width is enough for href checks');
    await page.setViewportSize({ width: 390, height: 844 });   // builder item 428: the Menu is a phone's; beside the sidebar there is none
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    await installApp(page, { api: {
      '/portal/context': { data: {
        site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
        edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true,
        capabilities: ['edit', 'publish', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV,
        scope: { site_id: CLIENT, name: 'Joe’s Plumbing' },
      } },
    } });
    await page.goto(`/today.html?client=${CLIENT}`);
    await page.locator('#dds-mbar-menu').click();
    const inboxLink = page.locator('#dds-drawer a[href^="/inbox.html"]');
    await expect(inboxLink).toHaveAttribute('href', `/inbox.html?client=${CLIENT}`);
  });

  // Visual refresh: in the sidebar (≥761px) the menu is an INLINE list under
  // the trigger rather than a flyout, but the popup contract is the same —
  // this runs on today.html, where Customers is NOT the section you are in,
  // so nothing pins it open (see "Sidebar — inline sections" below for that).
  test('a multi-item section is a caret dropdown: click opens, arrows move, Escape returns focus, outside click closes', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the flat bar is hidden on phones');
    await installApp(page, { api: { '/portal/context': crmCtx() } });
    await page.goto('/today.html');
    const btn = page.locator('.dds-nav .sec > button[data-sec="customers"]');
    const menu = page.locator('.dds-nav .sec:has(button[data-sec="customers"]) .menu');
    await expect(btn).toHaveAttribute('aria-haspopup', 'true');
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await btn.click();                                       // CLICK-invoked, never hover
    await expect(menu).toBeVisible();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(btn).toBeFocused();                         // a POINTER click leaves focus on the trigger (menu-button pattern)
    await page.keyboard.press('ArrowDown');                  // ArrowDown from the trigger enters the menu
    await expect(menu.locator('a').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.locator('a').nth(1)).toBeFocused();    // arrows move
    await page.keyboard.press('ArrowUp');
    await expect(menu.locator('a').first()).toBeFocused();
    await page.keyboard.press('Escape');                     // Escape closes + returns focus
    await expect(menu).toBeHidden();
    await expect(btn).toBeFocused();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');                      // a KEYBOARD invocation moves focus into the menu
    await expect(menu).toBeVisible();
    await expect(menu.locator('a').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await btn.click();
    await expect(menu).toBeVisible();
    await page.evaluate(() => document.body.click());        // outside click closes
    await expect(menu).toBeHidden();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
  });

  test('focus Tabbing out of an open dropdown closes it without stealing focus back', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the flat bar is hidden on phones');
    await installApp(page, { api: { '/portal/context': crmCtx() } });
    await page.goto('/today.html');
    const btn = page.locator('.dds-nav .sec > button[data-sec="customers"]');
    const menu = page.locator('.dds-nav .sec:has(button[data-sec="customers"]) .menu');
    await btn.click();
    await page.keyboard.press('ArrowDown');                  // enter the menu…
    await expect(menu.locator('a').first()).toBeFocused();
    // …Tab past the last item until focus leaves the section entirely
    const links = await menu.locator('a').count();
    for (let i = 0; i < links + 1; i++) await page.keyboard.press('Tab');
    await expect(menu).toBeHidden();                         // closed on focus-out
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await expect(btn).not.toBeFocused();                     // focus was NOT stolen back
  });

  test('the Customers caret lists quick actions (+ New deal → pipeline, + Contact → contacts)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the flat bar is hidden on phones');
    await installApp(page, { api: { '/portal/context': crmCtx() } });
    await page.goto('/today.html');
    await page.locator('.dds-nav .sec > button[data-sec="customers"]').click();
    const menu = page.locator('.dds-nav .sec:has(button[data-sec="customers"]) .menu');
    await expect(menu).toContainText('Quick actions');
    await expect(menu.locator('a.qa', { hasText: '+ New deal' })).toHaveAttribute('href', '/pipeline.html');
    await expect(menu.locator('a.qa', { hasText: '+ Contact' })).toHaveAttribute('href', '/contacts.html');
  });

  test('active item gets the underline treatment on each page (aria-current marks it)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the flat bar is hidden on phones');
    await installApp(page, { api: { '/portal/context': crmCtx() } });
    // a single-link section: Inbox is the active flat item on inbox.html
    await page.goto('/inbox.html');
    await expect(page.locator('.dds-nav .sec.active > a[data-href="/inbox.html"]')).toHaveAttribute('aria-current', 'page');
    // a multi-item section: contacts.html lights the Customers item (child match)
    await page.goto('/contacts.html');
    await expect(page.locator('.dds-nav .sec.active > button[data-sec="customers"]')).toHaveAttribute('aria-current', 'true');
    // the record page is never IN the nav — it still lights Customers
    await page.goto('/crm.html?client_id=c-1');
    await expect(page.locator('.dds-nav .sec.active > button[data-sec="customers"]')).toBeVisible();
    // …and only ONE item is ever lit
    await expect(page.locator('.dds-nav .sec.active')).toHaveCount(1);
  });

  test('a ⌘K record selection lands in the Customers caret as a Recent record', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the caret dropdown is a desktop surface');
    await installApp(page, { api: {
      '/portal/context': crmCtx(),
      '/crm/search': { data: { results: [{ label: 'Lea Chan', href: '/crm.html?client_id=c-lea', sub: 'Customer' }] } },
      // the record page renders the SAME name into #pagehead — shell.js's
      // trackCrmRecent poll (the second recents write path) then agrees with the
      // palette write byte-for-byte, so the entry is deterministic however the
      // poll races the assertions below.
      '/crm/record': { data: { header: { name: 'Lea Chan', status: 'customer' }, sections: { details: true }, identity: {} } },
    } });
    await page.goto('/today.html');
    await expect(page.locator('#dds-search')).toBeVisible();
    await page.keyboard.press('Control+k');
    const pal = page.locator('.dds-palette');
    await pal.locator('input').fill('lea');
    const rec = pal.locator('.res[data-rec-label="Lea Chan"]');
    await expect(rec).toBeVisible();
    await rec.click();                                        // selecting caches the record…
    await page.waitForURL('**/crm.html**');
    const cached = await page.evaluate(() => localStorage.getItem('dds-recent-records') || '');
    expect(cached).toContain('Lea Chan');
    // …and the Customers caret now shows it under "Recent"
    await page.goto('/today.html');
    await page.locator('.dds-nav .sec > button[data-sec="customers"]').click();
    const menu = page.locator('.dds-nav .sec:has(button[data-sec="customers"]) .menu');
    await expect(menu).toContainText('Recent');
    await expect(menu.locator('a.rec', { hasText: 'Lea Chan' })).toHaveAttribute('href', '/crm.html?client_id=c-lea');
  });

  // item 44 (Nov 9 2026): jump between sites from inside one, like Wix's All Sites switcher
  test('item 44 — Switch site on the client card lists every site with a search box; a pick opens that site’s home; All sites in one click', async ({ page }) => {
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    const rows = [
      { site_id: CLIENT, name: 'Joe’s Plumbing', address: 'https://joes.example', domain: 'joes.example', state: 'live', state_words: 'Live', tags: ['trades'] },
      { site_id: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', name: 'Bistro Nine', address: 'https://bistro.example', domain: 'bistro.example', state: 'live', state_words: 'Live', tags: ['restaurant'] },
      { site_id: 'cccccccc-3333-4333-8333-cccccccccccc', name: 'Cafe Eleven', address: '', domain: null, state: 'not_live', state_words: 'Not live yet', tags: [] },
    ];
    const scopes: string[] = [];
    await installApp(page, { api: { '/portal/context': { data: { ...crmCtx().data, is_agency: true, scope: { site_id: CLIENT, name: 'Joe’s Plumbing' } } } } });
    await page.route(/\/functions\/v1\/presence\/agency\/sites$/, (route) => { scopes.push(route.request().headers()['x-dds-scope-site'] ?? ''); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: rows, partial: false, can_open: true }) }); });
    await page.goto(`/today.html?client=${CLIENT}`);
    const bar = page.locator('#dds-ctxbar');
    const sw = bar.locator('#dds-site-switch');
    await expect(sw).toHaveText('Switch site');
    await expect(bar.locator('a')).toHaveText(['Back to studio']);      // the way out is unchanged
    await sw.click();
    const pop = page.locator('#dds-sites-pop');
    await expect(pop).toBeVisible();
    await expect(sw).toHaveAttribute('aria-expanded', 'true');
    await expect(pop.locator('#dds-sites-q')).toBeFocused();
    await expect(pop.locator('.list a.row')).toHaveCount(3);
    await expect(pop.locator('.list a.row.now')).toContainText('Joe’s Plumbing');
    await expect(pop.locator('.list a.row.now')).toContainText('here now');
    await expect(pop.locator('.list a.row').nth(1)).toHaveAttribute('href', '/today.html?client=bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb');   // a site’s own home, as the Sites page opens it
    await expect(pop.locator('.list a.row').nth(2)).toContainText('No address yet · Not live yet');
    await expect(pop.locator('a.row.all')).toHaveAttribute('href', '/sites.html');
    // the list is the studio’s, read at studio level; the client’s Overview reads the same
    // route for its website panel (PR 226), so count by level, not by number
    expect(scopes.length).toBeGreaterThan(0); expect(new Set(scopes)).toEqual(new Set(['']));
    await pop.locator('#dds-sites-q').fill('bist');
    await expect(pop.locator('.list a.row')).toHaveCount(1);
    await expect(pop.locator('.list a.row')).toContainText('Bistro Nine');
    await pop.locator('#dds-sites-q').fill('zzz');
    await expect(pop.locator('.list .muted')).toHaveText('No site matches that.');
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
    await expect(sw).toBeFocused();
    await expect(sw).toHaveAttribute('aria-expanded', 'false');
    // a second open reuses the list: no new read
    const readsBefore = scopes.length;
    await sw.click();
    await expect(page.locator('#dds-sites-pop .list a.row')).toHaveCount(3);
    expect(scopes.length).toBe(readsBefore);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#dds-sites-pop')).toHaveCount(0);
    // the account menu: All sites, one click
    await page.locator('#dds-profile').click();
    await expect(page.locator('#dds-all-sites')).toHaveAttribute('href', '/sites.html');
  });

  test('item 44 — the switcher is honest when the list won’t load, and never shows at studio level or to an owner', async ({ page }) => {
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    await installApp(page, { api: { '/portal/context': { data: { ...crmCtx().data, is_agency: true, scope: { site_id: CLIENT, name: 'Joe’s Plumbing' } } } } });
    await page.route(/\/functions\/v1\/presence\/agency\/sites$/, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto(`/today.html?client=${CLIENT}`);
    await page.locator('#dds-site-switch').click();
    await expect(page.locator('#dds-sites-pop .list .muted')).toHaveText('Couldn’t load your sites just now.');
    await expect(page.locator('#dds-sites-pop a.row.all')).toHaveAttribute('href', '/sites.html');   // the Sites page still says what it can
    await installApp(page, { api: { '/portal/context': { data: { ...crmCtx().data, is_agency: false, scope: null } } } });
    await page.goto('/today.html');
    await expect(page.locator('#dds-site-switch')).toHaveCount(0);
    await page.locator('#dds-profile').click();
    await expect(page.locator('#dds-all-sites')).toHaveCount(0);
  });

  // Phase 1 overhaul: drilled into a client, a CONTEXT CARD says so (a colored
  // band under the top bar on phones). At studio level there is none.
  test('P1 — the client context bar shows when scoped, never at studio level', async ({ page }, testInfo) => {
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    await installApp(page, { api: {
      '/portal/context': { data: { ...crmCtx().data, is_agency: true, scope: { site_id: CLIENT, name: 'Joe’s Plumbing' } } },
    } });
    await page.goto(`/today.html?client=${CLIENT}`);
    const bar = page.locator('#dds-ctxbar');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('Joe’s Plumbing');
    // Oct 2026 nav cut: the record, their Today and their website are the client's own menu items
    // (Record · Overview · Website) — the card keeps WHO and the way out
    await expect(bar.locator('a')).toHaveText(['Back to studio']);   // item 96: Switch client and Exit to studio both opened Home
    await expect(bar.locator('a', { hasText: 'Back to studio' })).toHaveAttribute('href', '/agency.html');   // the studio home lists every client
    // nothing hides under the chrome: on the sidebar layouts (≥761px) the body
    // is pushed RIGHT past the column the bar sits in; on the top-bar layouts
    // it is pushed DOWN past BOTH bars
    const side = await page.evaluate(() => document.documentElement.classList.contains('dds-side') && window.innerWidth >= 761);
    if (side) {
      const left = await page.locator('body').evaluate((b) => parseFloat(getComputedStyle(b).paddingLeft));
      const barRight = await bar.evaluate((e) => e.getBoundingClientRect().right);
      expect(left).toBeGreaterThanOrEqual(barRight - 1);
    } else {
      const top = await page.locator('body').evaluate((b) => parseFloat(getComputedStyle(b).paddingTop));
      const barBottom = await bar.evaluate((e) => e.getBoundingClientRect().bottom);
      expect(top).toBeGreaterThanOrEqual(barBottom - 1);
    }
    // studio level (no scope) → no bar
    await installApp(page, { api: { '/portal/context': { data: { ...crmCtx().data, is_agency: true, scope: null } } } });
    await page.goto('/today.html');
    await expect(page.locator('#dds-shell .dds-brand')).toBeVisible();
    await expect(page.locator('#dds-ctxbar')).toHaveCount(0);
  });

  test('a Recent record is exempt from scope-carry — it navigates exactly as stored', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the caret dropdown is a desktop surface');
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    await installApp(page, { api: {
      '/portal/context': { data: { ...crmCtx().data, is_agency: true, scope: { site_id: CLIENT, name: 'Joe’s Plumbing' } } },
    } });
    // an UNSCOPED recent (cached while not drilled in) — must stay unscoped
    await page.addInitScript(() => localStorage.setItem('dds-recent-records',
      JSON.stringify([{ label: 'Nina Okafor', href: '/crm.html?contact=7', at: 1 }])));
    await page.goto(`/today.html?client=${CLIENT}`);
    await page.locator('.dds-nav .sec > button[data-sec="customers"]').click();
    const menu = page.locator('.dds-nav .sec:has(button[data-sec="customers"]) .menu');
    await expect(menu.locator('a.rec', { hasText: 'Nina Okafor' })).toBeVisible();
    // flush the scope-carry MutationObserver pass (rAF-debounced) before the
    // exactness assertion — the rewrite, if it ever happened, happens there
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    // the recent's href is EXACTLY the stored one — no client= appended…
    await expect(menu.locator('a.rec', { hasText: 'Nina Okafor' })).toHaveAttribute('href', '/crm.html?contact=7');
    // …while regular nav links DO carry the drill-in scope
    await expect(menu.locator('a', { hasText: 'Contacts' }).first()).toHaveAttribute('href', `/contacts.html?client=${CLIENT}`);
  });

  test('corrupt recents storage (invalid JSON) never breaks the shell or the caret', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the caret dropdown is a desktop surface');
    await installApp(page, { api: { '/portal/context': crmCtx() } });
    await page.addInitScript(() => localStorage.setItem('dds-recent-records', 'not json {{{'));
    await page.goto('/today.html');
    await page.locator('.dds-nav .sec > button[data-sec="customers"]').click();
    const menu = page.locator('.dds-nav .sec:has(button[data-sec="customers"]) .menu');
    await expect(menu).toContainText('Quick actions');       // the menu still opens fine
    await expect(menu.locator('a.rec')).toHaveCount(0);      // no recent rendered
  });

  test('a hostile recents entry (javascript: href) is filtered out, never rendered', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the caret dropdown is a desktop surface');
    await installApp(page, { api: { '/portal/context': crmCtx() } });
    await page.addInitScript(() => localStorage.setItem('dds-recent-records',
      JSON.stringify([{ label: 'x', href: 'javascript:alert(1)' }])));
    await page.goto('/today.html');
    await page.locator('.dds-nav .sec > button[data-sec="customers"]').click();
    const menu = page.locator('.dds-nav .sec:has(button[data-sec="customers"]) .menu');
    await expect(menu).toContainText('Quick actions');
    await expect(menu.locator('a.rec')).toHaveCount(0);
    const hrefs = await menu.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href') || ''));
    expect(hrefs.some((h) => h.trim().toLowerCase().startsWith('javascript:'))).toBe(false);
  });

  test('sign out clears the cached recent records (PII on shared machines)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'one width is enough for a storage check');
    await installApp(page);
    // seed ONCE (init scripts re-run on every navigation — an unguarded seed
    // would re-plant the key on the post-signout door page and mask the fix)
    await page.addInitScript(() => {
      if (sessionStorage.getItem('dds-e2e-recents-seeded')) return;
      sessionStorage.setItem('dds-e2e-recents-seeded', '1');
      localStorage.setItem('dds-recent-records', JSON.stringify([{ label: 'Lea Chan', href: '/crm.html?contact=7', at: 1 }]));
    });
    await page.goto('/today.html');
    await page.locator('#dds-profile').click();
    await page.locator('#dds-signout').click();
    // the key is removed synchronously in the click handler, before the redirect;
    // same-origin storage survives navigation, so it stays gone despite it. Poll
    // tolerantly — the sign-out redirect can destroy the evaluation context.
    await expect.poll(async () => {
      try { return await page.evaluate(() => localStorage.getItem('dds-recent-records')); }
      catch { return 'navigating'; }
    }).toBeNull();
  });

  // builder item 428: the Menu is the phone bar's now (beside the sidebar there is none), and its
  // sheet covers the page while it is open, so the bell can only come first
  test('layers are mutually exclusive: opening the Menu closes the bell', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'one width is enough');
    await page.setViewportSize({ width: 390, height: 844 });
    await installApp(page);
    await page.goto('/today.html');
    const menu = page.locator('#dds-mbar-menu');
    const bell = page.locator('#dds-bell');
    const panel = page.locator('#dds-drawer');
    const bellPop = page.locator('.dds-pop[aria-label="Notifications"]');
    await bell.click();
    await expect(bellPop).toBeVisible();
    await expect(bell).toHaveAttribute('aria-expanded', 'true');
    await menu.click();                                      // opening the Menu…
    await expect(bellPop).toBeHidden();                      // …closes the bell
    await expect(bell).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
  });

  test('mobile: the bottom bar is an owner’s Home · Website · Inbox · Menu, and Menu is the mobile nav', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'phone-only behaviour');
    await installApp(page);
    await page.goto('/today.html');
    // builder item 165: Home · Website · Inbox (badge) · Menu
    const mbar = page.locator('#dds-mbar');
    await expect(mbar).toBeVisible();
    await expect(mbar.locator('a[href^="/today"]')).toContainText('Home');
    await expect(mbar.locator('a[href^="/presence"]')).toContainText('Website');
    await expect(mbar.locator('a[href^="/inbox"]')).toContainText('Inbox');
    await expect(mbar.locator('.mdot')).toHaveText('2');       // attention badge intact
    // the flat items hide; on a phone the bar's Menu is the one Menu
    await expect(page.locator('.dds-nav')).toBeHidden();
    await expect(page.locator('#dds-waffle')).toBeHidden();
    // Menu opens the SAME full-capability panel the burger sheet used to hold
    await mbar.locator('#dds-mbar-menu').click();
    const panel = page.locator('#dds-drawer');
    await expect(panel).toBeVisible();
    for (const label of ['Today', 'Website', 'Customers', 'Pipeline', 'Projects', 'Inbox', 'Files', 'Analytics', 'Settings']) {
      await expect(panel).toContainText(label);
    }
    for (const gone of ['Business info', 'Visual Studio', 'Contacts', 'Help']) await expect(panel).not.toContainText(gone);   // ⌘K-only since the cut
    // Escape closes the sheet and hands focus back to the control that opened it
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(mbar.locator('#dds-mbar-menu')).toBeFocused();
    await expect(mbar.locator('#dds-mbar-menu')).toHaveAttribute('aria-expanded', 'false');
    // Menu toggles it open and closed again (aria-expanded tracks)
    await mbar.locator('#dds-mbar-menu').click();
    await expect(panel).toBeVisible();
    await mbar.locator('#dds-mbar-menu').click();
    await expect(panel).toBeHidden();
  });
});

// ── Touch: a tap must reach the item it lands on ─────────────────────────────
// Eric's iPhone report: the menu opened, but tapping any item closed it and
// navigated nowhere — the tap fell through to the page underneath. No spec in
// this suite ever exercised touch (`grep -rn "\.tap(" tests/e2e/` was empty)
// and none ever ACTIVATED a drawer item, which is exactly how it shipped.
//
// Chromium focuses a link on tap, so `.tap()` alone cannot reproduce it;
// installIosFocusSemantics() supplies the one WebKit behaviour that can — a tap
// blurs the focused element and focuses nothing, so panel `focusout` handlers
// see a null relatedTarget mid-tap. See tests/e2e/helpers/ios-focus.ts.
test.describe('iOS tap semantics — tapping a menu item navigates', { tag: '@touch' }, () => {
  // builder item 165: a phone has one Menu, the bottom bar's (the top bar's hides there)
  for (const opener of ['#dds-mbar-menu']) {
    test(`mobile: the drawer opened by ${opener} navigates when an item is tapped`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'touch + the phone sheet');
      await installApp(page);
      await installIosFocusSemantics(page);
      await page.goto('/today.html');
      const panel = page.locator('#dds-drawer');
      await page.locator(opener).tap();
      await expect(panel).toBeVisible();
      const link = panel.locator('a[href^="/inbox.html"]').first();
      await expect(link).toBeVisible();
      await link.tap();
      // the ONE assertion the old specs never made: the tap DESTINATION opens
      await page.waitForURL(/\/inbox\.html/, { timeout: 7_000 });
      expect(new URL(page.url()).pathname).toBe('/inbox.html');
    });
  }

  test('mobile: the drawer stays open when a tap blurs into nothing (null relatedTarget)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'touch + the phone sheet');
    await installApp(page);
    await installIosFocusSemantics(page);
    await page.goto('/today.html');
    const panel = page.locator('#dds-drawer');
    await page.locator('#dds-mbar-menu').tap();
    await expect(panel).toBeVisible();
    // the exact iOS moment: focus leaves with relatedTarget === null
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(panel).toBeVisible();
    await expect(page.locator('#dds-mbar-menu')).toHaveAttribute('aria-expanded', 'true');
  });

  test('mobile: the drawer’s LAST row clears the bottom bar and is tappable', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the bottom bar is phones-only');
    await installApp(page, { api: { '/portal/context': longNavCtx() } });
    await installIosFocusSemantics(page);
    await page.goto('/today.html');
    expect(page.viewportSize()!.width).toBeLessThanOrEqual(390);
    // the one-time page hint floats above the sheet (z 2147483001, bottom 84px)
    // and would answer the hit-test instead of the row — same dance today.spec
    // does. Dismiss it so this test measures the BAR overlap and nothing else.
    await page.locator('.dds-hint').getByRole('button', { name: 'Got it' }).click();
    await expect(page.locator('.dds-hint')).toHaveCount(0);   // it fades for 200ms before it goes
    const panel = page.locator('#dds-drawer');
    await page.locator('#dds-mbar-menu').tap();
    await expect(panel).toBeVisible();
    // this nav is longer than the sheet — the last row is only reachable by
    // scrolling, which is where the bottom bar used to sit on top of it
    const last = panel.locator('.g a').last();
    await expect(last).toHaveAttribute('href', /\/help\.html/);
    await last.scrollIntoViewIfNeeded();
    // hit-test the row's own centre point: it must be the row, not #dds-mbar
    const hit = await last.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { isSelf: t === el, inBar: !!(t as Element | null)?.closest('#dds-mbar') };
    });
    expect(hit.inBar).toBe(false);
    expect(hit.isSelf).toBe(true);
    await last.tap();
    await page.waitForURL(/\/help\.html/, { timeout: 7_000 });
  });

  test('tablet: a .dds-nav section item navigates when tapped', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'tablet', 'the flat bar shows ≥761px — and iPads have touch');
    await installApp(page, { api: { '/portal/context': crmCtx() } });
    await installIosFocusSemantics(page);
    await page.goto('/today.html');
    const btn = page.locator('.dds-nav .sec > button[data-sec="customers"]');
    const menu = page.locator('.dds-nav .sec:has(button[data-sec="customers"]) .menu');
    await btn.tap();
    await expect(menu).toBeVisible();
    await menu.getByRole('link', { name: 'Pipeline', exact: true }).tap();
    await page.waitForURL(/\/pipeline\.html/, { timeout: 7_000 });
    expect(new URL(page.url()).pathname).toBe('/pipeline.html');
  });
});

// ── Builder list item 47 (Nov 2026): notifications per site in the studio's bell ──
test.describe('item 47 — news per client site in the studio bell', () => {
  test('each update names the site and opens the right place inside it; asks stay in Needs you', async ({ page }) => {
    const needs = { data: {
      rows: [{ key: 'enquiry:1', kind: 'enquiry', site_id: 's1', client_id: 'c1', name: 'Bacchus Kitchen', what: 'an enquiry is waiting for a reply', when: 'Sent 2h ago', verb: 'Reply', href: '/inbox.html?client=s1' }],
      more: 0, rest: [], total: 1, snoozed: [], old: { count: 0, items: [] }, empty_line: '', partial: false, own_site: true, update_notices: [], snooze_ready: true,
      next_by_site: {}, next_by_client: {},
      news: [
        { id: 'n2', site_id: 's2', name: 'Harbor Dental', kind: 'traffic_spike', headline: 'A busy day: 48 page views yesterday', body: 'That’s about 3 times a usual day for harbordental.example. See where they came from on Analytics.', at: '2026-11-10T06:00:00Z', href: '/analytics.html?client=s2', tier: 'update' },
        { id: 'n1', site_id: 's1', name: 'Bacchus Kitchen', kind: 'site_published', headline: 'Published 3 changes', body: 'The website is live with the latest changes. Open it to see them.', at: '2026-11-09T20:00:00Z', href: '/presence.html?client=s1', tier: 'update' },
      ],
    } };
    await installApp(page, { api: { '/portal/context': { data: { ...crmCtx().data, is_agency: true, landing: '/agency.html', attention_count: 1, attention_stale: false, scope: null } }, '/agency/needs-you': needs } });
    await page.goto('/today.html');
    await page.locator('#dds-bell').click();
    const pop = page.locator('.dds-pop[aria-label="Notifications"]');
    await expect(pop).toBeVisible();
    // the ask first (Needs you), then the news per site, each named
    await expect(pop.locator('.row').first()).toContainText('Bacchus Kitchen — an enquiry is waiting for a reply');
    const spike = pop.locator('.row', { hasText: 'Harbor Dental — A busy day: 48 page views yesterday' });
    await expect(spike).toHaveAttribute('href', '/analytics.html?client=s2');
    await expect(spike).toHaveAttribute('data-tier', 'update');
    await expect(spike).toContainText('3 times a usual day');
    const pub = pop.locator('.row', { hasText: 'Bacchus Kitchen — Published 3 changes' });
    await expect(pub).toHaveAttribute('href', '/presence.html?client=s1');
    // the Updates tab keeps the news and drops the ask (the studio's own feed may add its own updates)
    await pop.locator('[role=tab][data-tab="update"]').click();
    await expect(pop.locator('.row', { hasText: 'Harbor Dental — A busy day' })).toHaveCount(1);
    await expect(pop.locator('.row', { hasText: 'Bacchus Kitchen — Published 3 changes' })).toHaveCount(1);
    await expect(pop.locator('.row', { hasText: 'an enquiry is waiting' })).toHaveCount(0);
    // the badge counts asks only
    await expect(page.locator('#dds-bell .dot')).toHaveText('1');
  });
});

// ── Batch A (post-redesign audit) — shell regressions ────────────────────────
test.describe('Batch A regressions — shell', () => {
  test('A3 — a FAILED feed read in the bell is honest, never "all caught up"', async ({ page }) => {
    await installApp(page);
    await page.route('**/functions/v1/presence/portal/feed', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/today.html');
    await page.locator('#dds-bell').click();
    const pop = page.locator('.dds-pop[aria-label="Notifications"]');
    await expect(pop).toContainText('We couldn’t check just now — try again in a moment.');
    await expect(pop).not.toContainText('You’re all caught up.');
  });

  test('A7 — --dds-p-deep is defined in all four theme blocks (dark = the deep-accent family value)', async ({ page }) => {
    await installApp(page);
    await page.goto('/today.html');
    const read = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dds-p-deep').trim());
    // explicit toggle blocks (the shell theme toggle stamps data-theme)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    expect(await read()).toBe('#d7c8fb');   // look refresh E (Nov 2026)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    expect(await read()).toBe('#3d2185');
    // OS-scheme blocks (no explicit toggle)
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await read()).toBe('#d7c8fb');   // look refresh E (Nov 2026)
    await page.emulateMedia({ colorScheme: 'light' });
    expect(await read()).toBe('#3d2185');
  });
});

// ── B4 — the bell badge refreshes when the tab comes back ────────────────────
// CTX.attention_count was baked in at page load and only moved on navigation, so
// a client message could arrive, email the operator, and the badge still read
// stale while the tab sat open — the email beat the badge. The shell now
// re-reads /portal/context on visibilitychange (the ONE endpoint that produces
// the count), throttled to at most once per 60s, and NEVER polls: a background
// tab must not generate traffic forever.
test.describe('B4 — attention badge freshness', () => {
  /** Fixture context with a settable attention_count. */
  const ctxWith = (attention_count: number) => ({ data: {
    site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
    edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true,
    capabilities: ['edit', 'publish', 'view_all'], landing: '/today.html', attention_count, nav: STUDIO_NAV,
  } });

  /** Route /portal/context through a counter whose payload the test can swap. */
  async function contextProbe(page: import('@playwright/test').Page, initial: number, nav?: unknown[]) {
    const state = { count: initial, hits: 0, status: 200 };
    await page.route('**/functions/v1/presence/portal/context**', (route) => {
      state.hits++;
      if (state.status !== 200) return route.fulfill({ status: state.status, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      const body = ctxWith(state.count);
      if (nav) body.data.nav = nav as typeof body.data.nav;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    return state;
  }
  /** Background the tab, then bring it back — what a real tab-flip does. */
  const flipAway = (page: import('@playwright/test').Page) => page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const flipBack = (page: import('@playwright/test').Page) => page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  /** boot()'s own /portal/context read primes the 60s window, so every test that
   *  wants a refresh has to leave it first. Making that explicit here is half the
   *  point of the throttle. */
  const leaveTheThrottleWindow = (page: import('@playwright/test').Page) => page.clock.fastForward(61_000);

  test('returning to the tab re-reads the count and repaints the badge', async ({ page }) => {
    await installApp(page);
    const probe = await contextProbe(page, 2);
    await page.clock.install();
    await page.goto('/today.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('2');
    const afterBoot = probe.hits;

    probe.count = 7;                                   // a client message landed while the tab was away
    await leaveTheThrottleWindow(page);
    await flipAway(page);
    await flipBack(page);
    await expect(page.locator('#dds-bell .dot')).toHaveText('7');
    expect(probe.hits).toBe(afterBoot + 1);            // exactly ONE extra read
  });

  test('a count that drops to zero removes the badge', async ({ page }) => {
    await installApp(page);
    const probe = await contextProbe(page, 3);
    await page.clock.install();
    await page.goto('/today.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('3');
    probe.count = 0;
    await leaveTheThrottleWindow(page);
    await flipAway(page);
    await flipBack(page);
    await expect(page.locator('#dds-bell .dot')).toHaveCount(0);
  });

  test('throttled: a tab-flipper cannot hammer the endpoint (≤ once per 60s)', async ({ page }) => {
    await installApp(page);
    const probe = await contextProbe(page, 1);
    await page.clock.install();
    await page.goto('/today.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('1');
    const afterBoot = probe.hits;

    // boot primed the window: a flip RIGHT NOW buys nothing (the badge is fresh)
    probe.count = 4;
    await flipAway(page); await flipBack(page);
    await page.waitForTimeout(1);
    expect(probe.hits).toBe(afterBoot);
    await expect(page.locator('#dds-bell .dot')).toHaveText('1');

    // past the window, the next return DOES refresh — exactly once
    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await expect(page.locator('#dds-bell .dot')).toHaveText('4');
    expect(probe.hits).toBe(afterBoot + 1);

    // …and six more flips inside the new window buy nothing again
    probe.count = 99;
    for (let i = 0; i < 6; i++) { await flipAway(page); await flipBack(page); }
    await page.waitForTimeout(1);
    expect(probe.hits).toBe(afterBoot + 1);
    await expect(page.locator('#dds-bell .dot')).toHaveText('4');   // still the last good value

    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await expect(page.locator('#dds-bell .dot')).toHaveText('9+');  // 99 renders as 9+
    expect(probe.hits).toBe(afterBoot + 2);
  });

  test('no polling: a tab left open (foreground or background) generates no traffic', async ({ page }) => {
    await installApp(page);
    const probe = await contextProbe(page, 2);
    await page.clock.install();
    await page.goto('/today.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('2');
    const afterBoot = probe.hits;
    await flipAway(page);                       // backgrounded, and left alone
    await page.clock.fastForward(30 * 60_000);
    await page.waitForTimeout(1);
    expect(probe.hits).toBe(afterBoot);          // not one extra request — no interval exists
    await flipBack(page);                        // it takes a RETURN to spend a request
    await expect.poll(() => probe.hits).toBe(afterBoot + 1);
    await expect(page.locator('#dds-bell .dot')).toHaveText('2');
  });

  test('a failed refresh keeps the last good badge and never breaks the shell', async ({ page }) => {
    await installApp(page);
    const probe = await contextProbe(page, 5);
    await page.clock.install();
    await page.goto('/today.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('5');

    probe.status = 500;                          // the refresh read fails
    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await page.waitForTimeout(150);
    await expect(page.locator('#dds-bell .dot')).toHaveText('5');   // last good value survives

    // the shell is still fully alive after the failure
    await expect(page.locator('#dds-shell .dds-nav')).toContainText('Inbox');
    await page.locator('#dds-profile').click();
    await expect(page.locator('.dds-pop')).toContainText('Sign out');

    // …and a later, healthy return still recovers (the failure didn't wedge it)
    probe.status = 200; probe.count = 6;
    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await expect(page.locator('#dds-bell .dot')).toHaveText('6');
  });

  test('a malformed refresh payload never clears a good badge', async ({ page }) => {
    await installApp(page);
    await contextProbe(page, 6);
    await page.clock.install();
    await page.goto('/today.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('6');
    // 200 OK, but nothing usable in it
    await page.route('**/functions/v1/presence/portal/context**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null }) }));
    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await page.waitForTimeout(150);
    await expect(page.locator('#dds-bell .dot')).toHaveText('6');
    await expect(page.locator('#dds-shell .dds-nav')).toContainText('Inbox');
  });

  // ── the three claims B4 makes about HOW the refresh behaves ────────────────
  // Each of these was asserted only in prose before: the block was seven green
  // tests that all still passed with the behaviour removed.

  test('the 60s window is claimed BEFORE the request goes out (a tab-flipper cannot stack reads)', async ({ page }) => {
    await installApp(page);
    const probe = await contextProbe(page, 3);
    await page.clock.install();
    await page.goto('/today.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('3');
    const afterBoot = probe.hits;
    await leaveTheThrottleWindow(page);

    // Five flips inside ONE synchronous script. Nothing can await, so no `.then`
    // has run when the fifth fires. If the window were claimed in the callback
    // instead of before the request, all five would sail past the throttle check
    // and five reads would go out at once — precisely the stacking the throttle
    // exists to prevent, and precisely what the awaited flips in the test above
    // cannot see (each of those yields long enough for the callback to land).
    await page.evaluate(() => {
      for (let i = 0; i < 5; i++) {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
      }
    });
    await page.waitForTimeout(150);
    expect(probe.hits).toBe(afterBoot + 1);            // ONE read, not five
  });

  test('a FAILING endpoint waits out the full window — it is not retried on every flip', async ({ page }) => {
    await installApp(page);
    const probe = await contextProbe(page, 5);
    await page.clock.install();
    await page.goto('/today.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('5');
    const afterBoot = probe.hits;

    probe.status = 500;                                // every refresh from here fails
    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await expect.poll(() => probe.hits).toBe(afterBoot + 1);

    // Six more returns, each a full round-trip, still inside the same 60s window.
    // The window was claimed before the request, so a FAILED read has spent it
    // exactly like a successful one. Asserting the badge here proves nothing — a
    // 500 leaves the last good value whether the throttle held or not, which is
    // why the 500 test above cannot see this. Only the HIT COUNT can.
    for (let i = 0; i < 6; i++) { await flipAway(page); await flipBack(page); }
    await page.waitForTimeout(150);
    expect(probe.hits).toBe(afterBoot + 1);            // still ONE — the failure spent the window
    await expect(page.locator('#dds-bell .dot')).toHaveText('5');

    // …and the window still EXPIRES: a failure must throttle, never wedge shut.
    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await expect.poll(() => probe.hits).toBe(afterBoot + 2);

    probe.status = 200; probe.count = 9;
    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await expect(page.locator('#dds-bell .dot')).toHaveText('9');
  });

  test('the refresh does not disturb an open layer', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the flat bar is hidden on phones');
    await installApp(page);
    // a nav whose Website section is multi-item (the owner's is a plain item since the cut) — the caret is the layer under test
    const probe = await contextProbe(page, 2, CRM_NAV);
    await page.clock.install();
    await page.goto('/today.html');

    // A NAV SECTION DROPDOWN, not the profile popover. The popover is appended to
    // document.body (shell.js toggleProfile), so it survives a full re-render
    // either way and cannot tell paintBell() from render() — the layer a
    // re-render actually destroys is the one inside `root`, which is this.
    const btn = page.locator('.dds-nav .sec > button[data-sec="website"]');
    const menu = page.locator('.dds-nav .sec:has(button[data-sec="website"]) .menu');
    await btn.click();
    await expect(menu).toBeVisible();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');

    probe.count = 8;
    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await expect(page.locator('#dds-bell .dot')).toHaveText('8');   // the badge DID repaint
    await expect(menu).toBeVisible();                               // …and the open menu survived it
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.dds-nav .sec.open')).toHaveCount(1);

    // the body-level layer is undisturbed too (it always was — kept as the pair)
    await page.keyboard.press('Escape');
    await page.locator('#dds-profile').click();
    await expect(page.locator('.dds-pop')).toContainText('Sign out');
    probe.count = 4;
    await leaveTheThrottleWindow(page);
    await flipAway(page); await flipBack(page);
    await expect(page.locator('#dds-bell .dot')).toHaveText('4');
    await expect(page.locator('.dds-pop')).toContainText('Sign out');
  });
});

// ── Visual refresh: the sidebar's multi-item sections expand INLINE ──────────
// The boards show Website opened in place into its pages (Scheduled on the
// scheduled-changes board) with the current page lit, and the other sections
// folded. shell.js pins the section you are in open at render; shell.css lays
// the .menu out as an indented list inside the column. Same DOM, same popup
// contract (above); phones keep the top bar + drawer untouched.
const SIDE_NAV = [
  { key: 'today', label: 'Today', items: [{ key: 'today', label: 'Today', href: '/today.html' }] },
  { key: 'website', label: 'Website', items: [
    { key: 'content', label: 'Website', href: '/presence.html' },
    { key: 'business_info', label: 'Business info', href: '/presence.html#business' },
    { key: 'design', label: 'Design', href: '/presence.html#design' },
    { key: 'publish', label: 'Publish', href: '/presence.html#publish' },
    { key: 'history', label: 'History', href: '/presence.html#history' },
  ] },
  { key: 'customers', label: 'Customers', items: [
    { key: 'customers', label: 'Customers', href: '/customers.html' },
    { key: 'contacts', label: 'Contacts', href: '/contacts.html' },
    { key: 'broadcasts', label: 'Broadcasts', href: '/broadcasts.html' },
  ] },
  { key: 'pipeline', label: 'Pipeline', items: [{ key: 'pipeline', label: 'Pipeline', href: '/pipeline.html' }] },
  { key: 'inbox', label: 'Inbox', items: [{ key: 'inbox', label: 'Inbox', href: '/inbox.html' }] },
];
const sideCtx = () => ({ data: { ...crmCtx().data, nav: SIDE_NAV } });
const secOf = (page: import('@playwright/test').Page, key: string) => page.locator(`.dds-nav .sec:has(> button[data-sec="${key}"])`);

test.describe('Sidebar — inline sections (visual refresh)', () => {
  test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name === 'mobile', 'the sidebar shows ≥761px; phones keep the top bar + drawer'); });

  test('the section you are in starts expanded with its page lit; the others stay folded', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': sideCtx(), '/schedule': { data: { scheduled: [] } } } });
    // the website builder: Website open, its overview lit (schedule.html, the old
    // board for this, is retired — scheduling lives in the publish page)
    await page.goto('/presence.html');
    const website = secOf(page, 'website');
    await expect(website).toHaveClass(/\bopen\b/);
    await expect(website.locator('> button')).toHaveAttribute('aria-expanded', 'true');
    await expect(website.locator('.menu')).toBeVisible();
    await expect(website.locator('.menu a')).toHaveText(['Website', 'Business info', 'Design', 'Publish', 'History']);
    await expect(website.locator('.menu a.here')).toHaveText('Website');
    await expect(website.locator('.menu a.here')).toHaveAttribute('aria-current', 'page');
    await expect(secOf(page, 'customers')).not.toHaveClass(/\bopen\b/);
    await expect(secOf(page, 'customers').locator('.menu')).toBeHidden();
    await expect(page.locator('.dds-nav .sec.open')).toHaveCount(1);
    // the contacts roster: Customers open, Contacts lit, Website folded
    await page.goto('/contacts.html');
    const customers = secOf(page, 'customers');
    await expect(customers).toHaveClass(/\bopen\b/);
    await expect(customers.locator('.menu a.here')).toHaveText('Contacts');
    await expect(secOf(page, 'website')).not.toHaveClass(/\bopen\b/);
    await expect(secOf(page, 'website').locator('> button')).toHaveAttribute('aria-expanded', 'false');
    // Today: nothing to expand — every multi-item section folded
    await page.goto('/today.html');
    await expect(page.locator('.dds-nav .sec.open')).toHaveCount(0);
  });

  test('the expanded list sits INSIDE the column under its trigger — an inline list, not a flyout', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': sideCtx() } });
    await page.goto('/contacts.html');
    const customers = secOf(page, 'customers');
    const shell = (await page.locator('#dds-shell').boundingBox())!;
    const btn = (await customers.locator('> button').boundingBox())!;
    const menu = (await customers.locator('.menu').boundingBox())!;
    expect(menu.y).toBeGreaterThanOrEqual(btn.y + btn.height - 1);     // below the trigger…
    expect(menu.x + menu.width).toBeLessThanOrEqual(shell.x + shell.width + 1);   // …and inside the column
    // the next section (Pipeline) is pushed down below the list — real flow, not an overlay
    const pipeline = (await page.locator('.dds-nav .sec:has(> a[data-href="/pipeline.html"])').boundingBox())!;
    expect(pipeline.y).toBeGreaterThanOrEqual(menu.y + menu.height - 1);
  });

  test('a pinned section survives outside clicks and Tab-out; its trigger and Escape fold it; another section can open beside it', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': sideCtx() } });
    await page.goto('/contacts.html');
    const customers = secOf(page, 'customers');
    const btn = customers.locator('> button');
    await page.evaluate(() => document.body.click());        // outside click: the section you are in stays
    await expect(customers).toHaveClass(/\bopen\b/);
    // Tab from the trigger through every item and out: still open, focus not stolen
    await btn.focus();
    const n = await customers.locator('.menu a').count();
    for (let i = 0; i < n + 1; i++) await page.keyboard.press('Tab');
    await expect(customers).toHaveClass(/\bopen\b/);
    await expect(btn).not.toBeFocused();
    // a second section opens beside it (no accordion in the sidebar)…
    const website = secOf(page, 'website');
    await website.locator('> button').click();
    await expect(website).toHaveClass(/\bopen\b/);
    await expect(customers).toHaveClass(/\bopen\b/);
    // …and an outside click folds only the one you are NOT in
    await page.evaluate(() => document.body.click());
    await expect(website).not.toHaveClass(/\bopen\b/);
    await expect(customers).toHaveClass(/\bopen\b/);
    // Escape inside the pinned list folds it and returns focus to its trigger
    await btn.focus();
    await page.keyboard.press('ArrowDown');
    await expect(customers.locator('.menu a').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(customers).not.toHaveClass(/\bopen\b/);
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await expect(btn).toBeFocused();
    // its own trigger re-opens and folds it
    await btn.click();
    await expect(customers).toHaveClass(/\bopen\b/);
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await btn.click();
    await expect(customers).not.toHaveClass(/\bopen\b/);
  });

  test('tablet: a row of the expanded list navigates when tapped', { tag: '@touch' }, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'tablet', 'iPads show the sidebar and have touch');
    await installApp(page, { api: { '/portal/context': sideCtx() } });
    await installIosFocusSemantics(page);
    await page.goto('/contacts.html');
    const customers = secOf(page, 'customers');
    await expect(customers).toHaveClass(/\bopen\b/);
    await customers.locator('.menu').getByRole('link', { name: 'Broadcasts', exact: true }).tap();
    await page.waitForURL(/\/broadcasts\.html/, { timeout: 7_000 });
  });
});

// The shared a11y enhancer (the foot of shell.js) turns Enter/Space on a
// role="button" element, or a clickable <div onclick>, into a click — for the
// ones with no keyboard support of their own. A card that handles its own
// Enter/Space calls preventDefault and has already acted; the shell clicked it
// anyway, so one press opened Pipeline, Contacts, Projects and Files cards twice
// (Nov 2026). Each page's own check is in keyboard-opens-once.spec.ts.
test.describe('A11y enhancer — Enter and Space', () => {
  test('an element that handles its own Enter/Space acts once; one without still gets the shell’s click', async ({ page }) => {
    await installApp(page);
    await page.goto('/today.html');
    await page.waitForFunction(() => (window as unknown as { __ddsA11y?: boolean }).__ddsA11y === true);
    await page.evaluate(() => {
      const w = window as unknown as { __hits: Record<string, number> };
      w.__hits = { own: 0, plain: 0, attr: 0 };
      const add = (id: string) => { const d = document.createElement('div'); d.id = id; d.textContent = id; document.body.appendChild(d); return d; };
      const own = add('kb-own');
      own.setAttribute('role', 'button'); own.tabIndex = 0;
      own.addEventListener('click', () => { w.__hits.own++; });
      own.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); w.__hits.own++; } });
      const plain = add('kb-plain');
      plain.setAttribute('role', 'button'); plain.tabIndex = 0;
      plain.addEventListener('click', () => { w.__hits.plain++; });
      add('kb-attr').setAttribute('onclick', 'window.__hits.attr++');   // the enhancer gives it role and tabindex
    });
    const hits = () => page.evaluate(() => (window as unknown as { __hits: Record<string, number> }).__hits);
    await page.locator('#kb-own').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press(' ');
    expect((await hits()).own).toBe(2);   // one per press, not two
    await page.locator('#kb-plain').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press(' ');
    expect((await hits()).plain).toBe(2);
    const attr = page.locator('#kb-attr');
    await expect(attr).toHaveAttribute('role', 'button');
    await expect(attr).toHaveAttribute('tabindex', '0');
    await attr.focus();
    await page.keyboard.press('Enter');
    expect((await hits()).attr).toBe(1);
  });
});

// ── Nov 10 review, bug hunt group A ──
test.describe('App shell: the bug hunt fixes (A7, A11)', () => {
  test('A7 — the phone bar’s Inbox number follows the bell, up and down', async ({ page }) => {
    test.skip((page.viewportSize()?.width || 0) >= 761, 'the phone bar');
    await installApp(page);
    await page.goto('/settings.html');
    const dot = page.locator('#dds-mbar a[data-mbar="inbox"] .mdot');
    await expect(page.locator('#dds-mbar a[data-mbar="inbox"]')).toBeVisible();
    await page.evaluate(() => (window as unknown as { ddsBellSet: (n: number) => void }).ddsBellSet(4));
    await expect(dot).toHaveText('4');
    await page.evaluate(() => (window as unknown as { ddsBellSet: (n: number) => void }).ddsBellSet(12));
    await expect(dot).toHaveText('9+');
    await page.evaluate(() => (window as unknown as { ddsBellSet: (n: number) => void }).ddsBellSet(0));
    await expect(dot).toHaveCount(0);
  });

  test('A11 — opening the bell closes Switch site; the two never stack', async ({ page }) => {
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    const rows = [{ site_id: CLIENT, name: 'Joe’s Plumbing', address: 'https://joes.example', domain: 'joes.example', state: 'live', state_words: 'Live', tags: [] }];
    await installApp(page, { api: { '/portal/context': { data: { ...crmCtx().data, is_agency: true, scope: { site_id: CLIENT, name: 'Joe’s Plumbing' } } } } });
    await page.route(/\/functions\/v1\/presence\/agency\/sites$/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { sites: rows } }) }));
    await page.goto(`/today.html?client=${CLIENT}`);
    await page.locator('#dds-site-switch').click();
    await expect(page.locator('#dds-sites-pop')).toBeVisible();
    await page.locator('#dds-bell').click();
    await expect(page.locator('#dds-sites-pop')).toHaveCount(0);
    await expect(page.locator('#dds-site-switch')).toHaveAttribute('aria-expanded', 'false');
  });
});
