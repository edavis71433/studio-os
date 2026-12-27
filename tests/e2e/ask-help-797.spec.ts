import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, ALL_FEATURES, STUDIO_NAV, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';
// the written help itself, so the pretend server answers as routes/help.ts does
import { answerHelp, helpAnswerFor, HELP_TOPICS, type HelpWhere } from '../../supabase/functions/presence/lib/help_assistant.ts';

// Builder item 797: Ask for help (Figma PC6veAy1hwHicCZCP5SS47, frames 1:172 and 1:366). The panel
// (ask-help.js) opens from window.ddsHelp.open(), which frame-r10's Ask for help button calls; it
// answers from the written help with steps, Show me and Take me there, or says it isn't sure and
// offers the closest answers; Send my question writes to a person. Show me (show-me.js) rings
// each press on the real page, carries on across a page change, and on a phone docks its tip at
// the foot and goes through the menu button.
type Body = { question?: string; where?: HelpWhere; page?: string; ask?: string; id?: string };
const sent: Body[] = [];
async function helpServer(page: Page) {
  sent.length = 0;
  await page.route('**/functions/v1/presence/help/ask', (route) => {
    const b = (route.request().postDataJSON() || {}) as Body;
    sent.push(b);
    const where = (['studio', 'client', 'site'].includes(String(b.where)) ? b.where : 'studio') as HelpWhere;
    const a = (b.id && helpAnswerFor(b.id, where)) || answerHelp(b.question || '', where);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...a, via: 'words', ai: { state: 'off', left_today: null, day_limit: 30, words: '' } } }) });
  });
}
/** Load ask-help.js as the menu's button does on its first press. */
async function loadAsk(page: Page) {
  await page.waitForFunction(() => typeof (window as unknown as { ddsApi?: unknown }).ddsApi === 'function');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const s = document.createElement('script'); s.src = '/ask-help.js'; s.onload = () => resolve(); s.onerror = () => reject(new Error('ask-help.js')); document.head.appendChild(s);
  }));
  await page.waitForFunction(() => typeof (window as unknown as { ddsHelp?: { open?: unknown } }).ddsHelp?.open === 'function');
}
const openAsk = (page: Page, q?: string) => page.evaluate((question) => (window as unknown as { ddsHelp: { open: (q?: string) => void } }).ddsHelp.open(question), q);
const panel = (page: Page) => page.locator('#dds-askhelp');
const tip = (page: Page) => page.locator('#dds-showme-tip');
/** The ring is drawn around the element, give or take its 5px margin. */
async function ringsAround(page: Page, sel: string) {
  return page.evaluate((s) => {
    const el = document.querySelector(s), ring = document.getElementById('dds-showme-ring');
    if (!el || !ring || ring.style.display === 'none') return false;
    const a = el.getBoundingClientRect(), b = ring.getBoundingClientRect();
    return Math.abs(a.left - b.left - 5) <= 2 && Math.abs(a.top - b.top - 5) <= 2 && Math.abs(a.width - b.width + 10) <= 2;
  }, sel);
}

const SID = '7b9c1d2e-3f40-4a51-8b62-7c8d9e0f1a2b';
// the helpers' menus are older than the real one: Sites, Invoices and Documents are added here
const item = (key: string, label: string, href: string) => ({ key, label, items: [{ key, label, href }] });
const MONEY = [item('invoices', 'Invoices', '/invoices.html'), item('documents', 'Documents', '/documents.html')];
const OWNER = { '/portal/context': { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/today.html', attention_count: 0, nav: [...STUDIO_NAV.slice(0, -3), ...MONEY, ...STUDIO_NAV.slice(-3)], plan_key: 'presence', upsell: null,
} } };
// a website the editor opens on (as business-details-127.spec.ts has it), so its own pages show
const sid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day, i) => ({ day, closed: i === 0, intervals: i === 0 ? [] : [{ open: '09:00', close: '17:00' }] }));
const EDITOR = {
  '/changes': { data: { count: 2, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/health': { data: {} }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/dev/customization': { data: { theme_tokens: {}, font_library: [] } },
  '/site': { data: {
    site: { id: sid(1), status: 'live', edition: 'presence', custom_domain: 'bakery.example', template_slug: 'restaurant-classic', last_published_at: '2026-07-01T00:00:00Z', netlify_site_id: 'n1' },
    identity: { business_name: 'Corner Bakery', tagline: 'Bread every morning', description: 'A small bakery.', short_description: '', phone: '(555) 010-0100', email: 'hello@bakery.example' },
    location: { address_line1: '1 Main St', city: 'Burbank', region: 'CA', postal_code: '91502', timezone: 'America/Los_Angeles', hours: WEEK, second_location: null },
    voice: {}, offerings: [], faqs: [], testimonials: [], posts: [],
  } },
};
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0,
  nav: [STUDIO_LEVEL_NAV[0], item('sites', 'Sites', '/sites.html'), ...STUDIO_LEVEL_NAV.slice(1, -2), ...MONEY, item('analytics', 'Analytics', '/analytics.html'), ...STUDIO_LEVEL_NAV.slice(-2)], scope: null,
} };
const STUDIO = {
  '/portal/context': STUDIO_CTX, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], client_messages: [], enquiries: [] } },
  '/agency/sites': { data: [{ site_id: SID, name: 'Harbor Bakery', address: 'harbor-bakery.example', domain: null, tags: [] }] },
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'owner@example.com', member_id: 'm1' } },
  '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } },
  '/agency/portfolio': { data: [] }, '/agency/kits': { data: [] }, '/studio/customers': { data: [] }, '/sales/my-tasks': { data: { partial: false, total: 0, items: [] } },
  '/notifications': { data: [], unread_count: 0 },
};

