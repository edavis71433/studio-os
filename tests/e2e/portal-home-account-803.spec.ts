import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder items 803 and 790, and the portal's bar (round ten, Dec 19 2026). Approved drawing: Figma
// PC6veAy1hwHicCZCP5SS47, frame 2:519 (the portal on a phone).
//  · On a phone what needs them comes first: Needs you, then the website's line as a card (no frames),
//    then "What would you like to do?". The ease-of-use review (Dec 15) found the website picture filled
//    the first screen and pushed Needs you below it.
//  · Home has "What would you like to do?": Ask for a change (explained only in Help before), Pay a bill,
//    Ask for a call, Send a file. A job the studio turned off isn't offered.
//  · The bar is Home, Messages, Documents, Ask, Account. Ask holds the answers, Ask a question when the
//    studio turned it on, and Write to your studio; Account holds the people on the account, the password,
//    two-step sign-in and Sign out, which sat at the foot of Help.
//  · The signed-out page doesn't offer "Sign out".
//  · 790: a website on its own host with no address on file says so plainly: never "Your website is live",
//    never a Live pill, never "on its way".
// Made-up names only.

const PID = '11111111-1111-4111-8111-111111111111';
const STUDIO_SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const STUDIO = { name: 'Marlow & Co', logo_url: null, accent: '#5b3fa0', is_default: false, site_id: STUDIO_SITE };
const PORTAL = { off: [] as string[], welcome: '', home_off: [] as string[], signin: { google: false, password: true }, reply: { within: 'within one business day', hours: '' } };
const ctx = (portal: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
  nav: [], studio: STUDIO, client_first_name: 'Maria', portal: { ...PORTAL, ...portal }, ...over,
} });
const TASKS = [
  { id: 'c1', title: 'Send back your project questionnaire', status: 'todo', client_action_required: true, source: 'checklist:questionnaire_returned', derived: {} },
  { id: 'c2', title: 'Send your content and photos', status: 'todo', client_action_required: true, source: 'checklist:content_received', derived: {} },
];
const INVOICE = { id: 'i1', name: 'Deposit', number: '#0001', amount: 500, status: 'open', due_date: '2099-07-20', pay_url: 'https://pay.example/i1' };
const BUILDING = { data: { published: false, month: null, search: null } };
const LIVE = { data: { published: true, elsewhere: false, site: { url: 'https://greenway.example', temporary: false, last_published_at: '2026-11-29T18:00:00Z' }, month: { visitors: 14, has_data: true, enquiries: 1, bookings: 0, taps: 3, sources: [] }, search: null } };
const NO_ADDRESS = { data: { published: false, elsewhere: true, no_address: true, month: null, search: null, site: { url: null, last_published_at: null } } };
const SUPPORT: Array<Record<string, unknown>> = [];
const API = (over: Record<string, unknown> = {}) => ({
  '/portal/context': ctx(),
  '/portal/feed': { data: { role: 'business_owner', moments: [{ id: 'mo1', headline: 'Your new photos are up', summary: 'Twelve photos, in place.', moment_type: 'good_news', created_at: '2026-12-18T17:00:00Z' }], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 },
  '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
  [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: TASKS, events: [], deliverables: [], approvals: [], surveys: [{ id: 'sv1', title: 'Project questionnaire' }], progress: { total: 2, done: 0, pct: 0 } } },
  [`/client/projects/${PID}/messages`]: { data: [] },
  '/client/billing': { data: { invoices: [INVOICE], summary: { open_count: 1, paid_count: 0 } } },
  '/client/documents': { data: { documents: [] } },
  '/client/reports': { data: { reports: [] } },
  '/client/faq': { data: { html: '', faq: { items: [] } } },
  '/client/kit': { data: null },
  '/client/ask': { data: { on: false } },
  '/client/portal-pages': { data: { pages: [], links: [] } },
  '/client/website-stats': BUILDING,
  '/client/website-thumb': { data: { html: '<html><body><h1>Fresh flowers daily</h1></body></html>', version: 'draft' } },
  '/client/book': { data: { site_id: STUDIO_SITE, open: false } },
  '/portal/members': { data: [] },
  '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
  // the Messages list and a request: a write here is Ask for a change's, kept for the test to read
  '/client/support': (sent: Record<string, unknown> | null) => {
    if (!sent) return { data: SUPPORT.map((r) => ({ ...r })) };
    const row = { id: 'dddddddd-0000-4000-8000-000000000001', subject: String(sent.subject || ''), status: 'open', project_id: sent.project_id || null, created_at: '2026-12-19T18:00:00Z', updated_at: '2026-12-19T18:00:00Z', sent };
    SUPPORT.push(row);
    return { data: row };
  },
  '/client/support/dddddddd-0000-4000-8000-000000000001': () => ({ data: { request: { ...(SUPPORT[0] || {}), body: String((SUPPORT[0]?.sent as Record<string, unknown> | undefined)?.body || '') }, messages: [] } }),
  ...over,
});
const phone = () => /mobile/.test(test.info().project.name);
const wide = () => /desktop/.test(test.info().project.name);
async function home(page: Page, over: Record<string, unknown> = {}) {
  await pinClock(page, '2026-12-19T18:00:00Z');
  await installApp(page, { api: API(over) });
  await page.goto('/client.html');
  await expect(page.locator('#needs-body .qcard')).toBeVisible();
}
const top = (page: Page, sel: string) => page.locator(sel).evaluate((e) => Math.round(e.getBoundingClientRect().top + scrollY));
const tabNames = (page: Page) => page.locator('#tabnav .tab[data-tab]').evaluateAll((els) => els.map((e) => (e.textContent || '').trim()));
async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ') + ' ' + n.html.slice(0, 120)).join(' | ')}`)).toEqual([]);
}

