import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 947 (the Dec 22 grades), on the website page of a website on somebody else's host. The card asked for a
// tag to "unlock the up/down checks", which run without one, and asked for an address the app already had. The health
// card beside it was put together as for a website published here. What the server says of its health:
// tests/presence/watched_small_947_test.mjs. This is what the page does with it. Fake names only.
const ID = '00000000-0000-4000-8000-000000000001', HOST = 'harborbakery.example', NOW = '2026-12-22T20:00:00Z';
const TAG = 'Add this tag inside your homepage\'s <head>: <meta name="dds-site-verification" content="dds-e2e">';
const siteOf = (over: Record<string, unknown>) => ({ data: { site: { id: ID, edition: 'monitor', status: 'ready', custom_domain: null, last_published_at: null, netlify_site_id: null, template_slug: 'business-classic', template_version: 1, ...over }, identity: { business_name: 'Harbor Bakery' }, location: {} } });
const API = {
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/settings': { data: { blocks: [], pages: [] } }, '/health': { data: {} }, '/notes': { data: [] },
  '/changes': { data: { count: 0, first_publish: true, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/moments': { data: [] }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/knowledge/docs': { data: [] },
};
type Conn = Record<string, unknown> | null;
const conn = (over: Record<string, unknown> = {}): Conn => ({ site_id: ID, url: `https://${HOST}/`, domain: HOST, platform: 'custom', method: 'meta', token: 'dds-e2e', status: 'pending', verified_at: null, last_checked_at: null, last_check_note: '', instructions: TAG, ...over });
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page must not scroll sideways').toBeLessThanOrEqual(1);
/** The website page at its "Your website" card, with a server that keeps the connection as the real one does. */
async function card(page: Page, site: Record<string, unknown>, first: Conn) {
  const server = { conn: first, sent: [] as string[], slow: null as Promise<void> | null };
  await pinClock(page, NOW);
  await installApp(page, { api: { ...API, '/site': siteOf(site) } as never });
  await page.route(/\/functions\/v1\/presence\/monitor\//, async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname, answer = (data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    if (req.method() !== 'GET') server.sent.push(`${req.method()} ${path.split('/presence')[1]} ${req.postData() || ''}`.trim());
    if (server.slow && req.method() === 'POST') await server.slow;
    if (path.endsWith('/monitor/connect')) { server.conn = conn(); return answer(server.conn); }
    if (path.endsWith('/monitor/verify')) { server.conn = conn({ status: 'verified', verified_at: '2026-12-22T18:00:00Z' }); return answer({ verified: true, note: 'Meta tag found on the homepage.' }); }
    if (req.method() === 'DELETE') { server.conn = null; return answer({ ok: true }); }
    return answer(server.conn);
  });
  await page.goto('/presence.html#monitor');
  await expect(page.locator('#monitorCard')).toBeVisible();
  return server;
}
const BUTTON = '#btnMonitorConnect';

test.describe('947: the tag, on the website page', () => {
  test('one whose address is on Sites is watched already: it says so, and asks for no address again @layout @touch', async ({ page }) => {
    const server = await card(page, { custom_domain: HOST }, null), status = page.locator('#monitorStatus');
    await expect(status.locator('.dol')).toHaveText('watching over it');
    await expect(status.locator('.dop')).toHaveText(HOST);
    await expect(page.locator('#monitorCard .docsub')).toContainText('we check every 15 minutes that it answers, and we watch its domain’s renewal date.');   // said once, above
    await expect(status).not.toContainText('every 15 minutes');
    await expect(status).toContainText('Its Google search numbers come once Search Console is connected, and don’t wait for this.');
    await expect(status).toContainText('A tag on the website shows that it is yours, or that your client agreed. With one in place we also look at its pages once a day, and Google’s speed test runs each week.');
    await expect(page.locator('#monitorCard')).not.toContainText(/up\/down|unlock|verified/i);
    await noSideScroll(page);
    // one press, however often it is pressed while it saves: the address the app has, and the tag to put on the website
    let go = () => {}; server.slow = new Promise<void>((r) => { go = r; });
    const button = page.locator(BUTTON);
    await expect(button).toHaveText('Show that it’s yours');
    await button.click();
    await expect(button).toBeDisabled();
    go(); server.slow = null;
    await expect(status).toContainText('dds-site-verification');
    expect(server.sent).toEqual([`POST /monitor/connect {"url":"https://${HOST}","method":"meta"}`]);
    await expect(page.locator('#monitorAddWrap input')).toHaveCount(0);
    await expect(button).toBeHidden();
    await expect(status.locator('.dol')).toHaveText('watching over it');     // watched as before, tag or no tag
    // the tag is there
    await status.getByRole('button', { name: 'I’ve placed it, check now' }).click();
    await expect(status).toContainText('Verified ');
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Found it.' })).toHaveCount(1);
  });

  test('Disconnect takes the address off everywhere, so the card asks for one again', async ({ page }) => {
    const server = await card(page, { custom_domain: HOST }, conn());
    // what ends with it stands above the button, before anybody presses it
    await expect(page.locator('#monitorStatus')).toContainText('Disconnect ends the check every 15 minutes and any reminders before its domain runs out.');
    await page.locator('#monitorStatus').getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.locator(BUTTON)).toHaveText('Add the website’s address');
    await expect(page.locator('#monitorStatus')).toBeEmpty();
    expect(server.sent).toEqual(['DELETE /monitor/connection']);
    await page.locator(BUTTON).click();
    await expect(page.getByLabel('Your website’s address')).toBeVisible();        // typed now, for there is none to use
  });

  test('no address yet: what starts once it is here, and no claim that anything is checked', async ({ page }) => {
    await card(page, {}, null);
    await expect(page.locator('#monitorCard .docsub')).toHaveText('Your website stays where it is, and nothing on it is ever changed. Once its address is here, we check every 15 minutes that it answers, and we watch its domain’s renewal date.');
    await expect(page.locator(BUTTON)).toHaveText('Add the website’s address');
    await expect(page.locator('#monitorStatus')).toBeEmpty();
  });

  test('what the card holds is fetched when it shows, never before, and one that doesn’t arrive is fetched again', async ({ page }) => {
    const asked: string[] = []; let refuse = true;
    page.on('request', (r) => { if (/\/elsewhere-card\.js/.test(r.url())) asked.push(r.url()); });
    await page.route(/\/elsewhere-card\.js/, (route) => (refuse ? route.abort() : route.continue()));
    await pinClock(page, NOW);
    await installApp(page, { api: { ...API, '/site': siteOf({ custom_domain: HOST }), '/monitor/connection': { data: null } } as never });
    await page.goto('/presence.html');
    await expect(page.locator('#view-today')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual([]);
    const tab = (hash: string) => page.evaluate((h) => { location.hash = h; }, hash), status = page.locator('#monitorStatus');
    await tab('#business');
    await expect(status).toHaveText('This couldn’t load just now. Open this tab again in a moment.');
    await expect(page.locator(BUTTON)).toBeHidden();                 // nothing to press that would do nothing
    refuse = false;
    await tab('#pages'); await expect(page.locator('#view-pages')).toBeVisible();
    await tab('#business');
    await expect(status.locator('.dol')).toHaveText('watching over it');
    await expect(status).not.toContainText('couldn’t load');
    await expect(page.locator(BUTTON)).toHaveText('Show that it’s yours');
    expect(asked).toHaveLength(2);
  });

  test('a website published here has no such card, and never fetches it', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => { if (/\/elsewhere-card\.js|\/monitor\/connection/.test(r.url())) asked.push(r.url()); });
    await pinClock(page, NOW);
    await installApp(page, { api: { ...API, '/site': siteOf({ edition: 'presence', last_published_at: '2026-06-01T00:00:00Z' }) } as never });
    await page.goto('/presence.html#business');
    await expect(page.locator('#view-business')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#monitorCard')).toBeHidden();
    expect(asked).toEqual([]);
  });

  test('a website being built here, live elsewhere for now: the tag is for how ready it is to move, and nothing says it is checked', async ({ page }) => {
    await card(page, { edition: 'presence' }, conn());
    const status = page.locator('#monitorStatus');
    await expect(status.locator('.dol')).toHaveText('waiting on verification');
    await expect(status).toContainText('Its Google search numbers come once Search Console is connected, and don’t wait for this.');
    await expect(status).toContainText('how ready the website is to move');
    await expect(page.locator('#monitorCard')).not.toContainText(/every 15 minutes|up\/down|once a day/);
  });
});