test.describe('Ask for help (builder 797)', () => {
  // the website fixture holds a date: the browser's clock is pinned (its timers still run)
  test.beforeEach(async ({ page }) => { await pinClock(page); });
  test('opens from window.ddsHelp.open, leaves shell-kit’s prompt alone, and answers with steps, Show me, Take me there and Send my question', async ({ page }) => {
    await installApp(page, { api: OWNER as never });
    await helpServer(page);
    await page.goto('/today.html');
    await loadAsk(page);
    // window.ddsAsk is shell-kit's prompt box: still a function, with nothing of Ask for help's on it
    expect(await page.evaluate(() => { const a = (window as unknown as { ddsAsk: { open?: unknown } }).ddsAsk; return typeof a + ':' + typeof a.open; })).toBe('function:undefined');
    await openAsk(page);
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Ask for help' })).toBeVisible();
    await expect(page.locator('#dds-ask-q')).toBeFocused();
    await expect(panel(page).locator('.chips button')).toHaveText(['Change opening hours', 'Send an invoice', 'Invite a teammate', 'Change a photo']);
    await page.locator('#dds-ask-q').fill('who owes me money');
    await page.locator('#dds-ask-go').click();
    await expect(panel(page).locator('.dds-ask-q')).toHaveText('who owes me money');
    await expect(panel(page).locator('.dds-ask-steps li')).toHaveText(['Press Invoices in the menu', 'Press Unpaid']);
    await expect(panel(page).getByRole('button', { name: 'Show me' })).toBeVisible();
    await expect(panel(page).getByRole('link', { name: 'Take me there' })).toHaveAttribute('href', '/invoices.html');
    expect(sent[sent.length - 1]).toMatchObject({ question: 'who owes me money', where: 'site', page: '/today.html', ask: 'press' });
    const mail = await panel(page).getByRole('link', { name: 'Send my question' }).getAttribute('href');
    expect(decodeURIComponent(String(mail))).toContain('My question: who owes me money');
    expect(decodeURIComponent(String(mail))).toContain('/today.html');
    expect(String(mail)).toMatch(/^mailto:support@davisdigitalstudio\.com\?/);
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
  });

  test('the foot says an AI helper may read the question; a Take me there that isn’t one of our pages draws nothing', async ({ page }) => {
    await installApp(page, { api: OWNER as never });
    await page.route('**/functions/v1/presence/help/ask', (route) => {
      const q = String((route.request().postDataJSON() || {}).question || '');
      const href = q === 'one' ? 'javascript:alert(1)' : q === 'two' ? '//elsewhere.example/x' : 'https://elsewhere.example/x';
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { matched: true, sure: true, id: 'x', question: 'X', answer: 'An answer.', lead: 'An answer.', steps: [{ text: 'One step' }], go: { href, label: 'Go' }, links: [{ href, label: 'Elsewhere' }], near: [], via: 'words', ai: { state: 'off', words: '' } } }) });
    });
    await page.goto('/today.html');
    await loadAsk(page);
    await openAsk(page);
    await expect(panel(page).locator('.foot')).toContainText('an AI helper reads your question to pick an answer');
    await expect(panel(page).locator('.foot')).toContainText('don’t type a customer’s details');
    for (const q of ['one', 'two', 'three']) {
      await page.locator('#dds-ask-q').fill(q);
      await page.locator('#dds-ask-go').click();
      await expect(panel(page).locator('.dds-ask-a')).toHaveText('An answer.');
      await expect(panel(page).getByRole('link', { name: 'Take me there' })).toHaveCount(0);
      await expect(panel(page).locator('.dds-ask-more a')).toHaveCount(0);
    }
  });

  test('not sure: it says so, offers the closest answers, and choosing one answers it', async ({ page }) => {
    await installApp(page, { api: OWNER as never });
    await helpServer(page);
    await page.goto('/today.html');
    await loadAsk(page);
    await openAsk(page, 'photo');
    await expect(panel(page).locator('.dds-ask-a')).toContainText('not sure');
    await panel(page).getByRole('button', { name: 'How do I add photos or fix alt text?' }).click();
    await expect(panel(page).locator('.dds-ask-steps li').first()).toHaveText('Press Files in the menu');
    expect(sent[sent.length - 1]).toMatchObject({ id: 'photos' });
  });

  test('a studio asking about one of its clients by name: the step names them, and Take me there opens their hours', async ({ page }) => {
    await installApp(page, { api: STUDIO as never });
    await helpServer(page);
    await page.goto('/agency.html');
    await loadAsk(page);
    await openAsk(page, 'how do I change the opening hours for Harbor Bakery?');
    await expect(panel(page).locator('.dds-ask-steps li').first()).toHaveText('Open Harbor Bakery’s website: press Sites, then Website on their card');
    await expect(panel(page).getByRole('link', { name: 'Take me there' })).toHaveAttribute('href', `/presence.html?client=${SID}#hours`);
    expect(sent[sent.length - 1]).toMatchObject({ where: 'studio', page: '/agency.html' });
  });

  test('Show me walks the presses: the ring and the dark tip, Step 1 of 4, across to the website, through a folded group, to Done', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'the phone has its own walk below');
    test.setTimeout(120_000);   // two pages and the editor's first draw
    await installApp(page, { api: { ...OWNER, ...EDITOR } as never });
    await helpServer(page);
    await page.goto('/today.html');
    await loadAsk(page);
    await openAsk(page, 'change my opening hours');
    await panel(page).getByRole('button', { name: 'Show me' }).click();
    await expect(panel(page)).toBeHidden();
    await expect(tip(page)).toBeVisible();
    await expect(tip(page).locator('.n')).toHaveText('Step 1 of 4');
    await expect(tip(page).locator('h2')).toHaveText('Press Website');
    await expect.poll(() => ringsAround(page, '#dds-shell a[data-href="/presence.html"]')).toBe(true);
    // pressing the ringed link is the step: the walk carries on in the website (shell.js loads show-me.js there)
    await page.locator('#dds-shell a[data-href="/presence.html"]').click();
    await page.waitForURL('**/presence.html');
    await expect(tip(page).locator('.n')).toHaveText('Step 2 of 4', { timeout: 15_000 });
    const business = '#nav button.navitem[data-view="business"]';
    if (!(await page.locator(business).isVisible())) {   // Site settings is folded: its own button first
      await expect(tip(page).locator('h2')).toHaveText(/^Open /);
      await tip(page).locator('h2').textContent();
      await page.locator('#nav .nav-fold > button.grp[aria-expanded="false"]').filter({ has: page.locator('xpath=..//button[@data-view="business"]') }).first().click();
    }
    await expect(tip(page).locator('h2')).toHaveText('Press Business details');
    await expect.poll(() => ringsAround(page, business)).toBe(true);
    await page.locator(business).click();
    await expect(tip(page).locator('.n')).toHaveText('Step 3 of 4');
    await expect(tip(page).locator('h2')).toHaveText('Change the hours here');
    await expect.poll(() => ringsAround(page, 'section.biz-card[aria-labelledby="bizHoursH"]')).toBe(true);
    await tip(page).getByRole('button', { name: 'Next' }).click();
    await expect(tip(page).locator('h2')).toHaveText('Press Publish');
    await expect.poll(() => page.evaluate(() => ['#btnPublish', '#dcBtnPublish', '#dockPublish'].find((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; }) || '')).not.toBe('');
    const shown = await page.evaluate(() => ['#btnPublish', '#dcBtnPublish', '#dockPublish'].find((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; })!);
    await expect.poll(() => ringsAround(page, shown)).toBe(true);
    await tip(page).getByRole('button', { name: 'Done' }).click();
    await expect(tip(page)).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem('dds-showme'))).toBeNull();
  });

  test('on a phone: the tip docks full width clear of the press, the menu button is shown first, and Stop ends it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'phone only');
    await installApp(page, { api: OWNER as never });
    await helpServer(page);
    await page.goto('/today.html');
    await loadAsk(page);
    await openAsk(page, 'who owes me money');
    await expect(panel(page)).toBeVisible();
    const box = await panel(page).boundingBox(), vp = page.viewportSize()!;
    expect(Math.round(box!.width)).toBeGreaterThanOrEqual(vp.width - 1);   // the whole screen
    await panel(page).getByRole('button', { name: 'Show me' }).click();
    await expect(tip(page)).toBeVisible();
    await expect(tip(page)).toHaveClass(/dock/);
    await expect(tip(page).locator('h2')).toHaveText('Open the menu');
    await expect.poll(() => ringsAround(page, '#dds-mbar-menu')).toBe(true);
    const t = (await tip(page).boundingBox())!, m = (await page.locator('#dds-mbar-menu').boundingBox())!;
    expect(t.width).toBeGreaterThan(vp.width - 40);   // docked across the screen
    expect(t.y + t.height <= m.y || m.y + m.height <= t.y).toBe(true);   // never over the button it points at
    for (const b of await tip(page).locator('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.locator('#dds-mbar-menu').click();
    await expect(tip(page).locator('h2')).toHaveText('Press Invoices');
    await expect.poll(() => ringsAround(page, '#dds-drawer a[href^="/invoices.html"]')).toBe(true);
    await tip(page).getByRole('button', { name: 'Stop' }).click();
    await expect(tip(page)).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem('dds-showme'))).toBeNull();
  });

  test('item 860: Show me walks to the Import button on Contacts, on a computer and a phone', async ({ page }, testInfo) => {
    const small = testInfo.project.name === 'mobile';
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/studio/customers': { data: [] }, '/sales/contacts': { data: [], total: 0 }, '/sales/contacts/fields': { data: [], max: 5 } } as never });
    await helpServer(page);
    await page.goto('/customers.html');
    await loadAsk(page);
    await openAsk(page, 'import my contacts');
    await expect(panel(page).locator('.dds-ask-q')).toHaveText('import my contacts');
    await expect(panel(page).locator('.dds-ask-steps li')).toHaveCount(4);
    await panel(page).getByRole('button', { name: 'Show me' }).click();
    // it starts on Customers, so the menu press is done: the People tab, then the link to Contacts
    await expect(tip(page).locator('h2')).toHaveText('Press People');
    await expect.poll(() => ringsAround(page, '#tabPeople')).toBe(true);
    await page.locator('#tabPeople').click();
    await expect(tip(page).locator('h2')).toHaveText('Press Add or edit people');
    await page.getByRole('link', { name: 'Add or edit people' }).click();
    await page.waitForURL('**/contacts.html*');
    await expect(tip(page).locator('h2')).toHaveText('Press Import');
    await expect.poll(() => ringsAround(page, small ? 'header.dds-ph .dds-ph-dots' : '#importCsv')).toBe(true);
    if (small) await page.locator('header.dds-ph .dds-ph-dots').click();
    await page.locator('#importCsv').click();
    // the sheet says the rest in its own words, so the walk ends there
    await expect(page.locator('#csvZone')).toContainText('Choose an Excel file (.xlsx) or a CSV');
    await expect(tip(page)).toHaveCount(0);
  });

  test('every menu press the answers point at is on the page, for a business and for a studio', async ({ page }) => {
    const menuTargets = (where: HelpWhere) => [...new Set(HELP_TOPICS.flatMap((t) => (helpAnswerFor(t.id, where)?.steps || []).flatMap((s) => (s.marks || []).filter((m) => m.page === '*' && /data-href=/.test(m.target)).map((m) => m.target))))];
    await installApp(page, { api: OWNER as never });
    await page.goto('/today.html');
    await page.waitForFunction(() => !!document.querySelector('#dds-shell a[data-href]'));
    const missingSite = await page.evaluate((sels) => sels.filter((s) => !document.querySelector(s)), menuTargets('site'));
    expect(missingSite).toEqual([]);
    await installApp(page, { api: STUDIO as never });
    await page.goto('/agency.html');
    await page.waitForFunction(() => !!document.querySelector('#dds-shell a[data-href]'));
    const missingStudio = await page.evaluate((sels) => sels.filter((s) => !document.querySelector(s)), menuTargets('studio'));
    expect(missingStudio).toEqual([]);
  });

  test('the Help page’s own box gives the same answers, with Show me and Take me there', async ({ page }) => {
    await installApp(page, { api: OWNER as never });
    await helpServer(page);
    await page.goto('/help.html');
    await page.waitForFunction(() => typeof (window as unknown as { ddsHelp?: { answer?: unknown } }).ddsHelp?.answer === 'function');
    await page.getByLabel('Ask a question').fill('change my opening hours');
    await page.getByRole('button', { name: 'Ask' }).click();
    await expect(page.locator('#ans .dds-ask-steps li')).toHaveCount(4);
    await expect(page.locator('#ans').getByRole('button', { name: 'Show me' })).toBeVisible();
    await expect(page.locator('#ans').getByRole('link', { name: 'Take me there' })).toHaveAttribute('href', '/presence.html#hours');
    await expect(page.locator('#ans').getByRole('link', { name: /Step by step, with a picture/ })).toHaveAttribute('href', '#how-hours');
    expect(sent[sent.length - 1]).toMatchObject({ question: 'change my opening hours', ask: 'press', page: '/help.html' });
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious or critical axe findings on the Help page with an answer drawn (${scheme})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name === 'tablet', 'desktop and phone');
      test.setTimeout(60_000);   // axe reads the whole page
      await page.emulateMedia({ colorScheme: scheme });
      await installApp(page, { api: OWNER as never });
      await helpServer(page);
      await page.goto('/help.html');
      await page.waitForFunction(() => typeof (window as unknown as { ddsHelp?: { answer?: unknown } }).ddsHelp?.answer === 'function');
      await page.getByLabel('Ask a question').fill('who owes me money');
      await page.getByRole('button', { name: 'Ask' }).click();
      await expect(page.locator('#ans .dds-ask-steps li')).toHaveCount(2);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
    });
    test(`no serious or critical axe findings in the panel and the tip (${scheme})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name === 'tablet', 'desktop and phone');
      test.setTimeout(60_000);   // two axe reads
      await page.emulateMedia({ colorScheme: scheme });
      await installApp(page, { api: OWNER as never });
      await helpServer(page);
      await page.goto('/today.html');
      await loadAsk(page);
      await openAsk(page, 'who owes me money');
      await expect(panel(page).locator('.dds-ask-steps li')).toHaveCount(2);
      const inPanel = await new AxeBuilder({ page }).include('#dds-askhelp').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(inPanel.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
      await panel(page).getByRole('button', { name: 'Show me' }).click();
      await expect(tip(page)).toBeVisible();
      const inTip = await new AxeBuilder({ page }).include('#dds-showme-tip').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(inTip.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
    });
  }
});

// PR 719 made Home read only the clients' sites for a teammate whose role reaches no further
// (reach 'website' or 'none'). The bell's empty Needs you tab says what it read, as Home does, so
// a Designer is never told nothing needs them when the studio's to-dos and money weren't read.
test.describe('The bell’s empty Needs you follows Home’s reach (PR 719)', () => {
  const EMPTY = (reach: string) => ({ data: { rows: [], rest: [], more: 0, total: 0, empty_line: '', partial: false, reach, news: [], next_by_site: {}, next_by_client: {}, client_sites: [] } });
  for (const [who, reach] of [['an owner', 'full'], ['a Designer', 'website']] as const) {
    test(`${who}: the empty Needs you tab says what was read`, async ({ page }) => {
      await installApp(page, { api: { ...STUDIO, '/agency/needs-you': EMPTY(reach) } as never });
      await page.goto('/agency.html');
      await page.locator('#dds-bell').click();
      const pop = page.locator('.dds-bell-pop');
      await pop.getByRole('tab', { name: 'Needs you' }).click();
      if (reach === 'full') {
        await expect(pop.locator('.body')).toHaveText('Nothing needs you right now.');
      } else {
        await expect(pop.locator('.body')).toContainText('Nothing on your clients’ sites needs you right now.');
        await expect(pop.locator('.body')).toContainText('To-dos and the studio’s money aren’t shown here.');
      }
    });
  }
});
