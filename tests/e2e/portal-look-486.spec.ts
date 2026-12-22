import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder items 486 and 489 (Dec 6 2026): the portal's look, finished, and its words about the website.
//  · Home is two real columns on a computer: a short Needs you is followed straight away by From your
//    studio, never by half a screen of nothing beside a tall card. On a phone one column, the studio's
//    card last.
//  · Nothing scrolls sideways (the band's 100vw counted a desktop's scrollbar).
//  · The host's own address shows as "temporary address", a real domain in its own letters; a live
//    site's open project says "Live, and we're still finishing a few things", not "In progress".
//  · A site hosted elsewhere: "<studio> looks after it from here", never "its own host", and never
//    the host's own address (item 489).
//  · The letter marks and the buttons' glow wear the studio's colour; small text is lifted.
//  · The Client portal page offers a short name while its address ends in the long code (item 489).

const PID = '11111111-1111-4111-8111-111111111111';
const STUDIO_SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const STUDIO = { name: 'Marlow & Co', logo_url: null, accent: '#2f5d8a', is_default: false, site_id: STUDIO_SITE, cover_url: null, font: 'fraunces' };
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
  nav: [], studio: STUDIO, client_first_name: 'Gary', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: 'within one business day', hours: '' } },
} };
const PROJECT = { id: PID, name: 'greenway.example', status: 'active', target_date: null };
const MONTH = { visitors: 14, has_data: true, enquiries: 1, bookings: 0, taps: 3, sources: [] };
const LIVE = (site: Record<string, unknown>) => ({ data: { published: true, elsewhere: false, site: { last_published_at: '2026-11-29T18:00:00Z', ...site }, month: MONTH, search: null } });
const API = (stats: unknown, over: Record<string, unknown> = {}) => ({
  '/portal/context': CTX,
  '/portal/feed': { data: { role: 'business_owner', moments: [{ id: 'mo1', headline: 'Your new photos are up', summary: 'Twelve photos, in place.', moment_type: 'good_news', created_at: '2026-12-06T17:00:00Z' }], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 },
  '/client/projects': { data: [PROJECT] },
  [`/client/projects/${PID}`]: { data: { project: PROJECT, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [] } },
  [`/client/projects/${PID}/messages`]: { data: [] },
  '/client/documents': { data: { documents: [] } },
  '/client/billing': { data: { invoices: [] } },
  '/client/reports': { data: { reports: [] } },
  '/client/support': { data: [] },
  '/client/faq': { data: { html: '', faq: { items: [] } } },
  '/client/kit': { data: null },
  '/client/portal-pages': { data: { pages: [], links: [] } },
  '/client/website-stats': stats,
  '/client/website-thumb': { data: { html: '<html><body><h1>Greenway Plumbing</h1></body></html>', version: 'live' } },
  '/client/book': { data: { site_id: STUDIO_SITE } },
  '/portal/members': { data: [] },
  '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
  ...over,
});
const wide = () => /desktop/.test(test.info().project.name);
async function home(page: Page, stats: unknown, over: Record<string, unknown> = {}) {
  await pinClock(page, '2026-12-06T18:00:00Z');
  await installApp(page, { api: API(stats, over) });
  await page.goto('/client.html');
  await expect(page.locator('#hero-site .hline')).toBeVisible();
}
const box = (page: Page, sel: string) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY), left: Math.round(r.left), right: Math.round(r.right) }; });