// ── the health card beside it ──
const check = (title: string, why: string, state = 'ok', act: Record<string, string> = {}) => ({ title, why, state, status_label: state === 'ok' ? 'Working' : 'Needs a look', ...act });
const WATCHED = (over: Record<string, unknown> = {}) => ({ data: {
  overall: 'attention', headline: 'One thing could use a look.', summary: `${HOST} is on its own host, so we watch it from outside: whether it answers, its padlock and its domain.`, ok_count: 3, attention_count: 1,
  categories: [
    { key: 'website_status', label: 'Website status', checks: [check('Your website is online right now', 'We check it every 15 minutes, around the clock. Visitors can reach it.'), check('Online 99.8% of the last 30 days', '2874 of our 2880 checks found it answering.'),
      check('Your domain runs out in 12 days', 'The domain is with GoDaddy and runs out on January 3, 2027, in 12 days. Renew it there, under Renewals & Billing.', 'attention', { action_label: 'Sign in to GoDaddy', action_href: 'https://sso.godaddy.com/' })] },
    { key: 'security', label: 'Security', checks: [check('Your connection is secure', 'Each check goes over a secure (https) connection, and it answered.')] },
  ],
  content_performance: null, memory: null, memory_ready: true, address: `https://${HOST}`, pages: 'never', ...over } });