test.describe('builder 803: what needs them first, and what they came to do', () => {
  test.beforeEach(() => { SUPPORT.length = 0; });

  test('a phone: Needs you is on the first screen, then the website line as a card with no frames, then What would you like to do?', async ({ page }) => {
    test.skip(!phone(), 'the phone layout (Figma 2:519)');
    await home(page);
    await expect(page.locator('#home-hero #hero-site')).toHaveCount(0);   // out of the band
    await expect(page.locator('#hero-site .hline')).toHaveText('Your website is on its way.');
    await expect(page.locator('#hero-site .hart')).toBeHidden();          // no frames on a phone
    const tops = await Promise.all(['#home-needs', '#hero-site', '#home-do', '#home-updates', '#home-projects', '#home-studio'].map((s) => top(page, s)));
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    expect(tops[0]).toBeLessThan((page.viewportSize()?.height || 800) * 0.5);   // Needs you starts on the first screen
    // the list's own count, the unpaid deposit too (builder 1057: it said 2 over a list of 3)
    await expect(page.locator('#needs-h')).toHaveText('Needs you · 3');
    await expect(page.locator('#hero-site .hsub')).toHaveText('Marlow & Co is building it. Next: the 3 things that need you.');
  });

  test('a phone: a website read that fails leaves no empty card', async ({ page }) => {
    test.skip(!phone(), 'the phone layout');
    await pinClock(page, '2026-12-19T18:00:00Z');
    await installApp(page, { api: API() });
    await page.route('**/client/website-stats**', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/client.html');
    await expect(page.locator('#needs-body .qcard')).toBeVisible();
    await expect(page.locator('#home-do')).toBeVisible();
    await expect(page.locator('#hero-site')).toBeHidden();
  });

  // @layout: on a pull request the tablet runs this too (e2e.yml runs only @touch and @layout there)
  test('a phone or a tablet: one column, Needs you first, then the jobs, the studio’s news, the projects, this month’s website card, the studio @layout', async ({ page }) => {
    test.skip(wide(), 'one column below 1000px');
    await home(page, { '/client/website-stats': LIVE });
    await expect(page.locator('#home-website .wscard')).toBeVisible();
    const tops = await Promise.all(['#home-needs', '#home-do', '#home-updates', '#home-projects', '#home-website', '#home-studio'].map((s) => top(page, s)));
    // the page's own order is the drawn order, so a screen reader and the keyboard meet them the same way
    expect(await page.locator('#home-cols section[id^="home-"]').evaluateAll((els) => els.map((e) => e.id).filter((id) => ['home-needs', 'home-do', 'home-updates', 'home-projects', 'home-website', 'home-studio'].includes(id)))).toEqual(['home-needs', 'home-do', 'home-updates', 'home-projects', 'home-website', 'home-studio']);
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test('a computer: the website line stays in the band, and What would you like to do? sits under Needs you', async ({ page }) => {
    test.skip(!wide(), 'the computer layout');
    await home(page);
    await expect(page.locator('#home-hero #hero-site')).toHaveCount(1);
    await expect(page.locator('#hero-site .hart')).toBeVisible();
    const [needs, doTop] = await Promise.all([top(page, '#home-needs'), top(page, '#home-do')]);
    expect(doTop).toBeGreaterThan(needs);
    expect(await page.locator('#home-do').evaluate((e) => e.getBoundingClientRect().left)).toBe(await page.locator('#home-needs').evaluate((e) => e.getBoundingClientRect().left));
  });

  test('What would you like to do?: Ask for a change, Pay a bill, Ask for a call, Send a file', async ({ page }) => {
    await home(page);
    await expect(page.locator('#home-do h2')).toHaveText('What would you like to do?');
    await expect(page.locator('#home-do .dobtn')).toHaveText(['Ask for a change', 'Pay a bill', 'Ask for a call', 'Send a file']);
  });

  test('a job the studio turned off, or with nothing to act on, isn’t offered', async ({ page }) => {
    await home(page, { '/portal/context': ctx({ off: ['book', 'files'] }), '/client/billing': { data: { invoices: [] } } });
    await expect(page.locator('#home-do .dobtn')).toHaveText(['Ask for a change']);
    await home(page, { '/portal/context': ctx({ off: ['messages', 'book', 'files', 'invoices'] }) });
    await expect(page.locator('#home-do')).toHaveCount(0);
  });

  test('Ask for a change: one box, sent as its own request on their project, and it opens in Messages', async ({ page }) => {
    await home(page);
    await page.locator('#do-change').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ask for a change');
    await expect(page.locator('#chg-body')).toBeFocused();
    await page.locator('#chg-send').click();
    await expect(page.locator('#chg-body')).toBeFocused();   // nothing typed: nothing sent
    expect(SUPPORT.length).toBe(0);
    await page.locator('#chg-body').fill('New opening hours\nWe now open at 8 on Saturdays.');
    await page.locator('#chg-send').click();
    await expect(page.locator('#mconsole')).toBeVisible();
    expect(SUPPORT.length).toBe(1);
    expect(SUPPORT[0].sent).toEqual({ subject: 'Change: New opening hours', body: 'New opening hours\nWe now open at 8 on Saturdays.', new_request: true, project_id: PID });
    await expect(page.locator('#mpane')).toContainText('Change: New opening hours');
  });

  test('Pay a bill opens Documents on what they owe', async ({ page }) => {
    await home(page);
    await page.locator('#do-pay').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents');
    await expect(page.locator('#tabnav .tab[data-tab="documents"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#shelf')).toContainText('Deposit');
  });

  test('Ask for a call opens the message asking for a call when the studio has no times open', async ({ page }) => {
    await home(page);
    await page.locator('#do-call').click();
    await expect(page.locator('#sup-subj')).toHaveValue('A call');
  });

  test('Send a file: picked on Home, and sent from Home', async ({ page }) => {
    await home(page);
    await page.locator('#ffile').setInputFiles({ name: 'shop-front.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001', 'hex') });
    await expect(page.locator('#home-do #fsend')).toBeVisible();
    await expect(page.locator('#home-do #fsend')).toContainText('shop-front.png');
    await expect(page.locator('#fgo')).toHaveText('Send to your studio');
    await page.locator('#fno').click();
    await expect(page.locator('#home-do #fsend')).toBeHidden();
    await expect(page.locator('#fchoose')).toBeFocused();
  });

  // one page and one scheme a test: four axe passes in one test ran past 30 s on a busy machine
  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}: Home passes axe`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await home(page, { '/client/website-stats': LIVE });
      await page.waitForLoadState('networkidle');
      await axe(page);
    });
    test(`${scheme}: the change page passes axe`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await home(page);
      await page.locator('#do-change').click();
      await expect(page.locator('#chg-body')).toBeVisible();
      await axe(page);
    });
  }
});

test.describe('the bar: Home, Messages, Documents, Ask, Account', () => {
  test('the five, in that order', async ({ page }) => {
    await home(page);
    expect(await tabNames(page)).toEqual(['Home', 'Messages', 'Documents', 'Ask', 'Account']);
  });

  test('Ask: the answers and Write to your studio; nothing of the account', async ({ page }) => {
    await home(page);
    await page.locator('#tabnav .tab[data-tab="ask"]').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ask');
    await expect(page.locator('#faqBody')).toContainText('How do I ask for a change to my website?');
    await expect(page.getByRole('button', { name: 'Write to your studio' })).toBeVisible();
    await expect(page.locator('#sec-people, #sec-you, #sec-phone, #packCard, #chgpw')).toHaveCount(0);
    await expect(page).toHaveTitle('Ask — Marlow & Co');
  });

  test('Ask, with Ask a question on: the card leads', async ({ page }) => {
    await home(page, { '/client/ask': { data: { on: true, ready: true, left_today: 10, day_limit: 10, reads: 'It reads only what this portal shows you.', never: ['Other clients'], mine: [], can_send: true, mark: 'Answered by AI. It can be wrong.' } } });
    await page.locator('#tabnav .tab[data-tab="ask"]').click();
    await expect(page.locator('#askCard')).toBeVisible();
    await expect(page.locator('main, #main').locator('header .sub').first()).toHaveText('Ask a question, or find a quick answer.');
    expect(await top(page, '#askCard')).toBeLessThan(await top(page, '#faqBody'));
  });

  test('Ask: a question sent on to the studio names the page they came from (ask-r10’s server)', async ({ page }) => {
    const sent: unknown[] = [];
    await home(page, {
      '/client/ask': { data: { on: true, ready: true, left_today: 9, day_limit: 10, reads: 'It reads only what this portal shows you.', never: ['Other clients'], can_send: true, mark: 'Answered by AI. It can be wrong.',
        mine: [{ id: 'q1', question: 'When is my next invoice due?', answer: null, known: false, outcome: 'unknown', sent: false, at: '2026-12-19T17:00:00Z' }] } },
      'POST /client/ask/q1/send': (b: unknown) => { sent.push(b); return { data: { ok: true } }; },
    });
    await page.locator('#tabnav .tab[data-tab="documents"]').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents');
    await page.locator('#tabnav .tab[data-tab="ask"]').click();
    await page.locator('#askPast summary').click();
    await page.getByRole('button', { name: 'Send it to Marlow & Co' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ page: 'Documents' });
  });

  test('Account: the sign-in first, then the people, the phone and the pack', async ({ page }) => {
    await home(page);
    await page.locator('#tabnav .tab[data-tab="account"]').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account');
    for (const id of ['#sec-you', '#chgpw', '#acctTwo', '#signout2', '#sec-people', '#pemail', '#sec-phone', '#packCard']) await expect(page.locator(id)).toHaveCount(1);
    const tops = await Promise.all(['#sec-you', '#sec-people', '#sec-phone', '#packCard'].map((s) => top(page, s)));
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    await expect(page).toHaveTitle('Account — Marlow & Co');
  });

  test('old links: #help opens Ask, and the sign-in page’s #two-step opens Account', async ({ page }) => {
    await pinClock(page, '2026-12-19T18:00:00Z');
    await installApp(page, { api: API() });
    await page.goto('/client.html#help');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ask');
    await page.goto('about:blank');   // a fresh load: a change of the # alone doesn't reload the page
    await page.goto('/client.html#two-step');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account');
    await expect(page.locator('#tabnav .tab[data-tab="account"]')).toHaveAttribute('aria-current', 'page');
  });

  test('a computer: the initial’s Your account opens Account', async ({ page }) => {
    test.skip(!wide(), 'the initial shows at 720px and up');
    await home(page);
    await page.locator('#navacct').click();
    await page.locator('#acctGo').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account');
    await expect(page.locator('#sec-you h2')).toBeFocused();
  });

  test('a reviewer: Home and Account only', async ({ page }) => {
    await installApp(page, { api: { ...API(), '/portal/context': { data: { site_role: 'client_reviewer', sees_full_workspace: false, is_client_portal: true, is_managed_client: false, edition_key: 'studio_os', edition_features: ['website', 'client_portal'], attention_count: 0, nav: [], studio: STUDIO } }, '/client/projects': { error: 'forbidden' } } });
    await page.goto('/client.html');
    await expect(page.locator('#tabnav')).toBeVisible();
    expect(await tabNames(page)).toEqual(['Home', 'Account']);
    await page.locator('#tabnav .tab[data-tab="account"]').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account');
    await expect(page.locator('#sec-people, #packCard')).toHaveCount(0);
  });

  for (const scheme of ['light', 'dark'] as const) for (const t of ['ask', 'account']) {
    test(`${scheme}: ${t === 'ask' ? 'Ask' : 'Account'} passes axe`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await home(page);
      await page.locator(`#tabnav .tab[data-tab="${t}"]`).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t === 'ask' ? 'Ask' : 'Account');
      await page.waitForLoadState('networkidle');
      await axe(page);
    });
  }
});