test.describe('item 486 — Home in two real columns', () => {
  test('a computer: a short Needs you is followed straight away by What would you like to do? and From your studio, beside the tall website card', async ({ page }) => {
    test.skip(!wide(), 'two columns are the computer’s layout');
    await home(page, LIVE({ url: 'https://presence-ab12.netlify.app', temporary: true }));
    await expect(page.locator('#needs-body')).toContainText('You’re all caught up.');
    await expect(page.locator('#home-website .wscard')).toBeVisible();
    const [needs, doBox, updates, projects, site, studio] = await Promise.all(['#home-needs', '#home-do', '#home-updates', '#home-projects', '#home-website', '#home-studio'].map((s) => box(page, s)));
    expect(Math.abs(needs.top - site.top)).toBeLessThan(4);              // Needs you and the website card start level
    expect(doBox.top - needs.bottom).toBeLessThan(60);                    // builder 803: What would you like to do? straight on
    expect(updates.top - doBox.bottom).toBeLessThan(60);                  // straight on: the section's own 34px, never a gap
    expect(projects.top - updates.bottom).toBeLessThan(60);
    expect(site.bottom).toBeGreaterThan(needs.bottom + 200);              // the card really is the taller one here
    expect(studio.top).toBeGreaterThan(site.bottom);                      // the studio's card sits under the website card
    expect(studio.left).toBe(site.left);
    expect(needs.right).toBeLessThan(site.left);
  });

  // builder item 803 (Figma 2:519): what needs them comes first in one column, then the website card
  test('a phone or a tablet: one column, Needs you, From your studio, the projects, the website card, then the studio’s card', async ({ page }) => {
    test.skip(wide(), 'one column below 1000px');
    await home(page, LIVE({ url: 'https://presence-ab12.netlify.app', temporary: true }));
    await expect(page.locator('#home-website .wscard')).toBeVisible();
    const tops = await Promise.all(['#home-needs', '#home-updates', '#home-projects', '#home-website', '#home-studio'].map(async (s) => (await box(page, s)).top));
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test('nothing scrolls sideways: the page clips what reaches past the window, the band still runs edge to edge', async ({ page }) => {
    await home(page, LIVE({ url: 'https://greenway.example', temporary: false }));
    expect(['clip', 'hidden']).toContain(await page.evaluate(() => getComputedStyle(document.documentElement).overflowX));
    const band = await box(page, '#home-hero');
    const width = await page.evaluate(() => document.documentElement.clientWidth);
    expect(band.left).toBeLessThanOrEqual(0);
    expect(band.right).toBeGreaterThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});

// Builder item 873: on a computer a light strip, 40px high, showed between the dark menu and the dark band under it
test.describe('item 873 — the band starts where the menu ends', () => {
  const context = (over: Record<string, unknown>) => ({ '/portal/context': { data: { ...CTX.data, ...over } } });
  const menuEnds = async (page: Page) => ((page.viewportSize()?.width || 0) >= 720 ? (await box(page, '#tabnav')).bottom : 0);   // a phone's menu is at the foot
  test('nothing light between them', async ({ page }) => {
    await home(page, LIVE({ url: 'https://greenway.example', temporary: false }));
    expect((await box(page, '#home-hero')).top).toBe(await menuEnds(page));
  });
  for (const [name, bar, over] of [
    ['a notice from the platform', '#pnotice', { platform_notice: { text: 'Email is running slow today. Your website is fine.', tone: 'warn' } }],
    ['the words that the work has ended', '#endedBar', { portal_phase: { state: 'read_only', studio_name: 'Marlow & Co', until: '2027-01-05' } }],
  ] as const) test(`${name} keeps its own room above the band`, async ({ page }) => {
    await home(page, LIVE({ url: 'https://greenway.example', temporary: false }), context(over));
    await expect(page.locator(bar)).toBeVisible();
    const [words, band] = [await box(page, bar), await box(page, '#home-hero')];
    expect(words.top, 'clear of the menu').toBeGreaterThanOrEqual(await menuEnds(page));
    expect(band.top - words.bottom, 'and never under the band').toBeGreaterThanOrEqual(12);
  });
});

test.describe('item 486 — the words about the website', () => {
  test('the host’s own address says “temporary address”, and the open project says the site is live', async ({ page }) => {
    await home(page, LIVE({ url: 'https://presence-ab12.netlify.app', temporary: true }));
    await expect(page.locator('#hero-site .hkick')).toHaveText('Your website · temporary address');
    await expect(page.locator('#hero-site .hline')).toHaveText('Live since November 29.');
    await expect(page.locator('#home-website .wsdomain')).toHaveText('temporary address ↗');
    await expect(page.locator('#home-website .wsdomain')).toHaveAttribute('href', 'https://presence-ab12.netlify.app');   // still their live site, one tap away
    await expect(page.locator(`[data-pstatus="${PID}"]`)).toHaveText('Live, and we’re still finishing a few things');
    expect(await page.locator('#main').evaluate((e) => (e as HTMLElement).innerText)).not.toMatch(/netlify/i);
  });

  test('an older server’s answer without the mark: the host’s own address still reads as temporary', async ({ page }) => {
    await home(page, LIVE({ url: 'https://presence-ab12.netlify.app' }));
    await expect(page.locator('#hero-site .hkick')).toHaveText('Your website · temporary address');
  });

  test('the client’s own domain reads in its own letters, not shouted in capitals', async ({ page }) => {
    await home(page, LIVE({ url: 'https://greenway.example', temporary: false }));
    const host = page.locator('#hero-site .hkick .hhost');
    await expect(host).toHaveText('greenway.example');
    await expect(host).toHaveCSS('text-transform', 'none');
    await expect(page.locator('#home-website .wsdomain')).toHaveText('greenway.example ↗');
  });

  test('a site not live yet keeps “In progress”', async ({ page }) => {
    await pinClock(page, '2026-12-06T18:00:00Z');
    await installApp(page, { api: API({ data: { published: false, month: null, search: null } }) });
    await page.goto('/client.html');
    await expect(page.locator(`[data-pstatus="${PID}"]`)).toHaveText('In progress');
  });

  test('item 489 — hosted elsewhere: the studio keeps an eye on it (builder item 657), at the address on file, never the host’s own', async ({ page }) => {
    await home(page, { data: { published: true, elsewhere: true, month: null, search: null, site: { url: 'https://bakery.example', last_published_at: null } } });
    await expect(page.locator('#hero-site .hkick')).toHaveText('Your website · bakery.example');
    await expect(page.locator('#hero-site .hline')).toHaveText('Your website is live.');
    await expect(page.locator('#hero-site .hsub')).toHaveText('It’s hosted elsewhere; Marlow & Co keeps an eye on it.');   // builder item 657: it watches it, it doesn't look after it
    await expect(page.locator('#home-website h3')).toHaveText('Your website is live at bakery.example.');
    await expect(page.locator('#home-website .wslead')).toHaveText('It’s hosted elsewhere; Marlow & Co keeps an eye on it. Its visits aren’t counted in your portal.');
    await expect(page.locator('#main')).not.toContainText('own host');
    // builder item 646: its project says what Home and Customers say, never that "we're still finishing" it
    await expect(page.locator(`[data-pstatus="${PID}"]`)).toHaveText('Hosted elsewhere');
    await expect(page.locator('#main')).not.toContainText('still finishing');
  });

  test('item 489 — hosted elsewhere with only the host’s own address (an older server): no address and no link to it', async ({ page }) => {
    await home(page, { data: { published: true, elsewhere: true, month: null, search: null, site: { url: 'https://presence-ab12.netlify.app', last_published_at: null } } });
    // builder 790: with no address of its own it says so, never "live" and no Live card
    await expect(page.locator('#hero-site .hkick')).toHaveText('Your website · hosted elsewhere');
    await expect(page.locator('#hero-site .hline')).toHaveText('No address yet.');
    await expect(page.locator('#main a[href*="netlify.app"]')).toHaveCount(0);
    expect(await page.locator('#main').evaluate((e) => (e as HTMLElement).innerText)).not.toMatch(/netlify/i);
    await expect(page.locator('#home-website .wscard')).toHaveCount(0);
  });
});

test.describe('item 486 — the studio’s colour and the type floor', () => {
  test('the letter marks and the buttons’ glow wear the studio’s colour, not the platform’s purple', async ({ page }) => {
    await home(page, LIVE({ url: 'https://greenway.example', temporary: false }));
    expect((await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand'))).trim()).toBe('#2f5d8a');
    expect((await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--glow'))).trim()).toBe('rgba(47,93,138,.22)');
    const mark = wide() ? page.locator('.cb-mark') : page.locator('.phero .ph-mark');
    await expect(mark).toHaveCSS('background-color', 'rgb(47, 93, 138)');
  });

  test('the words people read are 14px at least; the small labels 12px; the chips 11.5px', async ({ page }) => {
    await home(page, LIVE({ url: 'https://greenway.example', temporary: false }));
    await expect(page.locator('footer').first()).toHaveCSS('font-size', '14px');
    await expect(page.locator('#home-website .tag')).toHaveCSS('font-size', '12px');
    await expect(page.locator('#home-website .pill-live')).toHaveCSS('font-size', '11.5px');
    await expect(page.locator('#home-updates .qwhen').first()).toHaveCSS('font-size', '13px');
  });
});

test.describe('item 489 — the Client portal page’s address', () => {
  const OVERVIEW = (address: string) => ({ data: { address, slug: '', counts: { active: 1, joined: 1, waiting: 0, expired: 0, none: 0, recent: 1 }, clients: [], setup: [], can_edit: true } });
  const CTX_STUDIO = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: true, is_operator: false, sees_full_workspace: true, scope: null, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: [] } };
  test('the short address shows as it is; a long one offers a short name in Settings', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': CTX_STUDIO, '/agency/portal/overview': OVERVIEW('https://app.example/portal'), '/agency/portal/asks': { data: { asks: [], more: false } } } });
    await page.goto('/client-portal.html');
    await expect(page.locator('#addr')).toHaveValue('https://app.example/portal');
    await expect(page.locator('#addrShort')).toHaveCount(0);
    await installApp(page, { api: { '/portal/context': CTX_STUDIO, '/agency/portal/overview': OVERVIEW(`https://app.example/portal.html?studio=${STUDIO_SITE}`), '/agency/portal/asks': { data: { asks: [], more: false } } } });
    await page.goto('/client-portal.html');
    await expect(page.locator('#addrShort')).toBeVisible();
    await expect(page.locator('#addrShort a')).toHaveAttribute('href', '/settings.html#portalHome');
    await expect(page.locator('#addrShort a')).toHaveText('Give it a short name');
  });
});