async function health(page: Page, data: unknown) {
  await pinClock(page, NOW);
  await installApp(page, { api: { ...API, '/site': siteOf({ custom_domain: HOST }), '/website-health': data, '/site/usable': { data: { ticks: {}, last: null } }, '/foundations/domain': { data: { custom_domain: HOST, hosted_elsewhere: true } } } as never });
  await page.goto('/presence.html#search');
  const box = page.locator('#healthCard');
  await expect(box.getByRole('heading', { name: 'Website health' })).toBeVisible();
  return box;
}
test.describe('947: Website health, for a website on its own host', () => {
  test('it says what is watched and what needs a look, and nothing of a draft @layout @touch', async ({ page }) => {
    const box = await health(page, WATCHED());
    await expect(box).toContainText(`${HOST} is on its own host, so we watch it from outside`);
    await expect(box).toContainText('We check it every 15 minutes, around the clock.');
    await expect(box.locator('.hb-facts')).toHaveText('Online 99.8% of the last 30 days');
    await expect(box.locator('.hb-chip').first()).toHaveText('1 to look at');
    await expect(box.locator('.hb-checks li')).toHaveCount(1);
    await expect(box.getByRole('link', { name: 'Sign in to GoDaddy' })).toHaveAttribute('href', 'https://sso.godaddy.com/');
    // nobody looks at its pages yet, so there is no PDF of them and no seven "All good"s; the photo and wording check reads our empty draft
    await expect(box.getByRole('button', { name: 'Download PDF' })).toHaveCount(0);
    await expect(box).not.toContainText(/All good|Usable by everyone|publish|Connect a domain/i);
    await noSideScroll(page);
  });

  test('before the first check it is "Getting started", never "All good"', async ({ page }) => {
    const box = await health(page, WATCHED({ overall: 'new', headline: 'Nothing is checked yet.', summary: `${HOST} is on its own host. We check every 15 minutes that it answers, and the first check hasn’t come round yet.`, ok_count: 0, attention_count: 0, categories: [] }));
    await expect(box.locator('.hb-chip').first()).toHaveText('Getting started');
    await expect(box).toContainText('the first check hasn’t come round yet');
    await expect(box).not.toContainText('All good');
  });
});