test.describe('signing out', () => {
  test('signed out: the page offers Sign in, never Sign out', async ({ page }) => {
    await installApp(page, { api: API(), session: null });
    await page.goto('/client.html');
    await expect(page.getByRole('link', { name: /Sign in/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(0);
    await expect(page.getByText('Sign out')).toBeHidden();
  });

  test('signed in: Sign out at the foot', async ({ page }) => {
    await home(page);
    await expect(page.locator('footer').getByRole('link', { name: 'Sign out' })).toBeVisible();
  });
});

test.describe('builder 790: a website on its own host with no address', () => {
  test('says so plainly: no address yet, never live, no Live pill, never on its way', async ({ page }) => {
    await home(page, { '/client/website-stats': NO_ADDRESS });
    const band = page.locator('#hero-site');
    await expect(band.locator('.hline')).toHaveText('No address yet.');
    await expect(band.locator('.hkick')).toHaveText('Your website · hosted elsewhere');
    await expect(band.locator('.hsub')).toHaveText('Marlow & Co hasn’t added your website’s address here, so it isn’t shown in your portal.');
    await expect(page.locator('.pill-live')).toHaveCount(0);
    await expect(page.locator('#main')).not.toContainText('Your website is live');
    await expect(page.locator('#main')).not.toContainText('on its way');
    await expect(page.getByRole('link', { name: /See your site|Visit your site/ })).toHaveCount(0);
    await expect(band.getByRole('button', { name: 'Write to Marlow & Co' })).toBeVisible();
  });

  test('an older server’s live-elsewhere answer with no address reads the same', async ({ page }) => {
    await home(page, { '/client/website-stats': { data: { published: true, elsewhere: true, month: null, search: null, site: { url: null, last_published_at: null } } } });
    await expect(page.locator('#hero-site .hline')).toHaveText('No address yet.');
    await expect(page.locator('.pill-live')).toHaveCount(0);
  });

  test('with an address it is live there, as before', async ({ page }) => {
    await home(page, { '/client/website-stats': { data: { published: true, elsewhere: true, month: null, search: null, site: { url: 'https://bakery.example', last_published_at: null } } } });
    await expect(page.locator('#hero-site .hline')).toHaveText('Your website is live.');
    await expect(page.locator('#home-website .pill-live')).toHaveCount(1);
    await expect(page.locator('#home-website')).toContainText('Your website is live at bakery.example.');
  });
});

// PR 718 review item 2: PR 712 sends each proposal's plan in the portal's documents; the shelf words it as the
// studio's record does. Live once PR 712 is merged; until then no plan arrives and the row reads as before.
test.describe('the Documents shelf: a proposal priced by the month or year', () => {
  test('"$19.99 a month", "$2,400, then $150 a month", "$240 a year", and a one-time price as before', async ({ page }) => {
    const doc = (id: string, title: string, status: string, amount: number, plan: unknown, day: string) => ({ kind: 'proposal', id, title, status, amount, plan, created_at: `2026-12-${day}T00:00:00Z`, view_url: null });
    await home(page, { '/client/documents': { data: { documents: [
      doc('pr1', 'Monthly care', 'sent', 0, { cents: 1999, every: 'month' }, '18'),
      doc('pr2', 'New website', 'sent', 2400, { cents: 15000, every: 'month' }, '17'),
      doc('pr3', 'Hosting', 'accepted', 0, { cents: 24000, every: 'year' }, '16'),
      doc('pr4', 'Logo', 'accepted', 600, null, '15'),
    ] } } });
    await page.locator('#tabnav .tab[data-tab="documents"]').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents');
    const info = (t: string) => page.locator('#shelf .srow', { has: page.locator('.fname', { hasText: t }) }).locator('.sinfo');
    await expect(info('Monthly care')).toHaveText('$19.99 a month · waiting for your OK');
    await expect(info('New website')).toHaveText('$2,400, then $150 a month · waiting for your OK');
    await expect(info('Hosting')).toHaveText('$240 a year · accepted');
    await expect(info('Logo')).toHaveText('$600 · accepted');
  });
});
